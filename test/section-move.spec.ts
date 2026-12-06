import { describe, expect, it } from 'vitest'

import {
  anchorForGap,
  gapForAnchor,
  lineGap,
  moveAnchor,
  pageDropPlaces,
  placeForGap,
  stepPlace,
} from '../src/plugin/utils/sectionMove'

// Moving a section in the panel's list. Places are 0-based among the form's
// rows; a gap is where the drop line sits, 0 above the first row to the row count under the last.

const ids = ['a', 'b', 'c', 'd', 'e']

describe('places and gaps', () => {
  it('draws the line under the row a section moves down past, and above the one it moves up past', () => {
    // 02 to third: the line between 03 and 04
    expect(lineGap(1, 2)).toBe(3)
    // 04 to second: the line between 01 and 02
    expect(lineGap(3, 1)).toBe(1)
    // Not moved yet: the line above itself
    expect(lineGap(1, 1)).toBe(1)
  })

  it('lands a section dropped in a gap where the line was', () => {
    for (const from of [0, 1, 4]) {
      for (let to = 0; to < ids.length; to++) {
        expect(placeForGap(from, lineGap(from, to))).toBe(to)
      }
    }
    // The gaps on either side of the section itself leave it where it is
    expect(placeForGap(1, 1)).toBe(1)
    expect(placeForGap(1, 2)).toBe(1)
  })

  it('steps one place at a time and stays inside the list', () => {
    expect(stepPlace(1, 1, 5)).toBe(2)
    expect(stepPlace(0, -1, 5)).toBe(0)
    expect(stepPlace(4, 1, 5)).toBe(4)
  })
})

describe('naming a gap to the page by a row', () => {
  it('names a gap by the row under it, and the last gap by the last row', () => {
    expect(anchorForGap(ids, 0)).toEqual({ rowId: 'a', side: 'before' })
    expect(anchorForGap(ids, 3)).toEqual({ rowId: 'd', side: 'before' })
    expect(anchorForGap(ids, 5)).toEqual({ rowId: 'e', side: 'after' })
    expect(anchorForGap(ids, 6)).toBeNull()
    expect(anchorForGap([], 0)).toBeNull()
  })

  it('reads a gap the page names back, and nothing else', () => {
    expect(gapForAnchor(ids, { rowId: 'c', side: 'after' })).toBe(3)
    expect(gapForAnchor(ids, { rowId: 'd', side: 'before' })).toBe(3)
    expect(gapForAnchor(ids, { rowId: 'zz', side: 'before' })).toBeNull()
    expect(gapForAnchor(ids, { rowId: 'c', side: 'middle' })).toBeNull()
    expect(gapForAnchor(ids, { rowId: 3, side: 'after' })).toBeNull()
    expect(gapForAnchor(ids, null)).toBeNull()
    expect(gapForAnchor(ids, 'c')).toBeNull()
  })

  it('turns a drag the page reports into places in the form', () => {
    // 02 dragged below 03 on the page: it would be third
    expect(pageDropPlaces(ids, { anchor: { rowId: 'd', side: 'before' }, rowId: 'b' })).toEqual({
      from: 1,
      to: 2,
    })
    expect(pageDropPlaces(ids, { anchor: { rowId: 'e', side: 'after' }, rowId: 'a' })).toEqual({
      from: 0,
      to: 4,
    })
    expect(pageDropPlaces(ids, { anchor: { rowId: 'd', side: 'before' }, rowId: 'x' })).toBeNull()
    expect(pageDropPlaces(ids, { rowId: 'b' })).toBeNull()
    expect(pageDropPlaces(ids, null)).toBeNull()
  })
})

describe('the move a drop makes', () => {
  it('goes next to the row now in the place it lands, on the side it moved past', () => {
    expect(moveAnchor(ids, 1, 3)).toEqual({ rowId: 'd', side: 'after' })
    expect(moveAnchor(ids, 3, 1)).toEqual({ rowId: 'b', side: 'before' })
  })

  it('is no move where it started, or outside the list', () => {
    expect(moveAnchor(ids, 2, 2)).toBeNull()
    expect(moveAnchor(ids, 2, 9)).toBeNull()
    expect(moveAnchor(ids, 9, 2)).toBeNull()
  })
})
