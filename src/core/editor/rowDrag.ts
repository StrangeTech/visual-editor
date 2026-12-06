import type { DropIndicator } from '../overlay/indicators'
import type { PveOutlineDrop, PveRowAnchor } from '../protocol'
import type { ScannedRegion } from '../scanner'
import type { BlockOps } from './blockOps'

import {
  computeDropGap,
  detectOrientation,
  dropIndicatorLine,
  gapToMoveToIndex,
  startDragSession,
} from '../overlay/dnd'
import { containerPathOf, rowIndexOf } from './paths'

export type RowDrag = {
  /** A drag is in progress — hover tracking pauses meanwhile. */
  readonly active: boolean
  cancel: () => void
  /** The row being dragged and the row it would land next to, for the admin's panel. */
  readonly drop: null | PveOutlineDrop
  /**
   * Draws the drop line next to a row, for a move the admin's panel is making, and returns
   * where it is in the page's viewport; null hides it.
   */
  showNextTo: (target: null | { row: ScannedRegion; side: PveRowAnchor['side'] }) => null | number
  start: (row: ScannedRegion, event: PointerEvent) => void
}

/** The row a gap among `rows` is named by: the row under it, or the last row for the gap under all. */
const anchorFor = (rows: ScannedRegion[], gap: number): null | PveRowAnchor => {
  const row = gap < rows.length ? rows[gap] : rows[rows.length - 1]
  return row?.rowId ? { rowId: row.rowId, side: gap < rows.length ? 'before' : 'after' } : null
}

/** Chip drag handle → drop indicator between sibling rows → `move` op on drop. */
export const createRowDrag = ({
  blockOps,
  dropIndicator,
  onChange = () => {},
}: {
  blockOps: Pick<BlockOps, 'sendOp' | 'siblingRows'>
  dropIndicator: DropIndicator
  /** Where the drag would drop changed: the admin's panel follows. */
  onChange?: () => void
}): RowDrag => {
  let cleanup: (() => void) | null = null
  let drop: null | PveOutlineDrop = null

  const setDrop = (next: null | PveOutlineDrop): void => {
    if (
      drop?.rowId === next?.rowId &&
      drop?.anchor.rowId === next?.anchor.rowId &&
      drop?.anchor.side === next?.anchor.side
    ) {
      return
    }
    drop = next
    onChange()
  }

  const start = (row: ScannedRegion, event: PointerEvent): void => {
    if (!row.rowId || cleanup) {
      return
    }
    const rowId = row.rowId
    const rows = blockOps.siblingRows(row)
    if (rows.length < 2) {
      return
    }
    // Gaps count the shown rows, so the drop is placed among them and named by row id: a block
    // that draws nothing has a stored index but no gap
    const position = rows.findIndex((sibling) => sibling.element === row.element)
    if (position < 0) {
      return
    }
    const orientation = detectOrientation(rows.map((sibling) => sibling.element.getBoundingClientRect()))
    let lastGap: null | number = null

    const endDrag = (): void => {
      cleanup = null
      dropIndicator.hide()
      setDrop(null)
    }

    cleanup = startDragSession({
      onCancel: endDrag,
      onDrag: (point) => {
        const rects = rows.map((sibling) => sibling.element.getBoundingClientRect())
        lastGap = computeDropGap(rects, point, orientation)
        const line = dropIndicatorLine(rects, lastGap, orientation)
        if (line) {
          dropIndicator.show(line)
        }
        const anchor = anchorFor(rows, lastGap)
        setDrop(anchor ? { anchor, rowId } : null)
      },
      onDrop: () => {
        const gap = lastGap
        endDrag()
        if (gap === null) {
          return
        }
        const to = gapToMoveToIndex(gap, position)
        const target = to === null ? undefined : rows[to]
        if (!target?.rowId) {
          return
        }
        blockOps.sendOp({
          anchor: { rowId: target.rowId, side: to! > position ? 'after' : 'before' },
          containerPath: containerPathOf(row.path),
          moveFromIndex: rowIndexOf(row.path),
          moveToIndex: rowIndexOf(target.path),
          op: 'move',
          rowId,
          scope: row.scope,
        })
      },
      startEvent: event,
    })
  }

  return {
    get active() {
      return cleanup !== null
    },
    cancel: () => {
      cleanup?.()
      cleanup = null
      dropIndicator.hide()
      setDrop(null)
    },
    get drop() {
      return drop
    },
    showNextTo: (target) => {
      // The page's own drag draws its own line
      if (cleanup) {
        return null
      }
      const rows = target ? blockOps.siblingRows(target.row) : []
      const position = target ? rows.findIndex((row) => row.element === target.row.element) : -1
      const rects = rows.map((row) => row.element.getBoundingClientRect())
      const line =
        target && position >= 0
          ? dropIndicatorLine(rects, position + (target.side === 'after' ? 1 : 0))
          : null
      if (!line) {
        dropIndicator.hide()
        return null
      }
      dropIndicator.show(line)
      return line.y
    },
    start,
  }
}
