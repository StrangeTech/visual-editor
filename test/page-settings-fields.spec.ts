import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { pageSettingsFields, sectionsFieldPath } from '../src/plugin/utils/pageSettingsFields'

// Page settings shows the document's fields without its sections. The filter
// drops the blocks field and any tab (or wrapper) that only held it, at any depth, and keeps the rest.

const sections: FieldSchemaLike = { blocks: [], name: 'layout', type: 'blocks' }

describe('pageSettingsFields', () => {
  it('drops a top-level blocks field and keeps everything else in order', () => {
    const fields: FieldSchemaLike[] = [
      { name: 'title', type: 'text' },
      sections,
      { name: 'publishedAt', type: 'date' },
    ]
    expect(pageSettingsFields(fields)).toEqual([
      { name: 'title', type: 'text' },
      { name: 'publishedAt', type: 'date' },
    ])
  })

  it('drops a tab left empty and keeps the other tabs', () => {
    const seo: FieldSchemaLike['tabs'] = [
      { fields: [{ name: 'title', type: 'text' }], name: 'meta' },
    ]
    const fields: FieldSchemaLike[] = [
      { name: 'title', type: 'text' },
      { tabs: [{ fields: [sections] }, ...seo!], type: 'tabs' },
    ]
    expect(pageSettingsFields(fields)).toEqual([
      { name: 'title', type: 'text' },
      { tabs: seo, type: 'tabs' },
    ])
  })

  it('drops a tabs field whose every tab is left empty', () => {
    const fields: FieldSchemaLike[] = [
      { name: 'title', type: 'text' },
      { tabs: [{ fields: [sections] }], type: 'tabs' },
    ]
    expect(pageSettingsFields(fields)).toEqual([{ name: 'title', type: 'text' }])
  })

  it('finds the blocks field at any depth, inside rows, collapsibles and tabs', () => {
    const fields: FieldSchemaLike[] = [
      {
        fields: [
          {
            tabs: [
              {
                fields: [
                  { fields: [sections, { name: 'kept', type: 'text' }], type: 'row' },
                  { fields: [sections], type: 'row' },
                ],
              },
            ],
            type: 'tabs',
          },
        ],
        type: 'collapsible',
      },
    ]
    expect(pageSettingsFields(fields)).toEqual([
      {
        fields: [
          {
            tabs: [{ fields: [{ fields: [{ name: 'kept', type: 'text' }], type: 'row' }] }],
            type: 'tabs',
          },
        ],
        type: 'collapsible',
      },
    ])
  })

  it('looks inside groups, and keeps a second blocks field in another group', () => {
    // g.layout is the sections; only.layout is a second blocks field, so it stays
    const fields: FieldSchemaLike[] = [
      { fields: [sections, { name: 'a', type: 'text' }], name: 'g', type: 'group' },
      { fields: [sections], name: 'only', type: 'group' },
    ]
    expect(pageSettingsFields(fields)).toEqual([
      { fields: [{ name: 'a', type: 'text' }], name: 'g', type: 'group' },
      { fields: [sections], name: 'only', type: 'group' },
    ])
  })

  it('drops a group left empty once its sections go', () => {
    const fields: FieldSchemaLike[] = [
      { fields: [sections], name: 'only', type: 'group' },
      { fields: [{ name: 'a', type: 'text' }], name: 'g', type: 'group' },
    ]
    expect(sectionsFieldPath(fields)).toBe('only.layout')
    expect(pageSettingsFields(fields)).toEqual([
      { fields: [{ name: 'a', type: 'text' }], name: 'g', type: 'group' },
    ])
  })

  it('keeps a second blocks field: only the one listed as sections leaves Page settings', () => {
    const more: FieldSchemaLike = { blocks: [], name: 'sidebar', type: 'blocks' }
    const fields: FieldSchemaLike[] = [{ name: 'title', type: 'text' }, sections, more]
    expect(sectionsFieldPath(fields)).toBe('layout')
    expect(pageSettingsFields(fields)).toEqual([{ name: 'title', type: 'text' }, more])
  })

  it('keeps an array whole: blocks inside its rows are the row’s, not the page’s', () => {
    const list: FieldSchemaLike = {
      fields: [{ blocks: [], name: 'inner', type: 'blocks' }],
      name: 'list',
      type: 'array',
    }
    expect(pageSettingsFields([list])).toEqual([list])
  })

  it('leaves the fields it was given untouched', () => {
    const fields: FieldSchemaLike[] = [{ tabs: [{ fields: [sections] }], type: 'tabs' }]
    const copy = structuredClone(fields)
    pageSettingsFields(fields)
    expect(fields).toEqual(copy)
  })
})

describe('sectionsFieldPath', () => {
  it('finds the sections inside an unnamed tab, and under a named tab or group by its name', () => {
    expect(
      sectionsFieldPath([
        { name: 'title', type: 'text' },
        { tabs: [{ fields: [sections] }], type: 'tabs' },
      ]),
    ).toBe('layout')
    expect(
      sectionsFieldPath([{ tabs: [{ fields: [sections], name: 'content' }], type: 'tabs' }]),
    ).toBe('content.layout')
    expect(sectionsFieldPath([{ fields: [sections], name: 'body', type: 'group' }])).toBe(
      'body.layout',
    )
    expect(sectionsFieldPath([{ fields: [sections], type: 'row' }])).toBe('layout')
  })

  it('never looks inside a list, and is null without sections', () => {
    expect(sectionsFieldPath([{ fields: [sections], name: 'list', type: 'array' }])).toBeNull()
    expect(sectionsFieldPath([{ name: 'title', type: 'text' }])).toBeNull()
  })
})
