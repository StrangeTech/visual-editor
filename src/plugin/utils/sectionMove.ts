import type { PveRowAnchor } from '../../core'

/**
 * Moving a section in the panel's list. A section moving from place `from` to place `to`
 * (both 0-based, among the form's rows) lands next to the row now at `to`: after it when moving
 * down, before it when moving up. The drop line sits in a gap, 0 above the first row to `count`
 * under the last.
 */

/** The gap the drop line is drawn in for a section moving from `from` to `to`. */
export const lineGap = (from: number, to: number): number => (to > from ? to + 1 : to)

/** Where a section from `from` lands when dropped in `gap`. */
export const placeForGap = (from: number, gap: number): number => (gap > from ? gap - 1 : gap)

/** One step up or down for the keyboard, kept inside the list. */
export const stepPlace = (to: number, step: -1 | 1, count: number): number =>
  Math.max(0, Math.min(count - 1, to + step))

/** The row a gap is named by for the page: the row under it, or the last row for the gap under all. */
export const anchorForGap = (ids: string[], gap: number): null | PveRowAnchor => {
  if (ids.length === 0 || gap < 0 || gap > ids.length) {
    return null
  }
  return gap < ids.length
    ? { rowId: ids[gap]!, side: 'before' }
    : { rowId: ids[ids.length - 1]!, side: 'after' }
}

const isAnchor = (value: unknown): value is PveRowAnchor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PveRowAnchor).rowId === 'string' &&
  ((value as PveRowAnchor).side === 'after' || (value as PveRowAnchor).side === 'before')

/**
 * The gap a page names by a row, among the form's rows. Null when the anchor isn't one (it comes
 * from the page, which is untrusted) or its row isn't in the form.
 */
export const gapForAnchor = (ids: string[], anchor: unknown): null | number => {
  if (!isAnchor(anchor)) {
    return null
  }
  const index = ids.indexOf(anchor.rowId)
  return index < 0 ? null : anchor.side === 'after' ? index + 1 : index
}

/**
 * A drag the page reports, as places in the form's rows: the section's place now and where it
 * would land. Null when the page names rows the form doesn't have.
 */
export const pageDropPlaces = (
  ids: string[],
  drop: unknown,
): null | { from: number; to: number } => {
  if (typeof drop !== 'object' || drop === null) {
    return null
  }
  const { anchor, rowId } = drop as { anchor?: unknown; rowId?: unknown }
  const from = typeof rowId === 'string' ? ids.indexOf(rowId) : -1
  const gap = gapForAnchor(ids, anchor)
  return from < 0 || gap === null ? null : { from, to: placeForGap(from, gap) }
}

/** The row a section moving from `from` to `to` goes next to, and on which side. Null: no move. */
export const moveAnchor = (ids: string[], from: number, to: number): null | PveRowAnchor => {
  if (to === from || !ids[from] || !ids[to]) {
    return null
  }
  return { rowId: ids[to]!, side: to > from ? 'after' : 'before' }
}
