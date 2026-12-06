// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * A rejected `renderDocument` left the full-screen view or
 * a global's drawer loading for good, and the rejection went unhandled. The view now shows its
 * failed state; the drawer closes with an error toast.
 */

const openModals = new Set<string>()
const toastError = vi.fn()

vi.mock('../src/plugin/internal/payload-internals', () => ({
  ActionsProvider: ({ children }: { children: unknown }) => children,
  BulkUploadProvider: ({ children }: { children: unknown }) => children,
  Drawer: ({ children }: { children: unknown }) => children,
  EntityVisibilityProvider: ({ children }: { children: unknown }) => children,
  LoadingOverlay: () => 'loading',
  toast: { error: (message: string) => toastError(message) },
  useConfig: () => ({ config: { admin: {}, routes: { admin: '/admin' } } }),
  useDocumentDrawer: () => [() => null, null, { isDrawerOpen: false, openDrawer: () => {} }],
  useLocale: () => ({ code: 'en' }),
  useModal: () => ({
    closeModal: (slug: string) => openModals.delete(slug),
    isModalOpen: (slug: string) => openModals.has(slug),
    openModal: (slug: string) => openModals.add(slug),
  }),
  usePreferences: () => ({ setPreference: async () => {} }),
  useServerFunctions: () => ({
    renderDocument: () => Promise.reject(new Error('render-document failed')),
  }),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../src/plugin/components/VisualEditorScreen/styles.css', () => ({}))

const { VisualEditorScreen } = await import('../src/plugin/components/VisualEditorScreen')
const { GlobalDocDrawer } = await import('../src/plugin/components/DocSwitchDrawer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => unhandled.push(reason)
process.on('unhandledRejection', onUnhandled)
afterEach(() => {
  unhandled.length = 0
  toastError.mockClear()
})

describe('when renderDocument rejects', () => {
  it('the full-screen view shows its failed state, with the way back to the stock view', async () => {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => {
      root.render(<VisualEditorScreen collectionSlug="pages" docID="1" />)
    })
    await act(async () => {})
    expect(host.textContent).toContain('pluginVisualEditor:loadFailed')
    expect(host.querySelector('a')?.getAttribute('href')).toBe('/admin/collections/pages/1')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(unhandled, 'no unhandled rejection').toEqual([])
    await act(async () => root.unmount())
  })

  it("a global's drawer closes, its modal too, with an error toast", async () => {
    const onClose = vi.fn()
    const root = createRoot(document.createElement('div'))
    await act(async () => {
      root.render(<GlobalDocDrawer globalSlug="footer" onClose={onClose} />)
    })
    await act(async () => {})
    expect(onClose).toHaveBeenCalled()
    expect([...openModals], 'no modal is left flagged open').toEqual([])
    expect(toastError).toHaveBeenCalledWith('pluginVisualEditor:openFailed')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(unhandled, 'no unhandled rejection').toEqual([])
    await act(async () => root.unmount())
  })
})
