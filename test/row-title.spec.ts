import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { rowTitle, rowWordFields } from '../src/plugin/utils/rowTitle'

// A list row in the panel is named by its own words. A Two Column column starts with a radio
// ("text" or "image"), which is a setting: the row is named by its label and heading.

const column: FieldSchemaLike[] = [
  { name: 'kind', type: 'radio' },
  { name: 'label', type: 'text' },
  { name: 'heading', type: 'text' },
  { name: 'body', type: 'textarea' },
  { name: 'image', type: 'upload' },
]

describe('rowWordFields', () => {
  it('lists text, textarea and email fields in order, through rows, collapsibles and unnamed tabs', () => {
    expect(
      rowWordFields([
        { name: 'kind', type: 'select' },
        { fields: [{ name: 'a', type: 'text' }], type: 'row' },
        { fields: [{ name: 'b', type: 'textarea' }], type: 'collapsible' },
        {
          tabs: [{ fields: [{ name: 'c', type: 'email' }] }, { fields: [{ name: 'd', type: 'text' }], name: 'meta' }],
          type: 'tabs',
        },
        { fields: [{ name: 'e', type: 'text' }], name: 'g', type: 'group' },
      ]),
    ).toEqual(['a', 'b', 'c'])
  })

  it('leaves out hidden fields, such as the id Payload gives every row', () => {
    const quote = [
      { name: 'quote', type: 'textarea' },
      { admin: { hidden: true }, name: 'id', type: 'text' },
    ] as FieldSchemaLike[]
    expect(rowWordFields(quote)).toEqual(['quote'])
    expect(rowTitle({ id: '6b113f19a340ac12ad1b09b1', quote: '' }, rowWordFields(quote))).toBeNull()
  })
})

describe('rowTitle', () => {
  it('names a Two Column text column by its words, never its kind', () => {
    const data = { body: 'More', heading: 'Our approach', id: 'x', kind: 'text', label: 'Why' }
    expect(rowTitle(data, rowWordFields(column))).toBe('Why · Our approach')
  })

  it('reads the words in schema order, whatever order the data has', () => {
    const data = { heading: 'Our approach', kind: 'text' }
    expect(rowTitle(data, rowWordFields(column))).toBe('Our approach')
  })

  it('has no title for an image column, so the row keeps its number', () => {
    expect(rowTitle({ image: '12', kind: 'image' }, rowWordFields(column))).toBeNull()
  })

  it('without the row’s fields, keeps reading its first texts', () => {
    expect(rowTitle({ id: 'x', quote: 'Built to last', who: 'Ana' })).toBe('Built to last')
    expect(rowTitle({ figure: '38', label: 'Buildings completed' })).toBe('38 · Buildings completed')
  })
})
