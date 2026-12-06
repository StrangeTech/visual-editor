import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import {
  collectValidationIssues,
  issueText,
  type ValidationFormState,
} from '../src/plugin/utils/validationIssues'

const schema = [
  { label: 'Title', name: 'title', type: 'text' },
  {
    blocks: [
      {
        fields: [
          { label: 'Headline', name: 'heading', type: 'textarea' },
          {
            fields: [{ label: 'Label', name: 'label', type: 'text' }],
            label: 'Button',
            name: 'primary',
            type: 'group',
          },
        ],
        slug: 'hero',
      },
      {
        fields: [
          {
            fields: [
              { label: 'Quote', name: 'quote', type: 'textarea' },
              {
                fields: [{ name: 'name', type: 'text' }],
                label: 'Sources',
                name: 'sources',
                type: 'array',
              },
            ],
            label: 'Quotes',
            name: 'quotes',
            type: 'array',
          },
        ],
        slug: 'testimonials',
      },
      { fields: [{ label: 'Body', name: 'body', type: 'textarea' }], slug: 'text' },
    ],
    name: 'layout',
    type: 'blocks',
  },
] as unknown as FieldSchemaLike[]

const blockLabels = { hero: 'Hero', testimonials: 'Testimonials' }

const rows = {
  rows: [
    { blockType: 'hero', id: 'a' },
    { blockType: 'testimonials', id: 'b' },
    { blockType: 'text', id: 'c' },
  ],
}

const required = 'This field is required.'

const collect = (fields: ValidationFormState, sectionOrder?: string[]) =>
  collectValidationIssues({ blockLabels, blocksMap: {}, fields, schema, sectionOrder })

describe('validation issues from the form state', () => {
  it('names a field by its section number, its block label and its own label', () => {
    const issues = collect({
      layout: { ...rows, errorPaths: ['layout.0.heading'], valid: false },
      'layout.0.heading': { errorMessage: required, valid: false, value: '' },
    })
    expect(issues).toEqual([
      {
        fieldLabel: 'Headline',
        message: required,
        path: 'layout.0.heading',
        section: { label: 'Hero', number: '01', path: 'layout.0' },
      },
    ])
    expect(issueText(issues[0]!)).toBe('01 Hero · Headline: This field is required.')
  })

  it('names a field in a nested array by each list and its row number', () => {
    const issues = collect({
      layout: rows,
      'layout.1.quotes': { rows: [{ id: 'q1' }, { id: 'q2' }], valid: false },
      'layout.1.quotes.1.quote': { errorMessage: required, valid: false },
      'layout.1.quotes.0.sources.2.name': { errorMessage: 'Too long.', valid: false },
    })
    expect(issues.map(issueText)).toEqual([
      '02 Testimonials · Quotes 2 / Quote: This field is required.',
      '02 Testimonials · Quotes 1 / Sources 3 / Name: Too long.',
    ])
    expect(issues.map((issue) => issue.section?.path)).toEqual(['layout.1', 'layout.1'])
  })

  it('names a field inside a group by the group and the field', () => {
    const [issue] = collect({
      layout: rows,
      'layout.0.primary.label': { errorMessage: required, valid: false },
    })
    expect(issueText(issue!)).toBe('01 Hero · Button / Label: This field is required.')
  })

  it('leaves out containers that are invalid only because of a field inside them', () => {
    const issues = collect({
      layout: { ...rows, errorPaths: ['layout.1.quotes.0.quote'], valid: false },
      'layout.1.quotes': {
        errorPaths: ['layout.1.quotes.0.quote'],
        rows: [{ id: 'q1' }],
        valid: false,
      },
      'layout.1.quotes.0.quote': { errorMessage: required, valid: false },
    })
    expect(issues.map((issue) => issue.path)).toEqual(['layout.1.quotes.0.quote'])
  })

  it('keeps a container’s own error, and drops a stale one left behind by a fixed rule', () => {
    const own = collect({
      layout: rows,
      'layout.1.quotes': {
        errorMessage: 'This field requires at least 2 rows.',
        errorPaths: ['layout.1.quotes'],
        rows: [{ id: 'q1' }],
        valid: false,
      },
    })
    expect(own.map(issueText)).toEqual([
      '02 Testimonials · Quotes: This field requires at least 2 rows.',
    ])

    const stale = collect({
      layout: rows,
      'layout.1.quotes': {
        errorMessage: 'This field requires at least 2 rows.',
        errorPaths: ['layout.1.quotes.0.quote'],
        rows: [{ id: 'q1' }, { id: 'q2' }],
        valid: false,
      },
      'layout.1.quotes.0.quote': { errorMessage: required, valid: false },
    })
    expect(stale.map((issue) => issue.path)).toEqual(['layout.1.quotes.0.quote'])
  })

  it('ignores fixed fields, hidden fields and invalid fields with no message', () => {
    const issues = collect({
      layout: rows,
      // Payload leaves the old message in place when a field becomes valid
      'layout.0.heading': { errorMessage: required, valid: true },
      'layout.0.primary.label': { errorMessage: required, passesCondition: false, valid: false },
      'layout.2.body': { valid: false },
    })
    expect(issues).toEqual([])
  })

  it('lists fields outside the sections first, without a section', () => {
    const issues = collect({
      layout: rows,
      'layout.2.body': { errorMessage: required, valid: false },
      title: { errorMessage: required, valid: false },
      'layout.0.heading': { errorMessage: required, valid: false },
    })
    expect(issues.map(issueText)).toEqual([
      'Title: This field is required.',
      '01 Hero · Headline: This field is required.',
      // A block with no label in the map goes by its slug
      '03 text · Body: This field is required.',
    ])
    expect(issues[0]!.section).toBeNull()
  })

  it('numbers sections as the page shows them when the page has reported its order', () => {
    // The testimonials row draws nothing, so the text block is the second section on the page
    const issues = collect(
      {
        layout: rows,
        'layout.2.body': { errorMessage: required, valid: false },
        'layout.1.quotes.0.quote': { errorMessage: required, valid: false },
      },
      ['layout.0', 'layout.2'],
    )
    expect(issues.map(issueText)).toEqual([
      // Not on the page, so not on the rail: no number, listed where it is stored
      'Testimonials · Quotes 1 / Quote: This field is required.',
      '02 text · Body: This field is required.',
    ])
    expect(issues[0]!.section?.number).toBeNull()
  })

  it('never gives two sections the same number', () => {
    const issues = collect(
      {
        layout: rows,
        'layout.0.heading': { errorMessage: required, valid: false },
        'layout.1.quotes.0.quote': { errorMessage: required, valid: false },
        'layout.2.body': { errorMessage: required, valid: false },
      },
      ['layout.0', 'layout.2'],
    )
    const numbers = issues.map((issue) => issue.section?.number).filter(Boolean)
    expect(numbers).toEqual(['01', '02'])
  })

  it('lists sections in the order the page shows them, not the order they are stored', () => {
    // The page draws the text block first and the hero second; testimonials draws nothing
    const issues = collect(
      {
        layout: rows,
        'layout.0.heading': { errorMessage: required, valid: false },
        'layout.1.quotes.0.quote': { errorMessage: required, valid: false },
        'layout.2.body': { errorMessage: required, valid: false },
      },
      ['layout.2', 'layout.0'],
    )
    expect(issues.map(issueText)).toEqual([
      '01 text · Body: This field is required.',
      '02 Hero · Headline: This field is required.',
      // Not on the page: no number, after the drawn section stored before it
      'Testimonials · Quotes 1 / Quote: This field is required.',
    ])
  })

  it('falls back to the path’s own name when the schema has no such field', () => {
    const [issue] = collect({
      layout: rows,
      'layout.0.ghostField': { errorMessage: 'Odd.', valid: false },
    })
    expect(issueText(issue!)).toBe('01 Hero · Ghost field: Odd.')
  })
})
