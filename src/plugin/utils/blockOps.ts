import type { PveBlockOps, PveOp } from '../../core'

import type { BlockOpsOptions } from '../index'
import type { PluginTranslationKey } from '../translations/index'

import { isValidDataPath } from './formFocus'

export type FormRowsLike = Record<string, undefined | { rows?: { blockType?: string; id: string }[] }>

export type BlockOpPlan =
  | { error: string; type: 'error' }
  | { moveFromIndex: number; moveToIndex: number; type: 'move' }
  | { rowIndex: number; type: 'add' }
  | { rowIndex: number; type: 'duplicate' }
  | { rowIndex: number; type: 'remove' }
  | { type: 'noop' }

/** Per-entity plugin config → the op-enable map shipped in `hello`. */
export const normalizeBlockOps = (options: BlockOpsOptions | false | undefined): PveBlockOps => {
  if (options === false) {
    return { add: false, duplicate: false, move: false, remove: false }
  }
  return {
    add: options?.add !== false,
    duplicate: options?.duplicate !== false,
    move: options?.move !== false,
    remove: options?.remove !== false,
  }
}

export const resolveRowIndexById = (fields: FormRowsLike, containerPath: string, rowId: string): null | number => {
  const index = fields[containerPath]?.rows?.findIndex((row) => row.id === rowId) ?? -1
  return index >= 0 ? index : null
}

const boundedInt = (value: number | undefined, max: number): null | number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : null

/**
 * Where a move puts the row, as `moveFieldRow`'s target (remove, then insert), from the form's
 * current rows. A step goes to the next row the page draws in that direction; an anchor puts the
 * row on its side of the anchor row. The page's own indexes are the fallback for ops with neither.
 */
const resolveMoveTarget = (
  op: PveOp,
  rows: { id: string }[],
  from: number,
): 'unknown-row' | null | number => {
  if (op.step === 1 || op.step === -1) {
    const shown = Array.isArray(op.visibleRowIds) ? new Set(op.visibleRowIds) : null
    for (let index = from + op.step; index >= 0 && index < rows.length; index += op.step) {
      if (!shown || shown.has(rows[index]!.id)) {
        return index
      }
    }
    return from
  }
  if (op.anchor) {
    const anchor = rows.findIndex((row) => row.id === op.anchor!.rowId)
    if (anchor < 0) {
      return 'unknown-row'
    }
    if (anchor === from) {
      return from
    }
    const afterRemoval = anchor > from ? anchor - 1 : anchor
    return op.anchor.side === 'before' ? afterRemoval : afterRemoval + 1
  }
  return boundedInt(op.moveToIndex, rows.length - 1)
}

/**
 * Validates an untrusted iframe op against current form state and maps it to a
 * dispatchable plan. Row identity wins over transmitted indexes: the current
 * index is re-resolved from form-state `rows` by id, falling back to the
 * transmitted index only when no id was sent; unknown ids error out → the
 * controller acks `{ ok: false }`.
 */
export const planBlockOp = (args: { enabledOps: PveBlockOps; fields: FormRowsLike; op: PveOp }): BlockOpPlan => {
  const { enabledOps, fields, op } = args
  if (!enabledOps[op.op]) {
    return { error: 'disabled', type: 'error' }
  }
  if (!isValidDataPath(op.containerPath)) {
    return { error: 'invalid-path', type: 'error' }
  }
  const container = fields[op.containerPath]
  if (!container) {
    return { error: 'unknown-container', type: 'error' }
  }
  const rows = container.rows ?? []

  if (op.op === 'add') {
    if (op.anchor) {
      const anchorIndex = resolveRowIndexById(fields, op.containerPath, op.anchor.rowId)
      if (anchorIndex === null) {
        return { error: 'unknown-row', type: 'error' }
      }
      return { rowIndex: op.anchor.side === 'before' ? anchorIndex : anchorIndex + 1, type: 'add' }
    }
    return { rowIndex: boundedInt(op.rowIndex, rows.length) ?? rows.length, type: 'add' }
  }

  const rowIndex = op.rowId
    ? (resolveRowIndexById(fields, op.containerPath, op.rowId) ?? -1)
    : (boundedInt(op.rowIndex, rows.length - 1) ?? -1)
  if (rowIndex < 0) {
    return { error: 'unknown-row', type: 'error' }
  }

  switch (op.op) {
    case 'duplicate':
      return { rowIndex, type: 'duplicate' }
    case 'move': {
      const moveToIndex = resolveMoveTarget(op, rows, rowIndex)
      if (moveToIndex === 'unknown-row' || moveToIndex === null) {
        return { error: moveToIndex ?? 'invalid-move', type: 'error' }
      }
      return moveToIndex === rowIndex ? { type: 'noop' } : { moveFromIndex: rowIndex, moveToIndex, type: 'move' }
    }
    case 'remove':
      return { rowIndex, type: 'remove' }
  }
}

const BLOCK_OP_ERROR_KEYS: Record<string, PluginTranslationKey> = {
  disabled: 'pluginVisualEditor:errorDisabled',
  'invalid-move': 'pluginVisualEditor:errorInvalidMove',
  'invalid-path': 'pluginVisualEditor:errorUnknownField',
  'not-allowed': 'pluginVisualEditor:errorNotAllowed',
  'unknown-container': 'pluginVisualEditor:errorUnknownField',
  'unknown-row': 'pluginVisualEditor:errorUnknownRow',
}

/** Translation key explaining a failed `op-ack`; `undefined` for a user cancel. */
export const blockOpErrorKey = (error: string | undefined): PluginTranslationKey | undefined => {
  if (error === 'cancelled') {
    return undefined
  }
  return (error && BLOCK_OP_ERROR_KEYS[error]) || 'pluginVisualEditor:errorUnexpected'
}
