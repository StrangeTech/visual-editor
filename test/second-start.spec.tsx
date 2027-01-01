// @vitest-environment jsdom
/**
 * One editor per page: a site may hold both <VisualEditing> and the script `init` adds, and each
 * starts the page side. The bundled script is its own copy of the code, so these tests load a
 * second copy of the module, as a real page does.
 */
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { PROTOCOL_VERSION } from '../src/core'
import { VisualEditing } from '../src/react/VisualEditing'

type Start = typeof import('../src/core').initVisualEditing

const PAGE = `<div data-pve-scope="collection:pages;id:abc"><h1 data-pve-field="title">Hi</h1></div><div id="root"></div>`

describe('a second start on the same page', () => {
  /** The admin's window, around this page's frame. */
  const post = vi.fn()
  let first: Start
  let second: Start
  const stops: (() => void)[] = []

  const start = (init: Start, options: Parameters<Start>[0] = { draft: true }): (() => void) => {
    const stop = init(options)
    stops.push(stop)
    return stop
  }
  const hello = (): void => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          payload: {
            docs: [{ collection: 'pages', id: 'abc' }],
            editMode: true,
            labels: {},
            permissions: { canPublish: true, canSave: true, fields: {} },
          },
          sessionId: 's1',
          type: 'payload-visual-editor:hello',
          version: PROTOCOL_VERSION,
        },
        origin: window.location.origin,
        source: window.parent,
      }),
    )
  }
  const sent = (type: string): number =>
    post.mock.calls.filter(
      ([message]) => (message as { type: string }).type === `payload-visual-editor:${type}`,
    ).length
  const layers = (): number => document.querySelectorAll('[data-pve-overlay]').length
  const click = (): void => {
    document
      .querySelector('h1')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
  }
  /** Greets the page and clicks its heading: how many editors answer each. */
  const answers = async (): Promise<Record<string, number>> => {
    post.mockClear()
    hello()
    await vi.waitFor(() => expect(sent('hello-ack')).toBeGreaterThan(0))
    await new Promise((resolve) => setTimeout(resolve, 50))
    click()
    return { acks: sent('hello-ack'), layers: layers(), selects: sent('select') }
  }
  const ONE = { acks: 1, layers: 1, selects: 1 }

  const frame = { parent: { postMessage: post }, self: {} }
  const own = Object.keys(frame).map((key) => [key, Object.getOwnPropertyDescriptor(window, key)] as const)
  beforeAll(() => {
    for (const [key, value] of Object.entries(frame)) {
      Object.defineProperty(window, key, { configurable: true, value })
    }
  })
  afterAll(() => {
    for (const [key, was] of own) if (was) Object.defineProperty(window, key, was)
  })

  beforeEach(async () => {
    document.body.innerHTML = PAGE
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    post.mockClear()
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
    vi.resetModules()
    first = (await import('../src/core')).initVisualEditing
    vi.resetModules()
    second = (await import('../src/core')).initVisualEditing
    expect(second).not.toBe(first)
  })

  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    vi.restoreAllMocks()
  })

  it('does nothing: one editor answers the admin, draws and takes the click', async () => {
    start(first)
    start(second)
    expect(await answers()).toEqual(ONE)
  })

  it('sends one ready', async () => {
    start(first)
    start(second)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sent('ready')).toBe(1)
  })

  it('stopping the one that did nothing leaves the editor running', async () => {
    start(first)
    start(second)()
    expect(await answers()).toEqual(ONE)
  })

  it('takes over when the one running stops', async () => {
    const stop = start(first)
    start(second)
    expect(await answers()).toEqual(ONE)
    stop()
    expect(await answers()).toEqual(ONE)
  })

  it('a start after the page has none running works, and stopping twice is harmless', async () => {
    const stop = start(first)
    expect(await answers()).toEqual(ONE)
    stop()
    expect(layers()).toBe(0)
    start(first)
    stop()
    expect(await answers()).toEqual(ONE)
  })

  it("an address that can't be used doesn't keep another start out", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    start(first, { draft: true, serverURL: 'not a url' })
    start(second)
    expect(await answers()).toEqual(ONE)
  })

  it('a start that names another address leaves the one that can connect its place, in either order', async () => {
    const elsewhere = { draft: true, serverURL: 'https://www.example.com' }
    const wrong = start(first, elsewhere)
    const right = start(second)
    expect(await answers()).toEqual(ONE)
    wrong()
    right()
    start(second)
    start(first, elsewhere)
    expect(await answers()).toEqual(ONE)
  })

  it("the page's own address written out is the same as leaving it out: one editor", async () => {
    start(first, { draft: true, serverURL: `${window.location.origin}/admin` })
    start(second)
    expect(await answers()).toEqual(ONE)
  })

  it('a redraw of the page is read once, by the editor that is running', async () => {
    start(first)
    start(second)
    await answers()
    post.mockClear()
    const heading = document.createElement('h2')
    heading.setAttribute('data-pve-field', 'subtitle')
    document.querySelector('[data-pve-scope]')!.append(heading)
    await vi.waitFor(() => expect(sent('regions')).toBeGreaterThan(0))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sent('regions')).toBe(1)
  })

  it('<VisualEditing> beside the script: one editor through a redraw, and the script alone after it', async () => {
    const root = createRoot(document.getElementById('root')!)
    const render = (debug: boolean): Promise<void> =>
      act(async () =>
        root.render(
          createElement(StrictMode, null, createElement(VisualEditing, { debug, draft: true })),
        ),
      )
    vi.spyOn(console, 'debug').mockImplementation(() => {})
    await render(false)
    start(second)
    expect(await answers()).toEqual(ONE)
    await render(true)
    expect(await answers()).toEqual(ONE)
    await act(async () => root.unmount())
    expect(await answers()).toEqual(ONE)
  })
})
