import type { FormState } from 'payload'

import { describe, expect, it } from 'vitest'

import type { BlocksMapLike, FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import {
  blockFingerprint,
  CLIPBOARD_TTL_MS,
  clipboardKey,
  copyRowState,
  freeJumpLink,
  jumpLinksOf,
  objectId,
  pasteRefusal,
  readSectionCopy,
  regenerateRowIds,
  type SectionCopy,
  uniqueJumpLink,
  writeSectionCopy,
} from '../src/plugin/utils/sectionClipboard'

// A section copied on one page and pasted on another. The copy lives in localStorage per
// user for 24 hours; paste checks the target, gives every row a new id, and renames a jump link
// that would clash.

const memoryStorage = () => {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    items,
    removeItem: (key: string) => void items.delete(key),
    setItem: (key: string, value: string) => void items.set(key, value),
  }
}

const quotes: FieldSchemaLike = {
  fields: [
    { name: 'heading', type: 'text' },
    {
      fields: [
        { name: 'quote', type: 'textarea' },
        { name: 'links', fields: [{ name: 'label', type: 'text' }], type: 'array' },
      ],
      name: 'quotes',
      type: 'array',
    },
    { fields: [{ fields: [{ name: 'anchor', type: 'text' }], type: 'row' }], type: 'collapsible' },
  ],
  type: 'blocks',
}
const testimonials = { fields: quotes.fields!, slug: 'testimonials' }
const hero = { fields: [{ name: 'headline', type: 'text' }], slug: 'hero' }
const blocksMap: BlocksMapLike = { hero, testimonials }

const ID = {
  link: '65a000000000000000000003',
  quote0: '65a000000000000000000001',
  quote1: '65a000000000000000000002',
  row: '65a0000000000000000000aa',
}

/** A page's form state with a hero and a testimonials section, as Payload's form holds it. */
const pageFields = (): FormState => ({
  layout: {
    rows: [
      { blockType: 'hero', id: 'hero-row' },
      { blockType: 'testimonials', id: ID.row },
    ],
    value: 2,
  },
  'layout.0.blockType': { value: 'hero' },
  'layout.0.headline': { value: 'Welcome' },
  'layout.0.id': { value: 'hero-row' },
  'layout.1.anchor': { value: 'kind-words' },
  'layout.1.blockType': { value: 'testimonials' },
  'layout.1.heading': {
    customComponents: { Field: 'rendered' },
    lastRenderedPath: 'layout.1.heading',
    validate: () => true,
    value: 'Kind words',
  },
  'layout.1.id': { initialValue: ID.row, value: ID.row },
  'layout.1.quotes': {
    rows: [
      {
        customComponents: { RowLabel: 'label' },
        id: ID.quote0,
        lastRenderedPath: 'layout.1.quotes.0',
      },
      { id: ID.quote1 },
    ],
    value: 2,
  },
  'layout.1.quotes.0.id': { initialValue: ID.quote0, value: ID.quote0 },
  'layout.1.quotes.0.links': { rows: [{ id: ID.link }], value: 1 },
  'layout.1.quotes.0.links.0.id': { initialValue: ID.link, value: ID.link },
  'layout.1.quotes.0.links.0.label': { value: 'Read the case study' },
  'layout.1.quotes.0.quote': { value: 'They listened.' },
  'layout.1.quotes.1.id': { initialValue: ID.quote1, value: ID.quote1 },
  'layout.1.quotes.1.quote': { value: 'On time.' },
  // A different list whose name starts the same: never part of the row
  'layout.10.heading': { value: 'Not this one' },
})

const copyOf = (overrides: Partial<SectionCopy> = {}): SectionCopy => {
  const row = copyRowState(pageFields(), 'layout', 1)!
  return {
    blockType: 'testimonials',
    copiedAt: 1_000,
    fingerprint: blockFingerprint(testimonials),
    from: { scope: 'collection:pages;id:1', title: 'Home' },
    label: 'Testimonials',
    state: row.state,
    userId: '7',
    v: 1,
    ...overrides,
  }
}

describe('the stored copy', () => {
  it('is kept per user, under a versioned key', () => {
    expect(clipboardKey(7)).toBe('strangetech-ve-clipboard:v1:7')
  })

  it('reads back what was written, as plain JSON', () => {
    const storage = memoryStorage()
    expect(writeSectionCopy(storage, copyOf())).toBe(true)
    const raw = storage.items.get(clipboardKey('7'))!
    expect(JSON.parse(raw).blockType).toBe('testimonials')
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ copy: copyOf() })
  })

  it('is gone 24 hours after the copy, and the expired entry is removed', () => {
    const storage = memoryStorage()
    writeSectionCopy(storage, copyOf())
    expect(readSectionCopy(storage, '7', 1_000 + CLIPBOARD_TTL_MS - 1)).toHaveProperty('copy')
    expect(readSectionCopy(storage, '7', 1_000 + CLIPBOARD_TTL_MS)).toEqual({ reason: 'expired' })
    expect(storage.items.size).toBe(0)
  })

  it("never reads another user's copy", () => {
    const storage = memoryStorage()
    writeSectionCopy(storage, copyOf())
    expect(readSectionCopy(storage, '8', 2_000)).toEqual({ reason: 'none' })
    // Written under this user's key by hand, but saying it is someone else's
    storage.setItem(clipboardKey('8'), JSON.stringify(copyOf()))
    expect(readSectionCopy(storage, '8', 2_000)).toEqual({ reason: 'malformed' })
  })

  it('refuses malformed JSON, another format version and a missing state', () => {
    const storage = memoryStorage()
    storage.setItem(clipboardKey('7'), '{not json')
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })
    storage.setItem(clipboardKey('7'), JSON.stringify({ ...copyOf(), v: 2 }))
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })
    storage.setItem(clipboardKey('7'), JSON.stringify({ ...copyOf(), state: null }))
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })
    storage.setItem(clipboardKey('7'), JSON.stringify({ ...copyOf(), copiedAt: 'yesterday' }))
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })
  })

  it('refuses a copy dated in the future, which would never expire', () => {
    const storage = memoryStorage()
    writeSectionCopy(storage, copyOf({ copiedAt: 5_000 }))
    expect(readSectionCopy(storage, '7', 4_999)).toEqual({ reason: 'malformed' })
    expect(readSectionCopy(storage, '7', 5_000)).toHaveProperty('copy')
  })

  it('refuses a state whose list rows are not rows, and cleans what it reads', () => {
    const storage = memoryStorage()
    const forged = (state: object) =>
      storage.setItem(clipboardKey('7'), JSON.stringify({ ...copyOf(), state }))
    forged({ quotes: { rows: 'x' }, 'quotes.0.id': { value: 'a' } })
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })
    forged({ quotes: { rows: [{ id: 7 }] } })
    expect(readSectionCopy(storage, '7', 2_000)).toEqual({ reason: 'malformed' })

    forged({
      heading: { customComponents: { Field: {} }, lastRenderedPath: 'x', value: 'Kind words' },
      quotes: { rows: [{ customComponents: { RowLabel: {} }, id: ID.quote0 }], value: 1 },
    })
    const read = readSectionCopy(storage, '7', 2_000)
    expect('copy' in read && read.copy.state).toEqual({
      heading: { value: 'Kind words' },
      quotes: { rows: [{ id: ID.quote0 }], value: 1 },
    })
  })

  it('reports a full or blocked storage as a failed copy', () => {
    const full = {
      ...memoryStorage(),
      setItem: () => {
        throw new DOMException('quota', 'QuotaExceededError')
      },
    }
    expect(writeSectionCopy(full, copyOf())).toBe(false)
    const blocked = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
      removeItem: () => {},
      setItem: () => {},
    }
    expect(readSectionCopy(blocked, '7', 2_000)).toEqual({ reason: 'none' })
  })
})

describe('copying a row', () => {
  it("takes the row's form state relative to the row, without components or validators", () => {
    const row = copyRowState(pageFields(), 'layout', 1)!
    expect(row.blockType).toBe('testimonials')
    expect(Object.keys(row.state).sort()).toEqual([
      'anchor',
      'blockType',
      'heading',
      'id',
      'quotes',
      'quotes.0.id',
      'quotes.0.links',
      'quotes.0.links.0.id',
      'quotes.0.links.0.label',
      'quotes.0.quote',
      'quotes.1.id',
      'quotes.1.quote',
    ])
    expect(row.state.heading).toEqual({ value: 'Kind words' })
    expect(row.state.quotes!.rows).toEqual([{ id: ID.quote0 }, { id: ID.quote1 }])
    // Plain JSON: it survives the round trip unchanged
    expect(JSON.parse(JSON.stringify(row.state))).toEqual(row.state)
  })

  it('has nothing to copy for a row that is not there', () => {
    expect(copyRowState(pageFields(), 'layout', 5)).toBeNull()
  })
})

describe('new ids on paste', () => {
  it('makes 24-hex ids, different each time', () => {
    const ids = new Set(Array.from({ length: 200 }, objectId))
    expect(ids.size).toBe(200)
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{24}$/)
    }
  })

  it("gives the row and every nested row a new id, in the row's own state and its list's rows", () => {
    const before = copyRowState(pageFields(), 'layout', 1)!.state
    const after = regenerateRowIds(before)
    const oldIds = new Set(Object.values(ID))

    expect(oldIds.has(after.id!.value as string)).toBe(false)
    for (const path of ['quotes.0.id', 'quotes.1.id', 'quotes.0.links.0.id']) {
      expect(oldIds.has(after[path]!.value as string)).toBe(false)
      expect(after[path]!.initialValue).toBe(after[path]!.value)
    }
    expect(after.quotes!.rows!.map((row) => row.id)).toEqual([
      after['quotes.0.id']!.value,
      after['quotes.1.id']!.value,
    ])
    expect(after['quotes.0.links']!.rows![0]!.id).toBe(after['quotes.0.links.0.id']!.value)
    // Content is untouched, and the copy itself is never changed
    expect(after['quotes.0.quote']).toEqual({ value: 'They listened.' })
    expect(before.id!.value).toBe(ID.row)
    expect(before.quotes!.rows![0]!.id).toBe(ID.quote0)
  })

  it('leaves a field that is merely named id alone', () => {
    const after = regenerateRowIds({ id: { value: ID.row }, 'settings.id': { value: 'kept' } })
    expect(after['settings.id']!.value).toBe('kept')
  })
})

describe('the block fingerprint', () => {
  it('is the same for the same fields and changes when a field is added, renamed or retyped', () => {
    const same = blockFingerprint({
      fields: structuredClone(testimonials.fields),
      slug: 'testimonials',
    })
    expect(same).toBe(blockFingerprint(testimonials))
    const changed = (fields: FieldSchemaLike[]) =>
      blockFingerprint({ fields, slug: 'testimonials' })
    expect(changed([...testimonials.fields, { name: 'extra', type: 'text' }])).not.toBe(same)
    expect(changed([{ name: 'title', type: 'text' }, ...testimonials.fields.slice(1)])).not.toBe(
      same,
    )
    expect(
      changed([{ name: 'heading', type: 'textarea' }, ...testimonials.fields.slice(1)]),
    ).not.toBe(same)
  })
})

describe('what paste refuses', () => {
  const allowed = {
    addEnabled: true,
    blocksMap,
    canEdit: true,
    canUpdate: true,
    container: { ...quotes, blocks: [hero, testimonials], name: 'layout' },
    copy: copyOf(),
    rowCount: 2,
  }

  it('nothing, when the block fits the target and the editor may add it', () => {
    expect(pasteRefusal(allowed)).toBeNull()
  })

  it('a read-only page, a field the user cannot update, and adding switched off', () => {
    expect(pasteRefusal({ ...allowed, canEdit: false })).toBe('read-only')
    expect(pasteRefusal({ ...allowed, canUpdate: false })).toBe('no-access')
    expect(pasteRefusal({ ...allowed, addEnabled: false })).toBe('add-disabled')
  })

  it('a block type the target does not allow, by inline block or by reference', () => {
    expect(pasteRefusal({ ...allowed, container: { ...allowed.container, blocks: [hero] } })).toBe(
      'not-allowed-here',
    )
    expect(
      pasteRefusal({
        ...allowed,
        container: { ...allowed.container, blockReferences: ['testimonials'] },
      }),
    ).toBeNull()
    expect(
      pasteRefusal({ ...allowed, container: { ...allowed.container, blockReferences: ['hero'] } }),
    ).toBe('not-allowed-here')
  })

  it('a block whose fields changed since the copy', () => {
    expect(pasteRefusal({ ...allowed, copy: copyOf({ fingerprint: 'other' }) })).toBe('changed')
  })

  it('a field at its row limit', () => {
    expect(pasteRefusal({ ...allowed, container: { ...allowed.container, maxRows: 2 } })).toBe(
      'full',
    )
    expect(pasteRefusal({ ...allowed, container: { ...allowed.container, maxRows: 3 } })).toBeNull()
  })
})

describe('jump link names', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(uniqueJumpLink('services', ['about'])).toBe('services')
    expect(uniqueJumpLink('services', ['services'])).toBe('services-2')
    expect(uniqueJumpLink('services', ['services', 'services-2'])).toBe('services-3')
    expect(uniqueJumpLink('services-2', ['services', 'services-2'])).toBe('services-3')
  })

  it('keeps a number that is part of the name', () => {
    expect(uniqueJumpLink('top-10', ['top-10'])).toBe('top-10-2')
    expect(uniqueJumpLink('covid-19', ['covid-19', 'covid-19-2'])).toBe('covid-19-3')
  })

  it("names a section free of every other section's jump link on the page", () => {
    expect(freeJumpLink(pageFields(), 'layout', 'anchor', 'kind-words')).toBe('kind-words-2')
    expect(freeJumpLink(pageFields(), 'layout', 'anchor', 'services')).toBe('services')
  })

  it("reads the names every section on the page uses, by the site's field", () => {
    expect(jumpLinksOf(pageFields(), 'layout', 'anchor')).toEqual(['kind-words'])
    expect(jumpLinksOf(pageFields(), 'layout', 'nothing')).toEqual([])
  })
})
