import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { fieldInfo, sectionFields, sectionTitle } from '../src/plugin/utils/sectionNames'

const schema = [
  {
    blocks: [
      {
        fields: [
          { label: 'Caption', name: 'caption', type: 'text' },
          { label: 'Caption, right', name: 'captionEnd', type: 'text' },
          {
            fields: [{ name: 'title', type: 'text' }],
            label: 'Rows',
            name: 'items',
            type: 'array',
          },
        ],
        slug: 'linkIndex',
      },
      {
        fields: [
          { label: 'Headline', maxLength: 60, name: 'heading', type: 'textarea' },
          {
            fields: [
              { name: 'url', type: 'text' },
              { name: 'label', type: 'text' },
            ],
            name: 'link',
            type: 'group',
          },
        ],
        slug: 'hero',
      },
      {
        fields: [
          {
            fields: [
              { label: 'Label', name: 'label', type: 'text' },
              { label: 'Heading', name: 'heading', type: 'text' },
            ],
            name: 'head',
            type: 'group',
          },
        ],
        slug: 'testimonials',
      },
    ],
    name: 'layout',
    type: 'blocks',
  },
] as unknown as FieldSchemaLike[]

const fields = {
  layout: {
    rows: [
      { blockType: 'hero', id: 'a' },
      { blockType: 'linkIndex', id: 'b' },
      { blockType: 'testimonials', id: 'c' },
    ],
  },
  'layout.0.heading': { value: 'Buildings that\nhold the *light*' },
  'layout.1.caption': { value: 'Selected projects' },
  'layout.1.items': { rows: [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }] },
  'layout.2.head.label': { value: 'In their words' },
}

describe('section and field names', () => {
  it('names a section from its caption or label before its heading, as one plain line', () => {
    expect(sectionTitle(fields, 'layout.1')).toBe('Selected projects')
    expect(sectionTitle(fields, 'layout.2')).toBe('In their words')
    expect(sectionTitle(fields, 'layout.0')).toBe('Buildings that hold the light')
    expect(sectionTitle(fields, 'layout.9')).toBeNull()
  })

  it('reads a field’s label, kind and limit from the schema', () => {
    expect(fieldInfo({ blocksMap: {}, fields, path: 'layout.0.heading', schema })).toEqual({
      kind: 'textarea',
      label: 'Headline',
      maxLength: 60,
    })
    expect(fieldInfo({ blocksMap: {}, fields, path: 'layout.0.link', schema })?.kind).toBe('link')
  })

  it('lists the fields a section shows on the page, once each, with list counts', () => {
    expect(
      sectionFields({
        blocksMap: {},
        fields,
        regionPaths: [
          'layout.1',
          'layout.1.caption',
          'layout.1.captionEnd',
          'layout.1.items.0.title',
          'layout.1.items.1.title',
        ],
        rowPath: 'layout.1',
        schema,
      }),
    ).toEqual([
      { count: undefined, label: 'Caption', path: 'layout.1.caption' },
      { count: undefined, label: 'Caption, right', path: 'layout.1.captionEnd' },
      { count: 4, label: 'Rows', path: 'layout.1.items' },
    ])
    // A plain group is listed by the fields inside it
    expect(
      sectionFields({
        blocksMap: {},
        fields,
        regionPaths: ['layout.2.head.label'],
        rowPath: 'layout.2',
        schema,
      }),
    ).toEqual([{ count: undefined, label: 'Label', path: 'layout.2.head.label' }])
  })
})
