/**
 * Rows for automatic markup: the element children of an `<EditableBlocks>` wrapper are its
 * blocks field's rows, in order. Refused, no row marks at all, when the counts differ: a block
 * that drew nothing (the website template's RenderBlocks draws nothing for an unknown block type)
 * would shift every row after it onto the wrong section.
 */
import type { PveAutoRow } from '../protocol'

import { PVE_ATTR, PVE_OVERLAY_ATTR } from '../attrs'
import { devWarn } from '../dev'
import { BLOCKS_ATTR } from './attrs'

export type RowMark = { element: Element; row: PveAutoRow }

/** The wrapper's direct rows from the admin: `<path>.<n>`, in the form's order. */
const rowsOf = (path: string, rows: PveAutoRow[]): PveAutoRow[] =>
  rows.filter(
    (row) => row.path.startsWith(`${path}.`) && /^\d+$/.test(row.path.slice(path.length + 1)),
  )

const warned = new Set<string>()

/** The row marks for one wrapper, or none when its children and the form's rows don't pair up. */
export function rowMarks(wrapper: Element, rows: PveAutoRow[]): RowMark[] {
  const path = wrapper.getAttribute(BLOCKS_ATTR)
  if (!path) return []
  const expected = rowsOf(path, rows)
  const children = [...wrapper.children].filter((child) => !child.hasAttribute(PVE_OVERLAY_ATTR))
  // The site marked these rows itself
  if (
    children.some(
      (child) => child.hasAttribute(PVE_ATTR.row) && !child.hasAttribute('data-pve-auto'),
    )
  ) {
    return []
  }
  if (children.length !== expected.length) {
    const key = `${path}:${children.length}:${expected.length}`
    if (!warned.has(key)) {
      warned.add(key)
      devWarn(
        `<EditableBlocks path="${path}"> holds ${children.length} elements for ${expected.length} rows, ` +
          'so its sections get no row marks. Render one element per block, or mark the rows with edit.row.',
      )
    }
    return []
  }
  return children.map((element, index) => ({ element, row: expected[index]! }))
}
