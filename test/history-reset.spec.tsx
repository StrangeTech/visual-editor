// @vitest-environment jsdom
import type { BlockOpHistory } from '../src/plugin/components/VisualEditorController/useBlockOpHistory'

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Remove a section, Discard, then Undo put the removed row back with the id
 * Discard had already restored, so two rows shared an id and the draft saved a duplicated block.
 */

type Row = { blockType: string; id: string }
const state = {
  fields: {} as Record<string, unknown>,
  unpublishedVersionCount: 0,
}
const addFieldRow = vi.fn()
const removeFieldRow = vi.fn()

const setRows = (rows: Row[]) => {
  state.fields = {
    layout: { rows },
    ...Object.fromEntries(rows.map((row, index) => [`layout.${index}.heading`, { value: row.id }])),
  }
}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useDocumentInfo: () => ({ unpublishedVersionCount: state.unpublishedVersionCount }),
  useForm: () => ({
    addFieldRow,
    getFields: () => state.fields,
    moveFieldRow: vi.fn(),
    removeFieldRow,
  }),
}))

const { useBlockOpHistory } =
  await import('../src/plugin/components/VisualEditorController/useBlockOpHistory')
const { snapshotRow } = await import('../src/plugin/utils/rowSnapshot')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const schemaFields = [{ blocks: [{ fields: [], slug: 'text' }], name: 'layout', type: 'blocks' }]

let history: BlockOpHistory
const Probe = () => {
  history = useBlockOpHistory({ blocksMap: {}, schemaFields: schemaFields as never })
  return null
}

describe('undo after the form is reset', () => {
  let root: ReturnType<typeof createRoot>
  let container: HTMLDivElement

  const render = async () => {
    await act(async () => root.render(<Probe />))
  }

  beforeEach(async () => {
    addFieldRow.mockClear()
    container = document.createElement('div')
    root = createRoot(container)
    state.unpublishedVersionCount = 2
    setRows([
      { blockType: 'text', id: 'a' },
      { blockType: 'text', id: 'b' },
    ])
    await render()
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  /** Removes row b through the history, as the remove op does. */
  const removeB = () => {
    const snapshot = snapshotRow(state.fields as never, 'layout', 1)!
    setRows([{ blockType: 'text', id: 'a' }])
    history.recordRemove('layout', 1, snapshot)
  }

  it('never re-inserts a row whose id the form already holds', async () => {
    removeB()
    await render()
    // Something outside the history (another tab's restore, a paste) brought row b back
    setRows([
      { blockType: 'text', id: 'a' },
      { blockType: 'text', id: 'b' },
    ])
    let applied = true
    await act(async () => {
      applied = history.undo()
    })
    expect(applied, 'the undo is refused').toBe(false)
    expect(addFieldRow).not.toHaveBeenCalled()
  })

  it('forgets every step when Discard (or Publish) leaves no unpublished changes', async () => {
    removeB()
    await render()
    expect(history.canUndo).toBe(true)

    // Discard: the kit resets the form to the live version and zeroes the unpublished count
    setRows([
      { blockType: 'text', id: 'a' },
      { blockType: 'text', id: 'b' },
    ])
    state.unpublishedVersionCount = 0
    await render()
    expect(history.canUndo, 'nothing left to undo').toBe(false)
    expect(history.canRedo).toBe(false)
  })
})
