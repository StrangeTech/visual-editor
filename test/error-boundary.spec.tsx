// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { EditorErrorBoundary } from '../src/plugin/components/EditorErrorBoundary'
import { VisualEditorController } from '../src/plugin/components/VisualEditorController'
import { ControllerBoundary } from '../src/plugin/components/VisualEditorController/ControllerBoundary'
import { PveShellContext, type PveShellContextValue } from '../src/plugin/components/VisualEditorScreen/shellContext'
import { throwIfTestCrash } from '../src/plugin/utils/testCrash'

// @payloadcms/ui imports CSS that Node can't load. The crash test never reaches Payload's hooks.
vi.mock('../src/plugin/internal/payload-internals', () => ({}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const Throws = (): never => {
  throw new Error('boom')
}

/** Stands in for the controller: the hook runs first in its render, as in the real one. */
const ControllerProbe = () => {
  throwIfTestCrash()
  return <button type="button">Edit on page</button>
}

const shellValue = (showPayloadForm: () => void): PveShellContextValue => ({
  exitUrl: '/admin',
  showPayloadForm,
  toolbar: { breakpoint: true, exit: true, locale: true },
})

describe('editor error boundary', () => {
  let container: HTMLDivElement
  let root: Root
  let consoleError: MockInstance<typeof console.error>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    consoleError.mockRestore()
    delete globalThis.__ST_VE_CRASH__
    vi.unstubAllEnvs()
  })

  const ourLogs = () =>
    consoleError.mock.calls.filter(([first]) => String(first).startsWith('[@strangetech/visual-editor]'))

  it('renders nothing when a child throws, and logs once', () => {
    act(() =>
      root.render(
        <div data-form="">
          <input name="title" />
          <EditorErrorBoundary>
            <Throws />
          </EditorErrorBoundary>
        </div>,
      ),
    )
    // The form around the editor is still there; the editor left nothing behind
    expect(container.querySelector('input[name="title"]')).not.toBeNull()
    expect(container.querySelector('[data-form]')!.children).toHaveLength(1)
    expect(ourLogs()).toHaveLength(1)

    // A re-render does not retry the crashed child or log again
    act(() =>
      root.render(
        <div data-form="">
          <input name="title" />
          <EditorErrorBoundary>
            <Throws />
          </EditorErrorBoundary>
        </div>,
      ),
    )
    expect(ourLogs()).toHaveLength(1)
  })

  it('renders its fallback when one is given', () => {
    act(() =>
      root.render(
        <EditorErrorBoundary fallback={<a href="/admin/collections/pages/1">Open the standard view</a>}>
          <Throws />
        </EditorErrorBoundary>,
      ),
    )
    expect(container.textContent).toBe('Open the standard view')
  })

  it('renders the controller normally without the crash flag', () => {
    act(() =>
      root.render(
        <ControllerBoundary>
          <ControllerProbe />
        </ControllerBoundary>,
      ),
    )
    expect(container.textContent).toBe('Edit on page')
  })

  it('with __ST_VE_CRASH__ outside production, the controller throws and renders null', () => {
    globalThis.__ST_VE_CRASH__ = true
    act(() =>
      root.render(
        <ControllerBoundary>
          <ControllerProbe />
        </ControllerBoundary>,
      ),
    )
    expect(container.innerHTML).toBe('')
    expect(ourLogs()).toHaveLength(1)
  })

  it('the exported VisualEditorController renders null with __ST_VE_CRASH__, inside a form that stays', () => {
    globalThis.__ST_VE_CRASH__ = true
    act(() =>
      root.render(
        <form>
          <input name="title" />
          <VisualEditorController />
        </form>,
      ),
    )
    expect(container.querySelector('form')!.innerHTML).toBe('<input name="title">')
    // It was the test hook that threw, not a missing Payload context
    expect(ourLogs()).toHaveLength(1)
    expect((ourLogs()[0]![1] as Error).message).toBe('Visual editor test crash (__ST_VE_CRASH__)')
  })

  it('ignores __ST_VE_CRASH__ in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    globalThis.__ST_VE_CRASH__ = true
    expect(() => throwIfTestCrash()).not.toThrow()
  })

  it("shows Payload's form when the controller, and its panel, crash in the full-screen view", () => {
    globalThis.__ST_VE_CRASH__ = true
    const showPayloadForm = vi.fn()
    act(() =>
      root.render(
        <PveShellContext.Provider value={shellValue(showPayloadForm)}>
          <ControllerBoundary>
            <ControllerProbe />
          </ControllerBoundary>
        </PveShellContext.Provider>,
      ),
    )
    expect(container.innerHTML).toBe('')
    expect(showPayloadForm).toHaveBeenCalled()
  })
})
