// @vitest-environment jsdom
import type { createPveMessage, LinkWindow } from '../src/core'
import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import type { Mock, MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// One click opens a field, double-click adds nothing, links never act in edit mode,
// Alt lets a click through to the page.

const ADMIN_ORIGIN = 'http://admin.example.com'

const overlayRoot = (): DocumentFragment =>
  document.querySelector('[data-pve-overlay]')?.shadowRoot ?? document.createDocumentFragment()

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
  labels: { hero: 'Hero section' },
  permissions: { canPublish: true, canSave: true, fields: {} },
}

const outgoing = (post: MockInstance<typeof window.postMessage>) =>
  post.mock.calls.map(([message]) => message as ReturnType<typeof createPveMessage>)

const types = (post: MockInstance<typeof window.postMessage>) => outgoing(post).map((m) => m.type)

const click = (target: Element, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...init })
  target.dispatchEvent(event)
  return event
}

const el = (selector: string): Element => document.querySelector(selector)!

describe('one click on the page', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>
  let linkWindow: LinkWindow & { location: { assign: Mock }; open: Mock }

  beforeEach(() => {
    document.body.innerHTML = `
      <header>
        <a id="nav-about" href="/about">About</a>
        <button id="menu" type="button">Menu</button>
      </header>
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">
            <h1 data-pve-field="layout.0.heading">Hi</h1>
            <p data-pve-field="layout.0.intro">Read <a id="inline" href="/journal">the journal</a></p>
            <a data-pve-field="layout.0.primary.link" href="/projects"><span id="cta">See projects</span></a>
            <a data-pve-field="layout.0.secondary.link" href="https://example.org/press"><span id="press">Press</span></a>
            <a data-pve-field="layout.0.contact.link" href="mailto:studio@example.com"><span id="mail">Email</span></a>
          </section>
        </div>
      </main>
    `
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    linkWindow = { location: { assign: vi.fn(), origin: window.location.origin }, open: vi.fn() }
    teardown = initVisualEditing({ linkWindow, serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    post.mockClear()
  })

  afterEach(() => {
    teardown?.()
    teardown = undefined
    post.mockRestore()
  })

  it('one click on a field sends select for it, with the click point', () => {
    const event = click(el('[data-pve-field="layout.0.heading"]'), { clientX: 40, clientY: 25 })
    expect(event.defaultPrevented).toBe(true)
    expect(types(post)).toEqual(['payload-visual-editor:select'])
    expect(outgoing(post)[0]!.payload).toMatchObject({
      path: 'layout.0.heading',
      point: { x: 40, y: 25 },
    })
  })

  it('only Enter on a selected section says it came from the keyboard', () => {
    // The full-screen view, where a click on a section opens it in the panel
    sendFromAdmin('chrome', { actionsOnPage: false, bottomInset: 0, scale: 1 })
    post.mockClear()
    const section = el('[data-pve-field="layout.0"]')
    click(section)
    expect(outgoing(post).at(-1)!.payload).not.toHaveProperty('keyboard')
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }),
    )
    expect(types(post)).toEqual(['payload-visual-editor:select', 'payload-visual-editor:select'])
    expect(outgoing(post).at(-1)!.payload).toMatchObject({ keyboard: true, path: 'layout.0' })
  })

  it('a double-click sends what one click sends, and asks to type the field', () => {
    const heading = el('[data-pve-field="layout.0.heading"]')
    click(heading)
    const single = types(post)
    expect(single).toEqual(['payload-visual-editor:select'])

    // Same field, fresh start: the browser's sequence for a double-click
    sendFromAdmin('deselect', null)
    post.mockClear()
    click(heading, { detail: 1 })
    const second = click(heading, { detail: 2 })
    const dblclick = new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 })
    heading.dispatchEvent(dblclick)
    // One select, as one click; then the dblclick asks to type it (no names sent here, so the
    // page asks and the admin decides)
    expect(types(post)).toEqual([...single, 'payload-visual-editor:inline-start'])
    // Neither the second click nor the dblclick reaches the page
    expect(second.defaultPrevented).toBe(true)
    expect(dblclick.defaultPrevented).toBe(true)
  })

  it('a click on a section’s own space locks it for its chip and opens nothing', () => {
    click(el('[data-pve-row="row1"]'))
    expect(types(post)).toEqual([])
    expect(
      (overlayRoot().querySelector('[data-pve-locked-label]') as HTMLElement).textContent,
    ).toBe('Hero section')
  })

  it('a click on a marked link never navigates; it opens the link field', () => {
    const event = click(el('#cta'))
    expect(event.defaultPrevented).toBe(true)
    expect(types(post)).toEqual(['payload-visual-editor:select'])
    expect(outgoing(post)[0]!.payload).toMatchObject({ path: 'layout.0.primary.link' })
    expect(linkWindow.location.assign).not.toHaveBeenCalled()
  })

  it('a click on an unmarked link inside a field opens that field', () => {
    const event = click(el('#inline'))
    expect(event.defaultPrevented).toBe(true)
    expect(outgoing(post)[0]!.payload).toMatchObject({ path: 'layout.0.intro' })
  })

  it('links and buttons outside marked regions do nothing in edit mode', () => {
    const pageHandler = vi.fn()
    el('#menu').addEventListener('click', pageHandler)
    const onLink = click(el('#nav-about'))
    const onButton = click(el('#menu'))
    expect(onLink.defaultPrevented).toBe(true)
    expect(onButton.defaultPrevented).toBe(true)
    expect(pageHandler).not.toHaveBeenCalled()
    expect(types(post)).toEqual([])
  })

  it('Alt+click on a same-origin link loads it in this frame and sends no select', () => {
    const event = click(el('#cta'), { altKey: true })
    // The browser's own Alt+click would download the target
    expect(event.defaultPrevented).toBe(true)
    expect(linkWindow.location.assign).toHaveBeenCalledWith(`${window.location.origin}/projects`)
    expect(linkWindow.open).not.toHaveBeenCalled()
    expect(types(post)).toEqual([])
    expect(
      (overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement).style.display,
    ).toBe('none')
  })

  it('Alt+click on an external link opens a new tab and leaves the preview where it is', () => {
    const event = click(el('#press'), { altKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(linkWindow.open).toHaveBeenCalledWith(
      'https://example.org/press',
      '_blank',
      'noopener,noreferrer',
    )
    expect(linkWindow.location.assign).not.toHaveBeenCalled()
    expect(types(post)).toEqual([])
  })

  it('Alt+click on a mailto link or a plain field goes to the page untouched', () => {
    const onMail = click(el('#mail'), { altKey: true })
    const onHeading = click(el('[data-pve-field="layout.0.heading"]'), { altKey: true })
    expect(onMail.defaultPrevented).toBe(false)
    expect(onHeading.defaultPrevented).toBe(false)
    expect(linkWindow.location.assign).not.toHaveBeenCalled()
    expect(linkWindow.open).not.toHaveBeenCalled()
    expect(types(post)).toEqual([])
  })

  it('holding Alt hides the hover outline, and letting go brings it back', () => {
    const heading = el('[data-pve-field="layout.0.heading"]')
    const box = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement

    heading.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    expect(box.style.display).toBe('block')

    // Alt pressed while the pointer rests on the field
    document.dispatchEvent(
      new KeyboardEvent('keydown', { altKey: true, bubbles: true, key: 'Alt' }),
    )
    expect(box.style.display).toBe('none')
    document.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Alt' }))
    expect(box.style.display).toBe('block')

    // Alt already held when the pointer arrives (the frame may not have keyboard focus)
    heading.dispatchEvent(new MouseEvent('pointermove', { altKey: true, bubbles: true }))
    expect(box.style.display).toBe('none')
    heading.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    expect(box.style.display).toBe('block')
  })
})
