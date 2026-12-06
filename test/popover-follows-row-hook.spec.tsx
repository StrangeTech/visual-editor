// @vitest-environment jsdom
import { act, type RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

/**
 * Wired into the hook: the open popover follows its section by row id as the form changes,
 * and closes once the row leaves the form.
 */

let fields: Record<string, unknown> = {}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useFormFields: (selector: (context: [Record<string, unknown>]) => unknown) => selector([fields]),
}))

const { useFieldPopover } = await import('../src/plugin/components/VisualEditorController/useFieldPopover')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Api = ReturnType<typeof useFieldPopover>

const layout = (...ids: string[]) => {
  fields = { layout: { rows: ids.map((id) => ({ blockType: 'text', id })) } }
}

const schemaFields = [
  { blocks: [{ fields: [{ name: 'heading', type: 'text' }], slug: 'text' }], name: 'layout', type: 'blocks' },
]

const onRowGone = vi.fn()
const Harness = ({ api }: { api: RefObject<Api | null> }) => {
  api.current = useFieldPopover({
    blocksMap: {},
    fieldPermissions: undefined,
    getFields: () => fields as never,
    getRegion: () => undefined,
    iframeRef: { current: null },
    onRowGone,
    schemaFields: schemaFields as never,
  })
  return null
}

describe('an open popover while sections shift', () => {
  it('keeps editing its own section, and closes when that section goes', async () => {
    layout('a', 'b', 'c', 'd')
    const api: RefObject<Api | null> = { current: null }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Harness api={api} />))

    await act(async () => {
      api.current!.openPopover({ path: 'layout.3.heading', regionId: 'r', scope: 'collection:pages;id:1' })
    })
    expect(api.current!.popover?.target.path).toBe('layout.3.heading')

    // "+" above it: a new section takes index 2
    layout('a', 'b', 'new', 'c', 'd')
    await act(async () => root.render(<Harness api={api} />))
    expect(api.current!.popover?.target.path, 'still section d').toBe('layout.4.heading')
    expect(api.current!.popover?.target.parentPath).toBe('layout.4')

    // Undo of the add that made section d: it leaves the form
    layout('a', 'b', 'new', 'c')
    await act(async () => root.render(<Harness api={api} />))
    expect(onRowGone).toHaveBeenCalledTimes(1)
    await act(async () => root.unmount())
  })
})
