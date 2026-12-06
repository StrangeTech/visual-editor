// @vitest-environment jsdom
import type { BlockOpHistory } from '../src/plugin/components/VisualEditorController/useBlockOpHistory'

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A session of typing on the page is one step in the editor's history. Undo puts
 * the value from before the session back; Redo the value it ended with. The step follows its row by
 * id, so a section moved since is still the one changed, and a row that has gone fails the step.
 */

type Row = { blockType: string; id: string }
const state = { fields: {} as Record<string, { rows?: Row[]; value?: unknown }> }
const dispatchFields = vi.fn((action: { path: string; type: string; value: unknown }) => {
  if (action.type === 'UPDATE') {
    state.fields[action.path] = { ...state.fields[action.path], value: action.value }
  }
})
const setModified = vi.fn()

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useDocumentInfo: () => ({ unpublishedVersionCount: 1 }),
  useForm: () => ({
    addFieldRow: vi.fn(),
    dispatchFields,
    getFields: () => state.fields,
    moveFieldRow: vi.fn(),
    removeFieldRow: vi.fn(),
    setModified,
  }),
}))

const { useBlockOpHistory } =
  await import('../src/plugin/components/VisualEditorController/useBlockOpHistory')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const schemaFields = [{ blocks: [{ fields: [], slug: 'hero' }], name: 'layout', type: 'blocks' }]

let history: BlockOpHistory
const Probe = () => {
  history = useBlockOpHistory({ blocksMap: {}, schemaFields: schemaFields as never })
  return null
}

const rows = (...ids: string[]): Row[] => ids.map((id) => ({ blockType: 'hero', id }))

describe('a typing session on the page is one history step', () => {
  let root: ReturnType<typeof createRoot>

  const render = async () => {
    await act(async () => root.render(<Probe />))
  }

  beforeEach(async () => {
    dispatchFields.mockClear()
    setModified.mockClear()
    root = createRoot(document.createElement('div'))
    state.fields = {
      layout: { rows: rows('a', 'b') },
      'layout.0.heading': { value: 'First' },
      'layout.1.heading': { value: 'Buildings that\nhold the *morning light*' },
    }
    await render()
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('undo puts back the value from before the session, redo the one it ended with', async () => {
    await act(async () =>
      history.recordText('layout.1.heading', 'Buildings that\nhold the *light*'),
    )
    expect(history.canUndo).toBe(true)

    let applied = false
    await act(async () => {
      applied = history.undo()
    })
    expect(applied).toBe(true)
    expect(dispatchFields).toHaveBeenLastCalledWith({
      path: 'layout.1.heading',
      type: 'UPDATE',
      value: 'Buildings that\nhold the *light*',
    })
    expect(setModified).toHaveBeenCalledWith(true)
    expect(history.canUndo, 'the whole session was one step').toBe(false)
    expect(history.canRedo).toBe(true)

    await act(async () => {
      applied = history.redo()
    })
    expect(applied).toBe(true)
    expect(state.fields['layout.1.heading']?.value).toBe('Buildings that\nhold the *morning light*')
    expect(history.canUndo).toBe(true)
  })

  it('follows its section by id when sections have moved since', async () => {
    await act(async () => history.recordText('layout.1.heading', 'Before'))
    // Section b moved to the top
    state.fields = {
      layout: { rows: rows('b', 'a') },
      'layout.0.heading': { value: 'After' },
      'layout.1.heading': { value: 'First' },
    }
    await act(async () => {
      history.undo()
    })
    expect(dispatchFields).toHaveBeenLastCalledWith({
      path: 'layout.0.heading',
      type: 'UPDATE',
      value: 'Before',
    })
    expect(state.fields['layout.1.heading']?.value, 'the other section is untouched').toBe('First')
  })

  it('fails, and is dropped, when its section has gone', async () => {
    await act(async () => history.recordText('layout.1.heading', 'Before'))
    state.fields = { layout: { rows: rows('a') }, 'layout.0.heading': { value: 'First' } }
    let applied = true
    await act(async () => {
      applied = history.undo()
    })
    expect(applied).toBe(false)
    expect(dispatchFields).not.toHaveBeenCalled()
    expect(history.canUndo).toBe(false)
  })

  it('a new step clears what could be redone, as every step does', async () => {
    await act(async () => history.recordText('layout.0.heading', 'Zero'))
    await act(async () => {
      history.undo()
    })
    expect(history.canRedo).toBe(true)
    await act(async () => history.recordText('layout.1.heading', 'Other'))
    expect(history.canRedo).toBe(false)
  })
})
