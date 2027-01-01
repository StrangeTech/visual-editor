// @vitest-environment jsdom
import type { createPveMessage } from '../src/core'
import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import { styledWords } from '../src/core/editor/inlineText'
import { SHOW_DELAY_MS } from '../src/core/editor/pendingFields'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Typing on the page, the page's half. The admin's answers are sent by hand here.

const ADMIN_ORIGIN = 'http://admin.example.com'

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

const hello = (canSave = true) => ({
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: { hero: 'Hero' },
  permissions: { canPublish: true, canSave, fields: {} },
})

const NAMES = {
  fields: {
    'layout.0.auto': { label: 'Caption', type: 'text' },
    'layout.0.heading': { label: 'Headline', max: 60, required: true, type: 'textarea' },
    'layout.0.image': { label: 'Image', type: 'upload' },
    'layout.0.label': { label: 'Label', max: 40, type: 'text' },
    'layout.0.primary.link': { label: 'Button', type: 'link' },
  },
  sections: { 'layout.0': 'Buildings that hold the light' },
}

const HEADING = {
  label: 'Headline, Hero',
  max: 60,
  multiline: true,
  path: 'layout.0.heading',
  required: true,
  value: 'Buildings that\nhold the *light*',
}

const outgoing = (post: MockInstance<typeof window.postMessage>) =>
  post.mock.calls.map(([message]) => message as ReturnType<typeof createPveMessage>)

const sent = (post: MockInstance<typeof window.postMessage>, type: string) =>
  outgoing(post)
    .filter((message) => message.type === `payload-visual-editor:${type}`)
    .map((message) => message.payload)

const el = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!

const overlayRoot = (): ShadowRoot => document.querySelector('[data-pve-overlay]')!.shadowRoot!

const editor = (): HTMLElement | null =>
  overlayRoot().querySelector<HTMLElement>('[data-pve-inline-editor]')

const dblclick = (target: Element, init: MouseEventInit = {}): MouseEvent => {
  const event = new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2, ...init })
  target.dispatchEvent(event)
  return event
}

const key = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  })
  target.dispatchEvent(event)
  return event
}

/** What the editor holds after a change the browser made, then its input event. */
const typeInto = (target: HTMLElement, text: string): void => {
  target.textContent = text
  target.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }),
  )
}

/** Rescans are debounced: let one run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

describe('typing on the page', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>

  beforeEach(async () => {
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">
            <p data-pve-field="layout.0.label">Architects</p>
            <h1 data-pve-field="layout.0.heading"><span style="display:block">Buildings that</span><span style="display:block">hold the <em>light</em></span></h1>
            <p data-pve-field="layout.0.auto" data-pve-auto="">An automatic mark</p>
            <img data-pve-field="layout.0.image" alt="A picture" />
            <a data-pve-field="layout.0.primary.link" href="/projects">See the projects</a>
          </section>
        </div>
      </main>
      <footer data-pve-scope="global:footer"><p data-pve-field="legal">Legal</p></footer>
    `
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello())
    sendFromAdmin('names', NAMES)
    await settle()
    post.mockClear()
  })

  afterEach(() => {
    teardown?.()
    teardown = undefined
    post.mockRestore()
  })

  const start = (selector = '[data-pve-field="layout.0.heading"]', answer: unknown = HEADING) => {
    dblclick(el(selector))
    sendFromAdmin('inline-field', answer)
  }

  it('a double-click on a plain-text field asks the admin to type it', () => {
    const event = dblclick(el('[data-pve-field="layout.0.heading"]'))
    expect(event.defaultPrevented).toBe(true)
    expect(sent(post, 'inline-start')).toEqual([{ path: 'layout.0.heading' }])
  })

  it('asks for a link by its group: the admin answers with the words it stores', () => {
    dblclick(el('[data-pve-field="layout.0.primary.link"]'))
    expect(sent(post, 'inline-start')).toEqual([{ path: 'layout.0.primary.link' }])
    sendFromAdmin('inline-field', {
      label: 'Words on the link, Hero',
      max: 24,
      multiline: false,
      path: 'layout.0.primary.link.label',
      required: false,
      value: 'See the projects',
    })
    expect(editor()?.textContent).toBe('See the projects')
  })

  it('never asks for an image, a field of another document or a row', () => {
    dblclick(el('[data-pve-field="layout.0.image"]'))
    dblclick(el('[data-pve-field="legal"]'))
    dblclick(el('[data-pve-row="row1"]'))
    expect(sent(post, 'inline-start')).toEqual([])
  })

  it('leaves an automatically marked field as a double-click left it before', () => {
    const event = dblclick(el('[data-pve-field="layout.0.auto"]'))
    expect(sent(post, 'inline-start')).toEqual([])
    // As today: the double-click is kept from the page and nothing else happens
    expect(event.defaultPrevented).toBe(true)
    expect(editor()).toBeNull()
  })

  it('asks nothing on a read-only page', async () => {
    sendFromAdmin('hello', hello(false))
    await settle()
    post.mockClear()
    dblclick(el('[data-pve-field="layout.0.heading"]'))
    expect(sent(post, 'inline-start')).toEqual([])
  })

  it('a refusal opens nothing', () => {
    start(undefined, { path: 'layout.0.heading', refused: true })
    expect(editor()).toBeNull()
  })

  it('an answer for a field it did not ask about opens nothing', () => {
    dblclick(el('[data-pve-field="layout.0.heading"]'))
    sendFromAdmin('inline-field', { ...HEADING, path: 'layout.0.label' })
    expect(editor()).toBeNull()
  })

  it('an answer for a path under the one asked about opens nothing, but a link’s label does', () => {
    for (const path of ['layout.0.heading.unexpected', 'layout.0.heading.label.extra']) {
      dblclick(el('[data-pve-field="layout.0.heading"]'))
      sendFromAdmin('inline-field', { ...HEADING, path })
      expect(editor(), path).toBeNull()
    }
    dblclick(el('[data-pve-field="layout.0.primary.link"]'))
    sendFromAdmin('inline-field', {
      label: 'Button, Hero',
      multiline: false,
      path: 'layout.0.primary.link.label',
      required: false,
      value: 'See the projects',
    })
    expect(editor()).not.toBeNull()
  })

  it('reads words in inline-block and inline-flex parts as one line', () => {
    const host = document.createElement('p')
    host.innerHTML =
      '<span style="display:inline-block">Buildings</span> <span style="display:inline-flex">that</span> hold'
    document.body.append(host)
    expect(styledWords(host).text).toBe('Buildings that hold')
    host.innerHTML = '<span style="display:block">Buildings that</span><span style="display:block">hold</span>'
    expect(styledWords(host).text, 'block parts are still lines').toBe('Buildings that\nhold')
    host.remove()
  })

  it('a broken answer is dropped', () => {
    dblclick(el('[data-pve-field="layout.0.heading"]'))
    sendFromAdmin('inline-field', { ...HEADING, value: 7 })
    expect(editor()).toBeNull()
  })

  it('lays a plain-text editor over the field: the source, a named multi-line textbox', () => {
    start()
    const box = editor()!
    expect(box.getAttribute('contenteditable')).toBe('plaintext-only')
    expect(box.getAttribute('role')).toBe('textbox')
    expect(box.getAttribute('aria-multiline')).toBe('true')
    expect(box.getAttribute('aria-label')).toBe('Headline, Hero')
    expect(box.textContent).toBe(HEADING.value)
    // Described by its keys hint and its counter
    const described = (box.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => overlayRoot().getElementById(id)?.textContent)
    expect(described.join(' | ')).toContain('Enter')
    expect(described.join(' | ')).toContain('31 / 60')
    // The page's own words are hidden under it, and the editor has focus
    expect(
      el('[data-pve-field="layout.0.heading"]').style.getPropertyValue('-webkit-text-fill-color'),
    ).toBe('transparent')
    expect(overlayRoot().activeElement).toBe(box)
  })

  it('a one-line field is a single-line textbox', () => {
    start('[data-pve-field="layout.0.label"]', {
      label: 'Label, Hero',
      max: 40,
      multiline: false,
      path: 'layout.0.label',
      required: false,
      value: 'Architects',
    })
    expect(editor()!.getAttribute('aria-multiline')).toBe('false')
  })

  it('sends each change as the whole value, and counts it against the limit', () => {
    start()
    typeInto(editor()!, 'Buildings that\nhold the *morning light*')
    expect(sent(post, 'inline-input')).toEqual([
      { path: 'layout.0.heading', value: 'Buildings that\nhold the *morning light*' },
    ])
    const counter = overlayRoot().querySelector('[data-pve-inline-counter]')!
    expect(counter.textContent).toBe('39 / 60')
    typeInto(editor()!, 'x'.repeat(62))
    expect(counter.textContent).toBe('62 / 60, 2 too many')
  })

  it('drops the line the browser keeps after a final line break, which the field never stores', () => {
    start()
    typeInto(editor()!, 'Buildings that\n\n')
    expect(sent(post, 'inline-input').at(-1)).toEqual({
      path: 'layout.0.heading',
      value: 'Buildings that\n',
    })
  })

  it('turns any line break in a one-line field into a space', () => {
    start('[data-pve-field="layout.0.label"]', {
      label: 'Label, Hero',
      max: 40,
      multiline: false,
      path: 'layout.0.label',
      required: false,
      value: 'Architects',
    })
    typeInto(editor()!, 'Architects\nBristol')
    expect(sent(post, 'inline-input').at(-1)).toEqual({
      path: 'layout.0.label',
      value: 'Architects Bristol',
    })
  })

  it('Escape ends typing and keeps the text: one end with the value before and after', () => {
    start()
    typeInto(editor()!, 'New headline')
    const event = key(editor()!, { key: 'Escape' })
    expect(event.defaultPrevented).toBe(true)
    expect(sent(post, 'inline-end')).toEqual([
      { after: 'New headline', before: HEADING.value, path: 'layout.0.heading' },
    ])
    expect(editor()).toBeNull()
    expect(
      el('[data-pve-field="layout.0.heading"]').style.getPropertyValue('-webkit-text-fill-color'),
    ).toBe('')
    // Escape went no further: the field is still selected on the page
    expect(sent(post, 'deselect')).toEqual([])
  })

  it('Enter ends a one-line field and not a multi-line one; Cmd+Enter ends either', () => {
    start()
    expect(key(editor()!, { key: 'Enter' }).defaultPrevented).toBe(false)
    expect(editor()).not.toBeNull()
    key(editor()!, { key: 'Enter', metaKey: true })
    expect(editor()).toBeNull()

    start('[data-pve-field="layout.0.label"]', {
      label: 'Label, Hero',
      max: 40,
      multiline: false,
      path: 'layout.0.label',
      required: false,
      value: 'Architects',
    })
    expect(key(editor()!, { key: 'Enter' }).defaultPrevented).toBe(true)
    expect(editor()).toBeNull()
  })

  it('Enter during an IME composition never ends typing', () => {
    start('[data-pve-field="layout.0.label"]', {
      label: 'Label, Hero',
      max: 40,
      multiline: false,
      path: 'layout.0.label',
      required: false,
      value: 'Architects',
    })
    key(editor()!, { isComposing: true, key: 'Enter' })
    key(editor()!, { key: 'Enter', keyCode: 229 })
    expect(editor()).not.toBeNull()
  })

  it('keys typed in the editor never reach the page: no arrow steps, no history shortcut', () => {
    start()
    key(editor()!, { key: 'ArrowDown' })
    key(editor()!, { key: 'z', metaKey: true })
    expect(sent(post, 'history')).toEqual([])
    expect(sent(post, 'select')).toEqual([])
  })

  it('focus leaving the editor ends typing, keeping the text', () => {
    start()
    typeInto(editor()!, 'Kept')
    editor()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }))
    expect(sent(post, 'inline-end')).toEqual([
      { after: 'Kept', before: HEADING.value, path: 'layout.0.heading' },
    ])
    expect(editor()).toBeNull()
  })

  it('an admin deselect ends typing (a Discard, a Publish, a change made elsewhere)', () => {
    start()
    sendFromAdmin('deselect', null)
    expect(editor()).toBeNull()
    expect(sent(post, 'inline-end')).toHaveLength(1)
  })

  // Only a hello carries the tag's words, so typing never goes on with them in the old language
  it('a hello in another language ends typing, keeping the text, and the next one uses its words', () => {
    start()
    typeInto(editor()!, 'Kept')
    sendFromAdmin('hello', {
      ...hello(),
      strings: { inlineDone: 'gotowe', inlineTyping: 'pisanie' },
    })
    expect(editor()).toBeNull()
    expect(sent(post, 'inline-end')).toEqual([
      { after: 'Kept', before: HEADING.value, path: 'layout.0.heading' },
    ])
    start()
    expect(editor()).not.toBeNull()
    expect(overlayRoot().textContent).toContain('pisanie')
    expect(overlayRoot().textContent).toContain('gotowe')
    expect(overlayRoot().textContent).not.toContain('typing')
  })

  it('asking for another field ends the one being typed first, so the admin closes it before the next starts', () => {
    start()
    post.mockClear()
    // A double-click elsewhere that did not take focus from the editor first
    dblclick(el('[data-pve-field="layout.0.label"]'))
    expect(
      outgoing(post)
        .map((message) => message.type)
        .filter((type) => type.includes('inline-')),
    ).toEqual(['payload-visual-editor:inline-end', 'payload-visual-editor:inline-start'])
    expect(sent(post, 'inline-end')[0]).toMatchObject({ path: 'layout.0.heading' })
    expect(editor()).toBeNull()
  })

  it('an answer that comes after a deselect opens nothing: the request went with it', () => {
    dblclick(el('[data-pve-field="layout.0.heading"]'))
    sendFromAdmin('deselect', null)
    sendFromAdmin('inline-field', HEADING)
    expect(editor()).toBeNull()
    expect(sent(post, 'inline-end')).toEqual([])
  })

  it('takes the page’s new type size while typing, and keeps the words hidden under it', async () => {
    const heading = el('[data-pve-field="layout.0.heading"]')
    heading.style.fontSize = '32px'
    heading.style.textDecorationColor = 'red'
    start()
    expect(editor()!.style.fontSize).toBe('32px')
    // A responsive size: the window narrows and the page's words get smaller
    heading.style.fontSize = '24px'
    window.dispatchEvent(new Event('resize'))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    expect(editor()!.style.fontSize).toBe('24px')
    // The hidden words' transparent underline is not copied onto the editor
    expect(editor()!.style.textDecorationColor).toBe('rgb(255, 0, 0)')
  })

  it('shows a validation error from the admin, and clears it', () => {
    start()
    sendFromAdmin('inline-error', { message: 'This field is required.', path: 'layout.0.heading' })
    const error = overlayRoot().querySelector('[data-pve-inline-error]')!
    expect(error.textContent).toBe('This field is required.')
    expect(editor()!.getAttribute('aria-invalid')).toBe('true')
    sendFromAdmin('inline-error', { message: null, path: 'layout.0.heading' })
    expect(editor()!.getAttribute('aria-invalid')).toBe('false')
  })

  it('never shows the Updating cue on the field being typed', async () => {
    start()
    sendFromAdmin('pending', {
      fields: [
        { path: 'layout.0.heading', text: 'New headline' },
        { path: 'layout.0.label', text: 'Other words' },
      ],
    })
    await new Promise((resolve) => setTimeout(resolve, SHOW_DELAY_MS + 50))
    expect(overlayRoot().querySelector('[data-pve-updating="layout.0.heading"]')).toBeNull()
    // Any other field still shows its cue as before
    expect(overlayRoot().querySelector('[data-pve-updating="layout.0.label"]')).not.toBeNull()
  })

  it('Enter on a field selected from the keyboard asks to type it', () => {
    const heading = el('[data-pve-field="layout.0.heading"]')
    // Arrow down steps through the editable regions: the row, its label, then the heading
    for (let i = 0; i < 3; i++) key(document.body, { key: 'ArrowDown' })
    post.mockClear()
    key(document.body, { key: 'Enter' })
    expect(sent(post, 'inline-start')).toEqual([{ path: 'layout.0.heading' }])
    expect(sent(post, 'select')).toEqual([])
    expect(heading.isConnected).toBe(true)
  })

  it('Enter on a keyboard-selected image still opens it as before', () => {
    for (let i = 0; i < 5; i++) key(document.body, { key: 'ArrowDown' })
    post.mockClear()
    key(document.body, { key: 'Enter' })
    expect(sent(post, 'inline-start')).toEqual([])
    expect(sent(post, 'select')).toEqual([expect.objectContaining({ path: 'layout.0.image' })])
  })

  // The admin's names follow its regions by 150 ms or more. Until they are in, the page doesn't know
  // which fields are plain text, so it asks and the admin answers or refuses: a double-click or
  // Enter in the first moments after editing starts still types
  describe('before the admin has sent its names', () => {
    beforeEach(async () => {
      teardown?.()
      teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
      sendFromAdmin('hello', hello())
      await settle()
      post.mockClear()
    })

    it('a double-click asks, and the answer opens the editor', () => {
      start()
      expect(sent(post, 'inline-start')).toEqual([{ path: 'layout.0.heading' }])
      expect(editor()).not.toBeNull()
    })

    it('a refused double-click opens nothing, as a refusal always has', () => {
      start('[data-pve-field="layout.0.image"]', { path: 'layout.0.image', refused: true })
      expect(editor()).toBeNull()
      expect(sent(post, 'select')).toEqual([])
    })

    it('Enter asks; refused, it opens the field as Enter does for any field not typed', () => {
      for (let i = 0; i < 5; i++) key(document.body, { key: 'ArrowDown' })
      post.mockClear()
      key(document.body, { key: 'Enter' })
      const asked = sent(post, 'inline-start') as { path: string }[]
      expect(asked).toHaveLength(1)
      expect(sent(post, 'select')).toEqual([])
      const { path } = asked[0]!
      sendFromAdmin('inline-field', { path, refused: true })
      expect(sent(post, 'select')).toEqual([expect.objectContaining({ path })])
    })
  })
})
