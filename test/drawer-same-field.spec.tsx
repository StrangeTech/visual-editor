// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

/**
 * A second click on the same header or footer field, with its global's drawer open, sends
 * the same path again. The reveal effect keyed only on the path, so it didn't run and the field
 * stayed where the editor had left it. Each request carries a counter, and each one reveals.
 */

const reveal = vi.fn(async (_args: { path: string }) => null)

vi.mock('../src/plugin/utils/drawerFocus', () => ({ revealDrawerField: reveal }))
vi.mock('../src/plugin/internal/payload-internals', () => ({
  Drawer: ({ children }: { children: unknown }) => children,
  LoadingOverlay: () => null,
  toast: { error: () => {} },
  useDocumentDrawer: () => [() => null, null, { isDrawerOpen: false, openDrawer: () => {} }],
  useModal: () => ({
    closeModal: () => {},
    isModalOpen: () => true,
    openModal: () => {},
  }),
  useServerFunctions: () => ({ renderDocument: async () => ({ Document: 'the form' }) }),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../src/plugin/components/VisualEditorScreen/styles.css', () => ({}))

const { GlobalDocDrawer } = await import('../src/plugin/components/DocSwitchDrawer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('the open global drawer, asked for the same field again', () => {
  it('reveals and focuses the field once per request', async () => {
    const root = createRoot(document.createElement('div'))
    const render = async (focusRequest: number) => {
      await act(async () => {
        root.render(
          <GlobalDocDrawer
            focusPath="familyHeading"
            focusRequest={focusRequest}
            globalSlug="footer"
            onClose={() => {}}
          />,
        )
      })
      await act(async () => {})
    }

    await render(1)
    expect(reveal).toHaveBeenCalledTimes(1)
    await render(1)
    expect(reveal, 'a re-render alone reveals nothing').toHaveBeenCalledTimes(1)
    await render(2)
    expect(reveal, 'a second request for the same field').toHaveBeenCalledTimes(2)
    expect(reveal.mock.calls[1]?.[0]).toMatchObject({ path: 'familyHeading' })
    await act(async () => root.unmount())
  })
})
