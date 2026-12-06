import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { listLabels } from '../src/plugin/utils/listLabels'

// An empty list on the page reads "No quotes yet" with "Add quote", in
// the list's own words; the document's own list of sections says only "Add section", since the
// panel already says the page has none.

const quotes = {
  fields: [{ name: 'quote', type: 'textarea' }],
  labels: { plural: 'quotes', singular: 'quote' },
  name: 'quotes',
  type: 'array',
} as FieldSchemaLike

const schema: FieldSchemaLike[] = [
  {
    blocks: [{ fields: [quotes], slug: 'testimonials' }],
    labels: { plural: 'sections', singular: 'section' },
    name: 'layout',
    type: 'blocks',
  } as FieldSchemaLike,
]

const t = (key: string, vars?: Record<string, number | string>): string =>
  key === 'fields:addLabel' ? `Add ${vars?.label}` : `No ${vars?.label} yet`

describe('listLabels', () => {
  it('names an empty list by its own labels', () => {
    expect(
      listLabels({
        containers: ['layout.2.quotes'],
        getBlockType: () => 'testimonials',
        schema,
        sectionsPath: 'layout',
        t,
      }),
    ).toEqual({ 'layout.2.quotes': { add: 'Add quote', empty: 'No quotes yet' } })
  })

  it('gives the sections list its Add only', () => {
    expect(
      listLabels({
        containers: ['layout'],
        getBlockType: () => undefined,
        schema,
        sectionsPath: 'layout',
        t,
      }),
    ).toEqual({ layout: { add: 'Add section' } })
  })

  it('skips a container the schema does not know', () => {
    expect(
      listLabels({
        containers: ['nowhere'],
        getBlockType: () => undefined,
        schema,
        sectionsPath: 'layout',
        t,
      }),
    ).toEqual({})
  })

  it('reads a translated label in its first language', () => {
    const translated = [
      { ...quotes, labels: { plural: { en: 'quotes' }, singular: { en: 'quote' } } },
    ] as unknown as FieldSchemaLike[]
    expect(
      listLabels({
        containers: ['quotes'],
        getBlockType: () => undefined,
        schema: translated,
        sectionsPath: null,
        t,
      }),
    ).toEqual({ quotes: { add: 'Add quote', empty: 'No quotes yet' } })
  })
})
