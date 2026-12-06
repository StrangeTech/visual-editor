import { describe, expect, it } from 'vitest'

import { hidesMarks, sourceMarks, sourceOffset } from '../src/core/editor/sourceOffsets'

/**
 * The seeded hero headline, as stored and as the page shows it: `Lines` puts each line in its own
 * block (the page's words get a "\n" between blocks) and `Emphasis` drops the paired asterisks.
 */
const SOURCE = 'Buildings that\nhold the *light*'
const STYLED = 'Buildings that\nhold the light'

/** Where `marker` sits in `text`, with the marker taken out: "ab|c" is 2 in "abc". */
const at = (marked: string): { offset: number; text: string } => ({
  offset: marked.indexOf('|'),
  text: marked.replace('|', ''),
})

/** The source offset for a point marked "|" in the styled words, shown as "|" in the source. */
const mapped = (styled: string, source: string): string => {
  const { offset, text } = at(styled)
  const j = sourceOffset(text, offset, source)
  return `${source.slice(0, j)}|${source.slice(j)}`
}

describe('sourceOffset: a point in the styled words, as an offset in the source', () => {
  it('maps plain words one to one', () => {
    expect(mapped('Buil|dings that\nhold the light', SOURCE)).toBe(
      'Buil|dings that\nhold the *light*',
    )
    expect(mapped('|Buildings that\nhold the light', SOURCE)).toBe(
      '|Buildings that\nhold the *light*',
    )
  })

  it('puts a point inside coloured words inside them, past the opening asterisk', () => {
    expect(mapped('Buildings that\nhold the |light', SOURCE)).toBe(
      'Buildings that\nhold the *|light*',
    )
    expect(mapped('Buildings that\nhold the lig|ht', SOURCE)).toBe(
      'Buildings that\nhold the *lig|ht*',
    )
  })

  it('puts the end of coloured words before the closing asterisk', () => {
    expect(mapped('Buildings that\nhold the light|', SOURCE)).toBe(
      'Buildings that\nhold the *light|*',
    )
  })

  it('keeps the end of a line on that line and the start of the next on the next', () => {
    expect(mapped('Buildings that|\nhold the light', SOURCE)).toBe(
      'Buildings that|\nhold the *light*',
    )
    expect(mapped('Buildings that\n|hold the light', SOURCE)).toBe(
      'Buildings that\n|hold the *light*',
    )
  })

  it('handles emphasis at the start and the end of a line', () => {
    const source = '*Light* first\nthen *last*'
    expect(mapped('|Light first\nthen last', source)).toBe('*|Light* first\nthen *last*')
    expect(mapped('Light| first\nthen last', source)).toBe('*Light|* first\nthen *last*')
    expect(mapped('Light first\nthen last|', source)).toBe('*Light* first\nthen *last|*')
    expect(mapped('Light first\nthen |last', source)).toBe('*Light* first\nthen *|last*')
  })

  it('steps over the spaces the page trims from a line', () => {
    const source = '  Buildings that   \n   hold the *light*  '
    expect(mapped('Buildings that|\nhold the light', source)).toBe(
      '  Buildings that|   \n   hold the *light*  ',
    )
    expect(mapped('Buildings that\n|hold the light', source)).toBe(
      '  Buildings that   \n   |hold the *light*  ',
    )
    expect(mapped('|Buildings that\nhold the light', source)).toBe(
      '  |Buildings that   \n   hold the *light*  ',
    )
  })

  it('steps over the blank lines the page drops', () => {
    const source = 'One\n\n\nTwo'
    expect(mapped('One\n|Two', source)).toBe('One\n\n\n|Two')
    expect(mapped('One|\nTwo', source)).toBe('One|\n\n\nTwo')
  })

  it('treats a lone asterisk as a character the page shows', () => {
    const source = 'Five * stars'
    expect(mapped('Five |* stars', source)).toBe('Five |* stars')
    expect(mapped('Five *| stars', source)).toBe('Five *| stars')
    const unpaired = 'a *b* c*'
    expect(mapped('a b c|*', unpaired)).toBe('a *b* c|*')
    expect(mapped('a b c*|', unpaired)).toBe('a *b* c*|')
  })

  it('puts a point after coloured words, before plain ones, next to the plain one', () => {
    expect(mapped('b|c', '*b*c')).toBe('*b*|c')
  })

  it('maps raw text node data, where the page collapses spaces with CSS', () => {
    const source = 'Halden & Rye is a studio.\nWe design homes.'
    expect(mapped('Halden & Rye is a studio.\nWe |design homes.', source)).toBe(
      'Halden & Rye is a studio.\nWe |design homes.',
    )
  })

  it('steps over words the page adds around the field, such as a separator', () => {
    // A section label drawn after its number: "01 · Selected projects", the number another field's
    expect(mapped(' · S|elected projects', 'Selected projects')).toBe('S|elected projects')
    expect(mapped(' · |Selected projects', 'Selected projects')).toBe('|Selected projects')
  })

  it('stays inside the source for points past its end and text the page changed', () => {
    expect(sourceOffset('abc', 99, 'ab')).toBe(2)
    expect(sourceOffset('xyz', 2, 'abc')).toBeLessThanOrEqual(3)
    expect(sourceOffset('', 0, '')).toBe(0)
  })
})

describe('sourceMarks: what the page hides of the source', () => {
  it('finds the paired asterisks, the coloured words and the line ends', () => {
    expect(sourceMarks(SOURCE)).toEqual({
      breaks: [14],
      marks: [24, 30],
      runs: [[25, 30]],
    })
  })

  it('pairs asterisks line by line, as the page does', () => {
    // An asterisk never pairs across a line break; a lone one is a character
    expect(sourceMarks('a *b\nc* d')).toEqual({ breaks: [4], marks: [], runs: [] })
    expect(sourceMarks('*a* *b* c*')).toEqual({
      breaks: [],
      marks: [0, 2, 4, 6],
      runs: [
        [1, 2],
        [5, 6],
      ],
    })
  })

  it('never pairs an empty run', () => {
    expect(sourceMarks('a ** b')).toEqual({ breaks: [], marks: [], runs: [] })
  })
})

describe('hidesMarks: whether the page hides paired asterisks', () => {
  it('is false when the page shows them as typed, true when it hides them', () => {
    expect(hidesMarks(STYLED, SOURCE)).toBe(true)
    expect(hidesMarks('Buildings that\nhold the *light*', SOURCE)).toBe(false)
  })

  it('is null when the source has no pair to tell by', () => {
    expect(hidesMarks('Plain words', 'Plain words')).toBeNull()
  })
})
