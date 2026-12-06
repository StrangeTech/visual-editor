import type { PveBlockOps, PveOp, PveSectionAction, PveSectionOps } from '../../core'

/**
 * What may be done to a section the page doesn't draw, an image section whose image was
 * deleted for one: the page has no tag or region for it, so its actions come from the form. The
 * same rules as the page's own (`opsForRow`): the enabled ops, the right to change the sections,
 * and a move only with another row to move past. Null when nothing may be done.
 */
export const formSectionOps = ({
  blockOps,
  canUpdate,
  rowCount,
}: {
  blockOps: PveBlockOps
  canUpdate: boolean
  rowCount: number
}): null | PveSectionOps => {
  if (!canUpdate) {
    return null
  }
  const ops: PveSectionOps = {
    add: blockOps.add,
    duplicate: blockOps.duplicate,
    edit: false,
    move: blockOps.move && rowCount > 1,
    remove: blockOps.remove,
    reveal: false,
  }
  return ops.add || ops.duplicate || ops.move || ops.remove ? ops : null
}

/**
 * A section head's action on a section the page doesn't draw, as the op the page would send for
 * one it draws. A move steps one row in the form, which is how the panel numbers sections; the
 * page's own move steps over rows it doesn't draw, and this row is one of those.
 */
export const formSectionOp = ({
  action,
  containerPath,
  rowId,
  rowIndex,
  scope,
}: {
  action: PveSectionAction
  containerPath: string
  rowId: string
  rowIndex: number
  scope: string
}): null | Omit<PveOp, 'opId'> => {
  switch (action) {
    case 'add-above':
      return { anchor: { rowId, side: 'before' }, containerPath, op: 'add', rowIndex, scope }
    case 'add-below':
      return { anchor: { rowId, side: 'after' }, containerPath, op: 'add', rowIndex: rowIndex + 1, scope }
    case 'duplicate':
    case 'remove':
      return { containerPath, op: action, rowId, rowIndex, scope }
    case 'move-down':
    case 'move-up': {
      const step = action === 'move-up' ? -1 : 1
      return {
        containerPath,
        moveFromIndex: rowIndex,
        moveToIndex: rowIndex + step,
        op: 'move',
        rowId,
        scope,
        step,
      }
    }
    default:
      return null
  }
}
