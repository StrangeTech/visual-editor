/**
 * Path joining and form-path mapping hold for generated paths.
 *
 * Generated schemas nest groups, rows, collapsibles, tabs, arrays and blocks; generated data paths
 * walk them to a leaf. Each property names the invariant an editor relies on: the page's mark,
 * the form's field and the permission check all agree on the same field.
 *
 * Each property runs on RUNS generated cases from a random seed. A failure names the seed and the
 * case; `PROPERTY_SEED=<seed> pnpm test test/path-properties.spec.ts` runs the same cases again.
 */
import type { FieldSchemaLike } from '../src/plugin'

import { permissionKeyForPath } from '../src/core'
import { fieldElementId, isValidDataPath, pathFromFormElement, resolveDataPath } from '../src/plugin'
import { createEditable } from '../src/react'
import { describe, expect, it } from 'vitest'

const RUNS = 300
const SEED = Number(process.env.PROPERTY_SEED ?? Math.floor(Math.random() * 2 ** 32))

/** mulberry32: a small seeded generator, so a seed always gives the same cases. */
const seeded = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

type Gen<T> = (next: () => number) => T

const nat =
  (max: number): Gen<number> =>
  (next) =>
    Math.floor(next() * (max + 1))
const constantFrom =
  <T>(...items: T[]): Gen<T> =>
  (next) =>
    items[nat(items.length - 1)(next)]!
const oneOf =
  <T>(...gens: Gen<T>[]): Gen<T> =>
  (next) =>
    constantFrom(...gens)(next)(next)
const arrayOf =
  <T>(gen: Gen<T>, maxLength: number): Gen<T[]> =>
  (next) =>
    Array.from({ length: nat(maxLength)(next) }, () => gen(next))
const chars =
  (alphabet: string, min: number, max: number): Gen<string> =>
  (next) =>
    Array.from({ length: min + nat(max - min)(next) }, () => alphabet[nat(alphabet.length - 1)(next)]).join('')

/** Runs `check` on the examples, then on RUNS generated values; a failure names the seed and the value. */
function forAll<T>(gen: Gen<T>, check: (value: T) => void, examples: T[] = []): void {
  const next = seeded(SEED)
  const values = [...examples, ...Array.from({ length: RUNS }, () => gen(next))]
  for (const value of values) {
    try {
      check(value)
    } catch (error) {
      throw new Error(`PROPERTY_SEED=${SEED}, case ${JSON.stringify(value)}: ${(error as Error).message}`, {
        cause: error,
      })
    }
  }
}

const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const ALNUM = `${LOWER}ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`

/** A Payload field name: starts with a letter, letters, digits and single underscores after. */
const fieldNameGen: Gen<string> = (next) =>
  chars(LOWER, 1, 1)(next) + chars(ALNUM, 0, 6)(next) + (next() < 0.5 ? `_${chars(ALNUM, 1, 4)(next)}` : '')
const indexGen: Gen<string> = (next) => String(nat(40)(next))

type Built = {
  /** The schema the leaf sits in, as the editor's resolver reads it. */
  fields: FieldSchemaLike[]
  /** The data path from the top of `fields` to the leaf. */
  dataPath: string[]
  /** The leaf field object itself, so a match is the same field and not one with the same name. */
  leaf: FieldSchemaLike
  /** Name path with block slugs and no row indexes, as Payload keys field permissions. */
  permissionKey: string[]
  /** Row path → block slug, as the page's row marks carry it. */
  blockTypes: Record<string, string>
}

type Step =
  | { kind: 'group'; name: string }
  | { kind: 'row' }
  | { kind: 'collapsible' }
  | { kind: 'unnamedTab'; before: number }
  | { kind: 'namedTab'; name: string; before: number }
  | { kind: 'array'; name: string; index: string }
  | { kind: 'blocks'; name: string; index: string; slug: string; siblings: number }

const stepGen: Gen<Step> = oneOf<Step>(
  (next) => ({ kind: 'group', name: fieldNameGen(next) }),
  () => ({ kind: 'row' }),
  () => ({ kind: 'collapsible' }),
  (next) => ({ kind: 'unnamedTab', before: nat(2)(next) }),
  (next) => ({ kind: 'namedTab', name: fieldNameGen(next), before: nat(2)(next) }),
  (next) => ({ kind: 'array', name: fieldNameGen(next), index: indexGen(next) }),
  (next) => ({
    kind: 'blocks',
    name: fieldNameGen(next),
    index: indexGen(next),
    slug: fieldNameGen(next),
    siblings: nat(2)(next),
  }),
)

/** Unrelated fields beside the path, so a match can't come from being the only field there. */
const decoys = (count: number, avoid: string): FieldSchemaLike[] =>
  Array.from({ length: count }, (_, i) => ({ name: `decoy${i}${avoid}`, type: 'text' }))

/**
 * Builds the schema from the leaf outwards: each step wraps what is inside it, the way Payload
 * nests fields. The data path, the permission key and the row block types are built alongside.
 */
function build(steps: Step[], leafName: string, leafPrefix: Built['fields']): Built {
  const leaf: FieldSchemaLike = { name: leafName, type: 'text' }
  let fields: FieldSchemaLike[] = [...leafPrefix, leaf]
  let dataPath = [leafName]
  let permissionKey = [leafName]
  // Block types keyed by the row path from this level down; re-keyed as steps wrap it
  let rowTypes: [string[], string][] = []

  for (const step of [...steps].reverse()) {
    switch (step.kind) {
      case 'group':
        fields = [...decoys(1, step.name), { name: step.name, type: 'group', fields }]
        dataPath = [step.name, ...dataPath]
        permissionKey = [step.name, ...permissionKey]
        rowTypes = rowTypes.map(([path, slug]) => [[step.name, ...path], slug])
        break
      case 'row':
      case 'collapsible':
        fields = [{ type: step.kind, fields }]
        break
      case 'unnamedTab':
        fields = [
          {
            type: 'tabs',
            tabs: [...Array.from({ length: step.before }, (_, i) => ({ fields: decoys(1, `t${i}`) })), { fields }],
          },
        ]
        break
      case 'namedTab':
        fields = [
          {
            type: 'tabs',
            tabs: [
              ...Array.from({ length: step.before }, (_, i) => ({
                name: `${step.name}Other${i}`,
                fields: decoys(1, `n${i}`),
              })),
              { name: step.name, fields },
            ],
          },
        ]
        dataPath = [step.name, ...dataPath]
        permissionKey = [step.name, ...permissionKey]
        rowTypes = rowTypes.map(([path, slug]) => [[step.name, ...path], slug])
        break
      case 'array':
        fields = [...decoys(1, step.name), { name: step.name, type: 'array', fields }]
        dataPath = [step.name, step.index, ...dataPath]
        permissionKey = [step.name, ...permissionKey]
        rowTypes = rowTypes.map(([path, slug]) => [[step.name, step.index, ...path], slug])
        break
      case 'blocks': {
        // Sibling blocks share the leaf's name but not the path to it, so only the right block
        // type resolves the whole path
        const siblings = Array.from({ length: step.siblings }, (_, i) => ({
          slug: `${step.slug}Other${i}`,
          fields: [{ name: leafName, type: 'text' }],
        }))
        fields = [{ name: step.name, type: 'blocks', blocks: [...siblings, { slug: step.slug, fields }] }]
        dataPath = [step.name, step.index, ...dataPath]
        permissionKey = [step.name, step.slug, ...permissionKey]
        rowTypes = [
          [[step.name, step.index], step.slug],
          ...rowTypes.map(([path, slug]): [string[], string] => [[step.name, step.index, ...path], slug]),
        ]
        break
      }
    }
  }

  return {
    fields,
    dataPath,
    leaf,
    permissionKey,
    blockTypes: Object.fromEntries(rowTypes.map(([path, slug]) => [path.join('.'), slug])),
  }
}

const schemaGen: Gen<Built> = (next) => {
  const steps = arrayOf(stepGen, 6)(next)
  const leaf = fieldNameGen(next)
  const before = nat(2)(next)
  return build(steps, leaf, decoys(before, 'leaf'))
}

/** A minimal element chain for `pathFromFormElement`, which only reads ids, attributes and parents. */
const elementChain = (ids: string[]): Element => {
  let parent: Element | null = null
  for (const id of ids) {
    parent = { parentElement: parent, getAttribute: (name: string) => (name === 'id' ? id : null) } as unknown as Element
  }
  return parent!
}

describe('path joining holds for generated paths', () => {
  const pathGen: Gen<string> = (next) => arrayOf(oneOf(fieldNameGen, indexGen), 5)(next).join('.')

  it('at(a).field(b) marks a.b, and an empty side adds no dot', () => {
    forAll(
      (next) => [pathGen(next), pathGen(next)] as const,
      ([prefix, path]) => {
        const marked = createEditable(true).at(prefix).field(path)['data-pve-field']
        expect(marked).toBe([prefix, path].filter(Boolean).join('.'))
      },
    )
  })

  it('at() composes: at(a).at(b) marks what at(a.b) marks, and at("") changes nothing', () => {
    forAll(
      (next) => [pathGen(next), pathGen(next), pathGen(next)] as const,
      ([a, b, field]) => {
        const edit = createEditable(true)
        const joined = [a, b].filter(Boolean).join('.')
        expect(edit.at(a).at(b).field(field)).toEqual(edit.at(joined).field(field))
        expect(edit.at('').field(field)).toEqual(edit.field(field))
        expect(edit.at(a).at('').container(field)).toEqual(edit.at(a).container(field))
      },
    )
  })

  it('rows and containers join the same way as fields', () => {
    forAll(
      (next) => [pathGen(next), pathGen(next), fieldNameGen(next)] as const,
      ([prefix, path, id]) => {
        const edit = createEditable(true).at(prefix)
        const expected = [prefix, path].filter(Boolean).join('.')
        expect(edit.container(path)['data-pve-container']).toBe(expected)
        expect(edit.row(path, { id, blockType: 'hero' })['data-pve-field']).toBe(expected)
      },
    )
  })

  it('a disabled Editable marks nothing at any depth', () => {
    forAll(
      (next) => [arrayOf(pathGen, 4)(next), pathGen(next)] as const,
      ([prefixes, path]) => {
        const edit = prefixes.reduce((inner, prefix) => inner.at(prefix), createEditable(false))
        expect(edit.field(path)).toEqual({})
        expect(edit.scope({ global: 'header' })).toEqual({})
        expect(edit.enabled).toBe(false)
      },
    )
  })
})

describe('form-path mapping holds for generated schemas', () => {
  it('every generated data path resolves to its own leaf field', () => {
    forAll(schemaGen, (built) => {
      const resolved = resolveDataPath({
        fields: built.fields,
        path: built.dataPath.join('.'),
        getBlockType: (container, index) => built.blockTypes[`${container}.${index}`],
      })
      expect(resolved?.field).toBe(built.leaf)
    })
  })

  // Sibling blocks with a field of the same name can't be told apart without the row's block type,
  // which is why the page sends it; without it the resolver still lands on a field of that name.
  it('without row block types, a path still resolves to a field of the same name and type', () => {
    forAll(schemaGen, (built) => {
      const resolved = resolveDataPath({ fields: built.fields, path: built.dataPath.join('.') })
      expect(resolved?.field).toEqual(built.leaf)
    })
  })

  it('row numbers never change the schema path', () => {
    forAll(
      (next) => [schemaGen(next), nat(99)(next)] as const,
      ([built, shift]) => {
        const moved = built.dataPath.map((segment) =>
          /^\d+$/.test(segment) ? String(Number(segment) + shift) : segment,
        )
        const at = (path: string[]) => resolveDataPath({ fields: built.fields, path: path.join('.') })?.schemaPath
        expect(at(moved)).toBe(at(built.dataPath))
      },
    )
  })

  it('the schema path, wrappers aside, is the permission key Payload uses for the same field', () => {
    forAll(schemaGen, (built) => {
      const path = built.dataPath.join('.')
      const resolved = resolveDataPath({
        fields: built.fields,
        path,
        getBlockType: (container, index) => built.blockTypes[`${container}.${index}`],
      })
      const named = resolved!.schemaPath
        .split('.')
        .filter((segment) => !segment.startsWith('_index-'))
        .join('.')
      expect(named).toBe(built.permissionKey.join('.'))
      expect(permissionKeyForPath(path, (rowPath) => built.blockTypes[rowPath])).toBe(built.permissionKey.join('.'))
    })
  })

  it("a data path survives the round trip through the form field's id", () => {
    forAll(schemaGen, (built) => {
      const path = built.dataPath.join('.')
      expect(isValidDataPath(path)).toBe(true)
      const element = elementChain(['field-wrapper-outer', fieldElementId(path)])
      expect(pathFromFormElement(element)).toBe(path)
    })
  })

  it('a path with anything but names, numbers and dots never reaches a selector', () => {
    const segments = arrayOf(oneOf(fieldNameGen, indexGen), 3)
    const hostile: Gen<string> = (next) =>
      `${segments(next).join('.')}${constantFrom('"', "'", ']', '[', ' ', '#', '>', '\\', '/', ',', '..', ':', '*')(next)}${segments(next).join('.')}`
    forAll(
      hostile,
      (path) => {
        expect(isValidDataPath(path)).toBe(false)
        expect(resolveDataPath({ fields: [{ name: 'a', type: 'text' }], path })).toBeNull()
      },
      // Empty segments that splitting on dots would quietly drop
      ['a.', '.a', 'a..', '..a'],
    )
  })
})
