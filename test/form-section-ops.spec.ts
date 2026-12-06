import { describe, expect, it } from 'vitest'

import { ALL_BLOCK_OPS } from '../src/core'
import { planBlockOp } from '../src/plugin/utils/blockOps'
import { formSectionOp, formSectionOps } from '../src/plugin/utils/formSectionOps'

// A section the page doesn't draw (an image section whose image was
// deleted) had no Move, Duplicate or Remove, and Payload's form is hidden. Its actions now come
// from the form and go through the same block-op handler as the page's, by row id.

const rows = { layout: { rows: [{ id: 'hero' }, { id: 'cta' }, { id: 'image' }] } }
const scope = 'collection:pages;id:1'

const plan = (action: Parameters<typeof formSectionOp>[0]['action']) => {
  const op = formSectionOp({ action, containerPath: 'layout', rowId: 'image', rowIndex: 2, scope })
  return op && planBlockOp({ enabledOps: ALL_BLOCK_OPS, fields: rows, op: { ...op, opId: 'x' } })
}

describe('actions on a section the page does not draw', () => {
  it('moves it one row in the form, as the panel numbers it', () => {
    expect(plan('move-up')).toEqual({ moveFromIndex: 2, moveToIndex: 1, type: 'move' })
  })

  it('duplicates and removes it by its row id', () => {
    expect(plan('duplicate')).toEqual({ rowIndex: 2, type: 'duplicate' })
    expect(plan('remove')).toEqual({ rowIndex: 2, type: 'remove' })
  })

  it('adds a section next to it', () => {
    expect(plan('add-above')).toEqual({ rowIndex: 2, type: 'add' })
    expect(plan('add-below')).toEqual({ rowIndex: 3, type: 'add' })
  })

  it('has nothing to edit or show on the page', () => {
    expect(plan('edit')).toBeNull()
    expect(plan('reveal')).toBeNull()
  })

  it('offers what the page would: the enabled ops, a move only past another row, none without access', () => {
    expect(formSectionOps({ blockOps: ALL_BLOCK_OPS, canUpdate: true, rowCount: 3 })).toEqual({
      add: true,
      duplicate: true,
      edit: false,
      move: true,
      remove: true,
      reveal: false,
    })
    expect(formSectionOps({ blockOps: ALL_BLOCK_OPS, canUpdate: true, rowCount: 1 })?.move).toBe(false)
    expect(
      formSectionOps({
        blockOps: { add: false, duplicate: false, move: false, remove: false },
        canUpdate: true,
        rowCount: 3,
      }),
    ).toBeNull()
    expect(formSectionOps({ blockOps: ALL_BLOCK_OPS, canUpdate: false, rowCount: 3 })).toBeNull()
  })
})
