// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import { usePveShell, type PveShellContextValue } from '../src/plugin/components/VisualEditorScreen/shellContext'

/**
 * After a take-over the full-screen view fetches the document again and tells the new
 * form that this editor holds its lock. That must hold only for the document taken over, not for
 * another document the same view goes on to show.
 */

const renderDocument = vi.fn()

vi.mock('../src/plugin/internal/payload-internals', () => ({
  ActionsProvider: ({ children }: { children: unknown }) => children,
  BulkUploadProvider: ({ children }: { children: unknown }) => children,
  EntityVisibilityProvider: ({ children }: { children: unknown }) => children,
  LoadingOverlay: () => 'loading',
  useConfig: () => ({ config: { admin: {}, routes: { admin: '/admin' } } }),
  useLocale: () => ({ code: 'en' }),
  usePreferences: () => ({ setPreference: async () => {} }),
  useServerFunctions: () => ({ renderDocument }),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../src/plugin/components/VisualEditorScreen/styles.css', () => ({}))

const { VisualEditorScreen } = await import('../src/plugin/components/VisualEditorScreen')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let shell: null | PveShellContextValue = null
const Probe = () => {
  shell = usePveShell()
  return null
}

describe('the full-screen view after a take-over', () => {
  it('fetches the page again, and only that page counts as taken over', async () => {
    renderDocument.mockImplementation(async () => ({ Document: <Probe /> }))
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<VisualEditorScreen collectionSlug="pages" docID="1" />))
    expect(renderDocument).toHaveBeenCalledTimes(1)
    expect(shell?.tookOver, 'opened, not taken over').toBe(false)

    await act(async () => shell!.reloadAfterTakeOver!())
    expect(renderDocument, 'the taken-over page is fetched again').toHaveBeenCalledTimes(2)
    expect(shell?.tookOver).toBe(true)

    await act(async () => root.render(<VisualEditorScreen collectionSlug="pages" docID="2" />))
    expect(renderDocument).toHaveBeenCalledTimes(3)
    expect(shell?.tookOver, 'another page in the same view was never taken over').toBe(false)
    await act(async () => root.unmount())
  })
})

// Payload's form, shown after a crash, goes again when the view loads another
// document, whose controller and panel are new
describe('the full-screen view after a crash', () => {
  it("shows Payload's form for the crashed document only", async () => {
    renderDocument.mockImplementation(async () => ({ Document: <Probe /> }))
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(async () => root.render(<VisualEditorScreen collectionSlug="pages" docID="1" />))
    await act(async () => shell!.showPayloadForm())
    expect(container.querySelector('.pve-shell--form-shown'), 'shown after the crash').not.toBeNull()

    await act(async () => root.render(<VisualEditorScreen collectionSlug="pages" docID="2" />))
    expect(container.querySelector('.pve-shell'), 'the view is still there').not.toBeNull()
    expect(container.querySelector('.pve-shell--form-shown'), 'gone for the next document').toBeNull()
    await act(async () => root.unmount())
  })
})
