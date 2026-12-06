// @vitest-environment jsdom
/**
 * Automatic markup in the page SDK. A page with no hand markup (the website template's
 * shape) is marked from the admin's auto-values while editing: the marks reach the admin as
 * regions with `auto: true`, a click on one opens its field, and leaving edit mode takes them off.
 */
import type { MockInstance } from 'vitest'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { createPveMessage, PveRegion } from '../src/core'

import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'

const ADMIN_ORIGIN = 'http://admin.example.com'
const SCOPE = 'collection:pages;id:abc'

const sendFromAdmin = (type: string, payload: unknown): void => {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: {
        payload,
        sessionId: 'session-1',
        type: `payload-visual-editor:${type}`,
        version: PROTOCOL_VERSION,
      },
      origin: ADMIN_ORIGIN,
      source: window.parent,
    }),
  )
}

const hello = {
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: {},
  permissions: { canPublish: true, canSave: true, fields: {} },
}

const autoValues = {
  images: [],
  rows: [],
  scope: SCOPE,
  texts: [
    { kind: 'line', path: 'hero.title', text: 'Payload Website Template' },
    { kind: 'link', path: 'hero.links.0.link', text: 'All posts' },
  ],
}

const outgoing = (post: MockInstance<typeof window.postMessage>) =>
  post.mock.calls.map(([message]) => message as ReturnType<typeof createPveMessage>)

const lastRegions = (post: MockInstance<typeof window.postMessage>): PveRegion[] =>
  (
    outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:regions')
      .at(-1)?.payload as { regions: PveRegion[] } | undefined
  )?.regions ?? []

/** Long enough for a frame and the region scanner's debounce. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 250))

describe('automatic markup in the page SDK', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>

  beforeEach(() => {
    document.body.innerHTML = `
      <header><a href="/posts">All posts</a></header>
      <article>
        <h1 id="title">Payload Website Template</h1>
        <ul><li><a id="link" href="/posts">All posts</a></li></ul>
      </article>`
    // jsdom lays nothing out; the page's elements count as drawn
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
  })

  afterEach(() => {
    teardown?.()
    teardown = undefined
    vi.restoreAllMocks()
  })

  it('marks the page from the values and reports the marks as automatic regions', async () => {
    sendFromAdmin('auto-values', autoValues)
    await settle()
    expect(
      lastRegions(post).map(({ auto, kind, path, scope }) => ({ auto, kind, path, scope })),
    ).toEqual([
      { auto: true, kind: 'field', path: 'hero.title', scope: SCOPE },
      { auto: true, kind: 'field', path: 'hero.links.0.link', scope: SCOPE },
    ])
    expect(document.querySelector('header a')!.hasAttribute('data-pve-field')).toBe(false)
  })

  it('one click on an automatic mark opens its field', async () => {
    sendFromAdmin('auto-values', autoValues)
    await settle()
    post.mockClear()
    document
      .getElementById('title')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    const select = outgoing(post).find((m) => m.type === 'payload-visual-editor:select')
    expect(select?.payload).toMatchObject({ path: 'hero.title', scope: SCOPE })
  })

  it('ignores auto-values of the wrong shape', async () => {
    sendFromAdmin('auto-values', {
      ...autoValues,
      texts: [{ kind: 'line', path: 'a b', text: 'x' }],
    })
    sendFromAdmin('auto-values', null)
    await settle()
    expect(document.querySelectorAll('[data-pve-auto]')).toHaveLength(0)
  })

  it('takes the marks off when editing ends, and puts them back when it starts again', async () => {
    sendFromAdmin('auto-values', autoValues)
    await settle()
    expect(document.querySelectorAll('[data-pve-auto]')).toHaveLength(2)
    sendFromAdmin('edit-mode', { enabled: false })
    expect(
      document.querySelectorAll('[data-pve-auto], [data-pve-field], [data-pve-scope]'),
    ).toHaveLength(0)
    sendFromAdmin('edit-mode', { enabled: true })
    await settle()
    expect(document.querySelectorAll('[data-pve-auto]')).toHaveLength(2)
  })

  it("a click on a box over a marked image, inside the image's area, opens the image (Canvas's imageTarget)", async () => {
    // The website template's hero: the image is drawn behind the box that holds it
    document
      .querySelector('article')!
      .insertAdjacentHTML(
        'beforeend',
        `<div id="over" class="min-h-[80vh]"><picture><img id="hero-img" src="/api/media/file/hero.webp"></picture></div><p id="away">Elsewhere</p>`,
      )
    const img = document.getElementById('hero-img')!
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
      bottom: 400,
      height: 300,
      left: 0,
      right: 800,
      top: 100,
      width: 800,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect)
    sendFromAdmin('auto-values', {
      ...autoValues,
      images: [{ path: 'hero.media', urls: ['/api/media/file/hero.webp'] }],
    })
    await settle()
    expect(img.getAttribute('data-pve-field')).toBe('hero.media')
    post.mockClear()
    const click = (target: Element, x: number, y: number) =>
      target.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          detail: 1,
        }),
      )
    click(document.getElementById('over')!, 50, 600)
    expect(
      outgoing(post).filter((m) => m.type === 'payload-visual-editor:select'),
      'outside the image',
    ).toEqual([])
    click(document.getElementById('over')!, 50, 150)
    const select = outgoing(post).find((m) => m.type === 'payload-visual-editor:select')
    expect(select?.payload).toMatchObject({ path: 'hero.media', scope: SCOPE })
  })
})
