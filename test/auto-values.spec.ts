/**
 * The values the admin sends the page for automatic markup. Text, textarea and rich
 * text (Lexical flattened to plain text), a link's label for its link group, each upload's file
 * URLs (each media document read once), and each blocks field's rows.
 */
import { describe, expect, it, vi } from 'vitest'

import type { Field } from 'payload'

import type { AutoFieldLike } from '../src/core/auto/candidates'

import { autoValuesFromData, lexicalText, mediaUrls } from '../src/core/auto/candidates'
import { markupContract } from '../src/check/contract'
import { autoValuesFromForm, createUploadResolver } from '../src/plugin/utils/autoValues'

const rich = (...blocks: unknown[]) => ({ root: { type: 'root', children: blocks } })
const para = (...children: unknown[]) => ({ type: 'paragraph', children })
const text = (value: string) => ({ type: 'text', text: value })

/** The link field of Payload's website template (src/fields/link.ts), simplified. */
const link = (name = 'link'): AutoFieldLike => ({
  name,
  type: 'group',
  fields: [
    {
      type: 'row',
      fields: [
        { name: 'type', type: 'radio' },
        { name: 'newTab', type: 'checkbox' },
      ],
    },
    { name: 'reference', type: 'relationship', relationTo: ['pages'] },
    { name: 'url', type: 'text' },
    { name: 'label', type: 'text' },
  ],
})

/** The website template's pages, cut down to what the editor reads. */
const fields: AutoFieldLike[] = [
  { name: 'title', type: 'text' },
  {
    type: 'tabs',
    tabs: [
      {
        fields: [
          {
            name: 'hero',
            type: 'group',
            fields: [
              { name: 'type', type: 'select' },
              { name: 'richText', type: 'richText' },
              { name: 'links', type: 'array', fields: [link()] },
              { name: 'media', type: 'upload', relationTo: 'media' },
            ],
          },
        ],
      },
      {
        fields: [
          {
            name: 'layout',
            type: 'blocks',
            blocks: [
              {
                slug: 'cta',
                fields: [
                  { name: 'richText', type: 'richText' },
                  { name: 'links', type: 'array', fields: [link()] },
                ],
              },
              {
                slug: 'mediaBlock',
                fields: [{ name: 'media', type: 'upload', relationTo: 'media' }],
              },
              {
                slug: 'nested',
                fields: [
                  {
                    name: 'inner',
                    type: 'blocks',
                    blocks: [{ slug: 'leaf', fields: [{ name: 'words', type: 'text' }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
      { name: 'meta', fields: [{ name: 'description', type: 'textarea' }] },
    ],
  },
  { name: 'secret', type: 'text', admin: { hidden: true } },
  { name: 'note', type: 'text', hidden: true },
  { name: 'slug', type: 'text', admin: { disabled: true } },
]

const data = {
  title: 'Home',
  hero: {
    type: 'highImpact',
    richText: rich(
      { type: 'heading', tag: 'h1', children: [text('Payload Website Template')] },
      para(
        text('Visit the '),
        { type: 'link', children: [text('admin dashboard')] },
        text(' now.'),
      ),
    ),
    links: [
      { id: 'l1', link: { type: 'reference', label: 'All posts', url: null } },
      { id: 'l2', link: { type: 'custom', label: '', url: '/contact' } },
    ],
    media: 7,
  },
  layout: [
    {
      id: 'row-a',
      blockType: 'cta',
      richText: rich(para(text('This is a call to action'))),
      links: [{ id: 'l3', link: { type: 'custom', label: 'All posts', url: '/posts' } }],
    },
    {
      id: 'row-b',
      blockType: 'mediaBlock',
      media: { id: 8, relationTo: 'media', url: '/api/media/file/b.webp' },
    },
    {
      id: 'row-c',
      blockType: 'nested',
      inner: [{ id: 'leaf-1', blockType: 'leaf', words: 'Deep' }],
    },
  ],
  meta: { description: 'A site' },
  secret: 'hidden text',
  note: 'not in the admin',
  slug: 'home',
}

describe('lexicalText: Payload rich text as plain text', () => {
  it('reads headings, paragraphs, links, line breaks and lists', () => {
    expect(lexicalText(data.hero.richText)).toBe(
      'Payload Website Template\nVisit the admin dashboard now.',
    )
    expect(
      lexicalText(rich(para(text('a'), { type: 'linebreak' }, text('b')))),
      'a line break',
    ).toBe('a\nb')
    expect(
      lexicalText(
        rich({
          type: 'list',
          children: [
            { type: 'listitem', children: [text('one')] },
            { type: 'listitem', children: [text('two')] },
          ],
        }),
      ),
    ).toBe('one\ntwo')
  })

  it('gives null for anything that is not Lexical JSON', () => {
    for (const value of ['plain', null, 42, {}, { root: {} }, { root: { children: 'x' } }]) {
      expect(lexicalText(value), JSON.stringify(value)).toBeNull()
    }
  })
})

describe('autoValuesFromData: what the page may show', () => {
  const values = autoValuesFromData({ data, fields })

  it('lists text, textarea and rich text by path, with rich text flattened', () => {
    expect(values.texts).toEqual([
      { kind: 'line', path: 'title', text: 'Home' },
      {
        kind: 'rich',
        path: 'hero.richText',
        text: 'Payload Website Template\nVisit the admin dashboard now.',
      },
      { kind: 'link', path: 'hero.links.0.link', text: 'All posts' },
      { kind: 'rich', path: 'layout.0.richText', text: 'This is a call to action' },
      { kind: 'link', path: 'layout.0.links.0.link', text: 'All posts' },
      { kind: 'lines', path: 'meta.description', text: 'A site' },
    ])
  })

  it('gives a link label to its link group, never as a text of its own; an empty label gives nothing', () => {
    const paths = values.texts.map((t) => t.path)
    expect(paths).not.toContain('hero.links.0.link.label')
    expect(paths.filter((p) => p.startsWith('hero.links.1'))).toEqual([])
  })

  it('leaves out hidden and disabled fields, and blocks inside blocks', () => {
    const paths = values.texts.map((t) => t.path)
    for (const left of ['secret', 'note', 'slug', 'layout.2.inner.0.words']) {
      expect(paths, left).not.toContain(left)
    }
  })

  it("lists each upload's value by path, an id or a loaded document", () => {
    expect(values.uploads).toEqual([
      { path: 'hero.media', relationTo: 'media', value: 7 },
      {
        path: 'layout.1.media',
        relationTo: 'media',
        value: { id: 8, relationTo: 'media', url: '/api/media/file/b.webp' },
      },
    ])
  })

  it("lists each blocks field's rows with their ids and block types, top level only", () => {
    expect(values.rows).toEqual([
      { blockType: 'cta', id: 'row-a', path: 'layout.0' },
      { blockType: 'mediaBlock', id: 'row-b', path: 'layout.1' },
      { blockType: 'nested', id: 'row-c', path: 'layout.2' },
    ])
  })
})

describe('autoValuesFromForm: the same values from the admin form', () => {
  it("reads Payload's flat form state as the document it holds", () => {
    const form = {
      title: { value: 'Home' },
      'hero.type': { value: 'highImpact' },
      'hero.richText': { value: data.hero.richText },
      'hero.links': { disableFormData: true, rows: [{ id: 'l1' }], value: 1 },
      'hero.links.0.id': { value: 'l1' },
      'hero.links.0.link.type': { value: 'reference' },
      'hero.links.0.link.label': { value: 'All posts' },
      'hero.media': { value: 7 },
      layout: { disableFormData: true, rows: [{ blockType: 'cta', id: 'row-a' }], value: 1 },
      'layout.0.id': { value: 'row-a' },
      'layout.0.blockType': { value: 'cta' },
      'layout.0.richText': { value: data.layout[0]!.richText },
    }
    const values = autoValuesFromForm({ fields, form })
    expect(values.texts.map((t) => t.path)).toEqual([
      'title',
      'hero.richText',
      'hero.links.0.link',
      'layout.0.richText',
    ])
    expect(values.uploads).toEqual([{ path: 'hero.media', relationTo: 'media', value: 7 }])
    expect(values.rows).toEqual([{ blockType: 'cta', id: 'row-a', path: 'layout.0' }])
  })
})

describe('upload ids to file URLs', () => {
  const doc = (id: number) => ({
    id,
    sizes: { small: { url: `/api/media/file/m${id}-600.webp` }, empty: { url: null } },
    thumbnailURL: `/api/media/file/m${id}-300.webp`,
    url: `/api/media/file/m${id}.webp`,
  })

  it('mediaUrls lists the file, the thumbnail and each size', () => {
    expect(mediaUrls(doc(1))).toEqual([
      '/api/media/file/m1.webp',
      '/api/media/file/m1-300.webp',
      '/api/media/file/m1-600.webp',
    ])
    expect(mediaUrls(42)).toEqual([])
  })

  it('reads each media document once, however often it is asked for, and keeps loaded ones as they are', async () => {
    const fetchDoc = vi.fn(async (relationTo: string, id: number | string) => ({
      ...doc(Number(id)),
      relationTo,
    }))
    const resolve = createUploadResolver(fetchDoc)
    const uploads = [
      { path: 'hero.media', relationTo: 'media', value: 7 },
      { path: 'layout.1.media', relationTo: 'media', value: 7 },
      { path: 'layout.2.media', relationTo: 'media', value: { relationTo: 'media', value: 9 } },
      { path: 'layout.3.media', relationTo: 'media', value: doc(4) },
      { path: 'layout.4.media', relationTo: 'media', value: null },
    ]
    const first = await resolve(uploads)
    const second = await resolve(uploads)
    expect(second).toEqual(first)
    expect(fetchDoc.mock.calls).toEqual([
      ['media', 7],
      ['media', 9],
    ])
    expect(first).toEqual([
      { path: 'hero.media', urls: mediaUrls(doc(7)) },
      { path: 'layout.1.media', urls: mediaUrls(doc(7)) },
      { path: 'layout.2.media', urls: mediaUrls(doc(9)) },
      { path: 'layout.3.media', urls: mediaUrls(doc(4)) },
    ])
  })

  it('a document that fails to load gives no URLs, and is asked for again next time', async () => {
    let fail = true
    const fetchDoc = vi.fn(async (_relationTo: string, id: number | string) => {
      if (fail) throw new Error('offline')
      return doc(Number(id))
    })
    const resolve = createUploadResolver(fetchDoc)
    const uploads = [{ path: 'hero.media', relationTo: 'media', value: 7 }]
    expect(await resolve(uploads)).toEqual([])
    fail = false
    expect(await resolve(uploads)).toEqual([{ path: 'hero.media', urls: mediaUrls(doc(7)) }])
    expect(fetchDoc).toHaveBeenCalledTimes(2)
  })
})

describe('fields whose admin.condition is false give no candidates', () => {
  type Condition = (data: unknown, siblingData: unknown, ctx: { blockData: unknown }) => boolean
  const when = (condition: Condition) => ({ condition }) as AutoFieldLike['admin']

  const conditional: AutoFieldLike[] = [
    { name: 'kind', type: 'select' },
    // The root data decides
    {
      name: 'headline',
      type: 'text',
      admin: when((root) => (root as { kind?: string }).kind === 'big'),
    },
    {
      name: 'hero',
      type: 'group',
      fields: [
        { name: 'type', type: 'select' },
        // The sibling data decides
        {
          name: 'media',
          type: 'upload',
          relationTo: 'media',
          admin: when((_, sibling) => (sibling as { type?: string }).type === 'withImage'),
        },
        {
          name: 'caption',
          type: 'textarea',
          admin: when((_, sibling) => (sibling as { type?: string }).type === 'withImage'),
        },
        // A false condition on a group hides everything in it
        {
          name: 'cta',
          type: 'group',
          admin: when(() => false),
          fields: [{ name: 'words', type: 'text' }, link()],
        },
      ],
    },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [
        {
          slug: 'banner',
          fields: [
            { name: 'style', type: 'select' },
            {
              name: 'items',
              type: 'array',
              fields: [
                // The block's data decides, from inside an array row
                {
                  name: 'label',
                  type: 'text',
                  admin: when(
                    (_, __, { blockData }) => (blockData as { style?: string }).style === 'info',
                  ),
                },
              ],
            },
          ],
        },
      ],
    },
  ]

  const doc = (kind: string, heroType: string, style: string) => ({
    kind,
    headline: 'Big words',
    hero: {
      type: heroType,
      media: 7,
      caption: 'A caption',
      cta: { words: 'Act now', link: { type: 'custom', label: 'Go', url: '/go' } },
    },
    layout: [{ id: 'row-a', blockType: 'banner', style, items: [{ id: 'i1', label: 'Note' }] }],
  })

  it('a false condition, given root, sibling or block data, gives no text, image or link candidates', () => {
    const values = autoValuesFromData({
      data: doc('small', 'plain', 'warning'),
      fields: conditional,
    })
    expect(values.texts).toEqual([])
    expect(values.uploads).toEqual([])
    // Rows are sections, not fields: a section is still there
    expect(values.rows).toEqual([{ blockType: 'banner', id: 'row-a', path: 'layout.0' }])
  })

  it('a true condition keeps the field', () => {
    const values = autoValuesFromData({
      data: doc('big', 'withImage', 'info'),
      fields: conditional,
    })
    expect(values.texts.map((t) => t.path)).toEqual([
      'headline',
      'hero.caption',
      'layout.0.items.0.label',
    ])
    expect(values.uploads).toEqual([{ path: 'hero.media', relationTo: 'media', value: 7 }])
  })

  it('a condition that throws fails the walk, as it does in markupContract', () => {
    const throwing: AutoFieldLike[] = [
      {
        name: 'headline',
        type: 'text',
        admin: when(() => {
          throw new Error('condition broke')
        }),
      },
    ]
    const data = { headline: 'Big words' }
    expect(() => markupContract(throwing as unknown as Field[], data)).toThrow('condition broke')
    expect(() => autoValuesFromData({ data, fields: throwing })).toThrow('condition broke')
  })

  it('in the admin, a field whose form state fails its condition gives no candidates (client fields carry no condition)', () => {
    const fields: AutoFieldLike[] = [
      { name: 'headline', type: 'text' },
      {
        name: 'hero',
        type: 'group',
        fields: [
          { name: 'media', type: 'upload', relationTo: 'media' },
          { name: 'caption', type: 'textarea' },
        ],
      },
      { name: 'title', type: 'text' },
    ]
    const form = {
      headline: { passesCondition: false, value: 'Big words' },
      // Payload keeps a hidden group's value on the group's own entry
      hero: { passesCondition: false, value: { media: 7, caption: 'A caption' } },
      title: { value: 'Home' },
    }
    const values = autoValuesFromForm({ fields, form })
    expect(values.texts.map((t) => t.path)).toEqual(['title'])
    expect(values.uploads).toEqual([])
  })

  it('in the admin, children of a field that fails its condition give no candidates', () => {
    const fields: AutoFieldLike[] = [
      {
        name: 'hero',
        type: 'group',
        fields: [{ name: 'caption', type: 'textarea' }],
      },
    ]
    const form = {
      hero: { passesCondition: false },
      'hero.caption': { value: 'A caption' },
    }
    expect(autoValuesFromForm({ fields, form }).texts).toEqual([])
  })
})
