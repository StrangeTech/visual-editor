// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

/**
 * When a global's drawer fails to render, it closed without closing its
 * modal, so Payload still counted a modal open and Cmd+Z and the popover's Escape stopped working.
 */

const openModals = new Set<string>()

vi.mock('../src/plugin/internal/payload-internals', () => ({
  Drawer: ({ children }: { children: unknown }) => children,
  LoadingOverlay: () => null,
  // A drawer that can't open now says so
  toast: { error: () => {} },
  useDocumentDrawer: () => [() => null, null, { isDrawerOpen: false, openDrawer: () => {} }],
  useModal: () => ({
    closeModal: (slug: string) => openModals.delete(slug),
    isModalOpen: (slug: string) => openModals.has(slug),
    openModal: (slug: string) => openModals.add(slug),
  }),
  useServerFunctions: () => ({ renderDocument: async () => undefined }),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../src/plugin/components/VisualEditorScreen/styles.css', () => ({}))

const { GlobalDocDrawer } = await import('../src/plugin/components/DocSwitchDrawer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('a global drawer that fails to render', () => {
  it('closes its modal as well as itself', async () => {
    const onClose = vi.fn()
    const root = createRoot(document.createElement('div'))
    await act(async () => {
      root.render(<GlobalDocDrawer globalSlug="header" onClose={onClose} />)
    })
    await act(async () => {})

    expect(onClose).toHaveBeenCalled()
    expect([...openModals], 'no modal is left flagged open').toEqual([])
    await act(async () => root.unmount())
  })
})
