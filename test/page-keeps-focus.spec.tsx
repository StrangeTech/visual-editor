// @vitest-environment jsdom
import { act, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PveMessage } from '../src/core'
import type { PanelLevelState } from '../src/plugin/components/EditorPanel/usePanelLevel'

import { focusFirstTextWhenReady } from '../src/plugin/components/EditorPanel/focusText'
import { VisualEditorController } from '../src/plugin/components/VisualEditorController'
import { PveShellContext } from '../src/plugin/components/VisualEditorScreen/shellContext'

// Cmd/Ctrl+C and V act on the section selected on the page while focus is on the page. The panel
// took focus back from a click there, so the next paste went to one of its inputs and was lost.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// jsdom has no layout to watch
vi.stubGlobal(
  'ResizeObserver',
  class {
    disconnect = () => {}
    observe = () => {}
  },
)

const seen = vi.hoisted(() => ({
  iframe: { current: null as HTMLIFrameElement | null },
  onMessage: null as ((message: unknown) => void) | null,
  panel: null as unknown,
}))

const twoSections = () => ({
  layout: {
    rows: [
      { blockType: 'quotes', id: 'a' },
      { blockType: 'quotes', id: 'b' },
    ],
  },
  'layout.0.items': { rows: [{ id: 'q' }] },
  'layout.0.items.0.text': { value: 'A quote' },
  'layout.0.title': { value: 'One' },
  'layout.1.title': { value: 'Two' },
})
let fields = twoSections()

vi.mock('../src/plugin/internal/payload-internals', () => {
  const form = {
    addFieldRow: ({ blockType, rowIndex }: { blockType: string; rowIndex: number }) => {
      const rows = [...fields.layout.rows]
      rows.splice(rowIndex, 0, { blockType, id: 'pasted' })
      fields = { ...fields, layout: { rows } }
    },
    disabled: false,
    getFields: () => fields,
  }
  const auth = { user: { id: 1 } }
  const info = {
    collectionSlug: 'pages',
    docConfig: {
      fields: [
        {
          blocks: [
            {
              fields: [
                { name: 'title', type: 'text' },
                { fields: [{ name: 'text', type: 'text' }], name: 'items', type: 'array' },
              ],
              slug: 'quotes',
            },
          ],
          name: 'layout',
          type: 'blocks',
        },
      ],
    },
    docPermissions: { fields: true },
    documentLockState: { current: null },
    hasSavePermission: true,
    id: 1,
  }
  const config = { admin: {}, collections: [], globals: [], routes: { admin: '/admin', api: '/api' } }
  const live = { iframeRef: seen.iframe, isLivePreviewing: true, loadedURL: null }
  const none = () => null
  return {
    BlockSelector: none,
    BlocksDrawer: none,
    ConfirmationModal: none,
    Drawer: none,
    Popup: none,
    toast: { error: () => {}, success: () => {} },
    useAllFormFields: () => [fields, () => {}],
    useAuth: () => auth,
    useConfig: () => ({ config }),
    useDocumentDrawerContext: () => ({}),
    useDocumentEvents: () => ({}),
    useDocumentInfo: () => info,
    useDocumentTitle: () => ({ title: 'Home' }),
    useForm: () => form,
    useFormFields: (select: (context: unknown[]) => unknown) => select([fields, () => {}]),
    useFormSubmitted: () => false,
    useLivePreviewContext: () => live,
    useLocale: () => undefined,
    useModal: () => ({ closeModal: () => {}, isModalOpen: () => false, openModal: () => {} }),
    useServerFunctions: () => ({}),
    useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
  }
})
vi.mock('../src/plugin/components/VisualEditorController/useAdminBridgeSession', () => ({
  useAdminBridgeSession: ({ onMessage }: { onMessage: (message: unknown) => void }) => {
    seen.onMessage = onMessage
    return {
      connected: true,
      previewIsPublished: false,
      regreet: () => {},
      send: (...message: [string, unknown]) => void sent.push(message),
    }
  },
}))
vi.mock('../src/plugin/components/EditorPanel', () => ({
  EditorPanel: ({ panel }: { panel: unknown }) => {
    seen.panel = panel
    return null
  },
}))

const panel = () => seen.panel as PanelLevelState
const sent: [string, unknown][] = []

describe('a section picked on the page', () => {
  let root: Root

  /** One message, drawn before the next, as WebKit delivers them. */
  const fromPage = (type: string, payload: unknown) =>
    act(async () =>
      seen.onMessage!({ payload, type: `payload-visual-editor:${type}` } as unknown as PveMessage),
    )
  const select = (path: string, keyboard?: true) =>
    fromPage('select', {
      ...(keyboard ? { keyboard } : {}),
      path,
      rect: { height: 1, width: 1, x: 0, y: 0 },
      regionId: path,
      scope: 'collection:pages;id:1',
    })
  const outline = (selected: null | string, drawn = fields.layout.rows) =>
    fromPage('outline', {
      sections: drawn.map((row, index) => ({
        blockType: row.blockType,
        path: `layout.${index}`,
        regionId: row.id,
        rowId: row.id,
      })),
      selected,
      viewport: { height: 900, width: 900 },
    })

  beforeEach(async () => {
    fields = twoSections()
    localStorage.clear()
    document.body.innerHTML = '<iframe tabindex="0"></iframe><button></button>'
    seen.iframe.current = document.querySelector('iframe')
    root = createRoot(document.createElement('div'))
    await act(async () =>
      root.render(
        <PveShellContext.Provider
          value={{
            exitUrl: '/admin',
            showPayloadForm: () => {},
            toolbar: { breakpoint: true, exit: false, locale: false },
          }}
        >
          <VisualEditorController />
        </PveShellContext.Provider>,
      ),
    )
  })
  afterEach(() => act(async () => root.unmount()))

  it('opens in the panel on a click, and asks for no focus', async () => {
    await select('layout.0')
    expect(panel().level).toMatchObject({ kind: 'section', path: 'layout.0' })
    expect(panel().focus).toBeNull()
  })

  it('drops the focus the panel was still waiting to give another section', async () => {
    await act(async () => panel().openSection('layout.1'))
    expect(panel().focus?.target).toEqual({ field: true })
    await select('layout.0')
    expect(panel().level).toMatchObject({ path: 'layout.0' })
    expect(panel().focus).toBeNull()
  })

  it('stays open while the page’s last report still names the section selected before', async () => {
    await outline('layout.1')
    expect(panel().level).toMatchObject({ path: 'layout.1' })
    await fromPage('deselect', null)
    await select('layout.0')
    expect(panel().level).toMatchObject({ path: 'layout.0' })
    await outline('layout.0')
    expect(panel().level).toMatchObject({ path: 'layout.0' })
    expect(panel().focus).toBeNull()
  })

  it('takes focus to its first field on Enter, opened by it or already open', async () => {
    await select('layout.0', true)
    expect(panel().level).toMatchObject({ path: 'layout.0' })
    expect(panel().focus?.target).toEqual({ field: true })
    await select('layout.1')
    expect(panel().focus).toBeNull()
    await select('layout.1', true)
    expect(panel().level).toMatchObject({ path: 'layout.1' })
    expect(panel().focus?.target).toEqual({ field: true })
  })

  it('takes focus to the section’s own first field on Enter, with one of its rows open', async () => {
    await act(async () => panel().openRow('layout.0.items.0'))
    expect(panel().level).toMatchObject({ kind: 'row', path: 'layout.0.items.0' })
    await select('layout.0', true)
    expect(panel().level).toMatchObject({ kind: 'section', path: 'layout.0' })
    expect(panel().focus?.target).toEqual({ field: true })
  })

  it('drops the focus still on its way to the section clicked, and leaves its open row', async () => {
    await act(async () => panel().openRow('layout.0.items.0'))
    expect(panel().focus?.target).toEqual({ field: true })
    await select('layout.0')
    expect(panel().level).toMatchObject({ path: 'layout.0.items.0' })
    expect(panel().focus).toBeNull()
  })

  it('keeps focus on the page when the arrow keys reach it there', async () => {
    seen.iframe.current!.focus()
    await outline('layout.0')
    await outline('layout.1')
    expect(panel().level).toMatchObject({ path: 'layout.1' })
    expect(panel().focus).toBeNull()
  })

  it('takes focus when the selection changes with focus in the admin', async () => {
    document.querySelector('button')!.focus()
    await outline('layout.1')
    expect(panel().level).toMatchObject({ path: 'layout.1' })
    expect(panel().focus?.target).toEqual({ field: true })
  })

  it('stays open when a section pasted before the click is drawn after it', async () => {
    const before = fields.layout.rows
    await outline('layout.1')
    await fromPage('clipboard', { action: 'copy', path: 'layout.1', rowId: 'b' })
    await fromPage('clipboard', { action: 'paste', path: 'layout.1', rowId: 'b' })
    expect(panel().level, 'the pasted section opens').toMatchObject({ path: 'layout.2' })
    expect(panel().focus?.target).toEqual({ text: true })

    await fromPage('deselect', null)
    await select('layout.0')
    await outline('layout.0', before)
    sent.length = 0
    await outline('layout.0')
    expect(sent.filter(([type]) => type === 'select-section'), 'the page keeps its selection').toEqual([])
    expect(panel().level).toMatchObject({ path: 'layout.0' })
    expect(panel().focus).toBeNull()
  })
})

describe('the first text field of a section pasted from the page', () => {
  let iframe: HTMLIFrameElement
  let root: HTMLElement
  let stop: () => void = () => {}
  const waiting: RefObject<HTMLInputElement | null> = { current: null }

  /** A change Payload makes as the new section's fields arrive. */
  const fieldsChange = async (): Promise<void> => {
    root.setAttribute('data-change', String(Math.random()))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  beforeEach(() => {
    // jsdom draws nothing, so every element would read as hidden
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as never)
    document.body.innerHTML = '<iframe tabindex="0"></iframe><div id="panel"></div>'
    iframe = document.querySelector('iframe')!
    root = document.querySelector('#panel')!
    waiting.current = document.createElement('input')
    waiting.current.type = 'text'
    iframe.focus()
  })
  afterEach(() => {
    stop()
    vi.restoreAllMocks()
  })

  it('takes focus from the page once, when it arrives', async () => {
    stop = focusFirstTextWhenReady(root)
    expect(document.activeElement).toBe(iframe)
    root.append(waiting.current!)
    await fieldsChange()
    expect(document.activeElement).toBe(waiting.current)
  })

  it('leaves focus on the page when the editor goes back to it', async () => {
    root.append(waiting.current!)
    stop = focusFirstTextWhenReady(root)
    expect(document.activeElement).toBe(waiting.current)
    // A click on the page: the admin's document hears no key or pointer, only focus moving
    iframe.focus()
    await fieldsChange()
    expect(document.activeElement).toBe(iframe)
  })
})
