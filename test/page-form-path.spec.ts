import { describe, expect, it } from 'vitest'

import { pageToFormPath } from '../src/plugin/utils/pageFormPath'

// A section the page names maps to the form by row id; a row the form no
// longer has maps to nothing, never to the page's stale path.

const rows = [{ id: 'a' }, { id: 'hidden' }, { id: 'b' }]
const sections = [
  { path: 'layout.0', rowId: 'a' },
  { path: 'layout.2', rowId: 'b' },
]

describe('pageToFormPath', () => {
  it('finds the section by its row id, past a row the page does not draw', () => {
    expect(pageToFormPath({ pagePath: 'layout.2', rows, sections, sectionsPath: 'layout' })).toBe(
      'layout.2',
    )
    const moved = [{ id: 'b' }, { id: 'a' }]
    expect(pageToFormPath({ pagePath: 'layout.0', rows: moved, sections, sectionsPath: 'layout' })).toBe(
      'layout.1',
    )
  })

  it('is null for a section whose row the form no longer has', () => {
    const removed = [{ id: 'a' }, { id: 'hidden' }]
    expect(
      pageToFormPath({ pagePath: 'layout.2', rows: removed, sections, sectionsPath: 'layout' }),
    ).toBeNull()
  })

  it('keeps the page path where no row id ties them', () => {
    expect(pageToFormPath({ pagePath: 'layout.4', rows, sections, sectionsPath: 'layout' })).toBe(
      'layout.4',
    )
    expect(
      pageToFormPath({ pagePath: 'layout.0', rows, sections: [{ path: 'layout.0' }], sectionsPath: 'layout' }),
    ).toBe('layout.0')
    expect(pageToFormPath({ pagePath: 'layout.0', rows: undefined, sections, sectionsPath: 'layout' })).toBe(
      'layout.0',
    )
  })
})
