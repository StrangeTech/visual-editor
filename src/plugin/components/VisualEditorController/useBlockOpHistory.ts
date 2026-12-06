import { useEffect, useRef, useState } from 'react'

import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { RowLink } from '../../utils/rowChain'
import type { RowSnapshot } from '../../utils/rowSnapshot'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { useDocumentInfo, useForm } from '../../internal/payload-internals'
import { resolveRowIndexById } from '../../utils/blockOps'
import { resolveDataPath } from '../../utils/fieldPaths'
import { followRows, rowChainOf } from '../../utils/rowChain'
import { rowIds, snapshotRow } from '../../utils/rowSnapshot'

const MAX_HISTORY = 50

/**
 * One reversible step, addressed by row id (indices shift under other edits).
 * Applying a step returns its inverse, so undo and redo share one executor.
 */
type HistoryStep =
  | { idsBefore: string[]; path: string; type: 'remove-added' }
  | { path: string; rowId: string; toIndex: number; type: 'move' }
  | { path: string; rowId: string; type: 'remove' }
  | { path: string; rowIndex: number; snapshot: RowSnapshot; type: 'insert' }
  /** A field's text set back to `value`: its rows followed by id, as they can move. */
  | { chain: RowLink[]; path: string; type: 'text'; value: string }

export type BlockOpHistory = {
  canRedo: boolean
  canUndo: boolean
  /** A row was added or duplicated into `path`; `idsBefore` are the row ids before it. */
  recordInsert: (path: string, idsBefore: string[]) => void
  recordMove: (path: string, rowId: string, fromIndex: number) => void
  /** Call with the snapshot taken just before the row was removed. */
  recordRemove: (path: string, rowIndex: number, snapshot: RowSnapshot) => void
  /** A field typed on the page: the whole session, `before` being its value when it began. */
  recordText: (path: string, before: string) => void
  /** False when the step no longer applies (its row is gone); the step is dropped. */
  redo: () => boolean
  undo: () => boolean
}

/**
 * Undo/redo for block ops made through the visual editor, and for each session of typing on the
 * page, as one step. Other form edits (typing in the panel) are not tracked; a step whose
 * row has disappeared fails and is dropped.
 */
export const useBlockOpHistory = ({
  blocksMap,
  schemaFields,
}: {
  blocksMap: BlocksMapLike
  schemaFields: FieldSchemaLike[]
}): BlockOpHistory => {
  const { addFieldRow, dispatchFields, getFields, moveFieldRow, removeFieldRow, setModified } =
    useForm()
  const undoStack = useRef<HistoryStep[]>([])
  const redoStack = useRef<HistoryStep[]>([])
  // Stacks live in refs (handlers run between renders); this mirrors their size for the buttons
  const [sizes, setSizes] = useState({ redo: 0, undo: 0 })
  const syncSizes = (): void => setSizes({ redo: redoStack.current.length, undo: undoStack.current.length })

  // Discard and Publish reset the form to a saved version, which none of the steps were made on:
  // both leave no unpublished changes, so that is when the stacks go
  const { unpublishedVersionCount } = useDocumentInfo()
  const lastUnpublished = useRef(unpublishedVersionCount)
  useEffect(() => {
    if (lastUnpublished.current && !unpublishedVersionCount) {
      undoStack.current = []
      redoStack.current = []
      setSizes({ redo: 0, undo: 0 })
    }
    lastUnpublished.current = unpublishedVersionCount
  }, [unpublishedVersionCount])

  const apply = (step: HistoryStep): HistoryStep | null => {
    const fields = getFields()
    switch (step.type) {
      case 'insert': {
        const resolved = resolveDataPath({ blocksMap, fields: schemaFields, path: step.path })
        // A row with this id is back already (Discard restored it): a second would share its id
        if (!resolved || !fields[step.path] || rowIds(fields, step.path).includes(step.snapshot.id)) {
          return null
        }
        addFieldRow({
          blockType: step.snapshot.blockType,
          path: step.path,
          rowIndex: Math.min(step.rowIndex, rowIds(fields, step.path).length),
          schemaPath: resolved.schemaPath,
          subFieldState: step.snapshot.subFieldState,
        })
        return { path: step.path, rowId: step.snapshot.id, type: 'remove' }
      }
      case 'move': {
        const fromIndex = resolveRowIndexById(fields, step.path, step.rowId)
        if (fromIndex === null) {
          return null
        }
        const toIndex = Math.min(step.toIndex, rowIds(fields, step.path).length - 1)
        moveFieldRow({ moveFromIndex: fromIndex, moveToIndex: toIndex, path: step.path })
        return { path: step.path, rowId: step.rowId, toIndex: fromIndex, type: 'move' }
      }
      case 'remove': {
        const rowIndex = resolveRowIndexById(fields, step.path, step.rowId)
        const snapshot = rowIndex === null ? null : snapshotRow(fields, step.path, rowIndex)
        if (rowIndex === null || !snapshot) {
          return null
        }
        removeFieldRow({ path: step.path, rowIndex })
        return { path: step.path, rowIndex, snapshot, type: 'insert' }
      }
      case 'text': {
        const path = followRows(fields, step.path, step.chain)
        const current = path ? fields[path] : undefined
        if (!path || !current) {
          return null
        }
        const value = typeof current.value === 'string' ? current.value : ''
        dispatchFields({ path, type: 'UPDATE', value: step.value })
        setModified(true)
        return { chain: rowChainOf(fields, path), path, type: 'text', value }
      }
      case 'remove-added': {
        // The new row's id is only known once the form re-rendered — exactly one id must be new
        const before = new Set(step.idsBefore)
        const added = rowIds(fields, step.path).filter((id) => !before.has(id))
        return added.length === 1 ? apply({ path: step.path, rowId: added[0]!, type: 'remove' }) : null
      }
    }
  }

  const record = (step: HistoryStep): void => {
    undoStack.current = [...undoStack.current, step].slice(-MAX_HISTORY)
    redoStack.current = []
    syncSizes()
  }

  const travel = (from: typeof undoStack, to: typeof undoStack): boolean => {
    const step = from.current.at(-1)
    if (!step) {
      return false
    }
    from.current = from.current.slice(0, -1)
    const inverse = apply(step)
    if (inverse) {
      to.current = [...to.current, inverse].slice(-MAX_HISTORY)
    }
    syncSizes()
    return inverse !== null
  }

  const undo = useLatestCallback(() => travel(undoStack, redoStack))
  const redo = useLatestCallback(() => travel(redoStack, undoStack))

  return {
    canRedo: sizes.redo > 0,
    canUndo: sizes.undo > 0,
    recordInsert: (path, idsBefore) => record({ idsBefore, path, type: 'remove-added' }),
    recordMove: (path, rowId, fromIndex) => record({ path, rowId, toIndex: fromIndex, type: 'move' }),
    recordRemove: (path, rowIndex, snapshot) => record({ path, rowIndex, snapshot, type: 'insert' }),
    recordText: (path, before) =>
      record({ chain: rowChainOf(getFields(), path), path, type: 'text', value: before }),
    redo,
    undo,
  }
}
