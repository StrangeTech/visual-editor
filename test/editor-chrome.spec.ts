// @vitest-environment jsdom
import type { createPveMessage, PveOutline } from '../src/core'
import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import { SHOW_DELAY_MS } from '../src/core/editor/pendingFields'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

const FULL_SCREEN = { actionsOnPage: false, bottomInset: 88, scale: 0.8 }

const hello = {
  chrome: FULL_SCREEN,
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: { cta: 'Call to action', hero: 'Hero' },
  permissions: { canPublish: true, canSave: true, fields: {} },
  theme: { accent: 'rgb(156, 74, 50)', onAccent: 'rgb(237, 232, 223)' },
}

const outgoing = (post: MockInstance<typeof window.postMessage>) =>
  post.mock.calls.map(([message]) => message as ReturnType<typeof createPveMessage>)

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)))

describe('the full-screen view’s page chrome', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>

  beforeEach(() => {
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">
            <h1 data-pve-field="layout.0.heading">Hello there</h1>
          </section>
          <section data-pve-field="layout.1" data-pve-row="row2" data-pve-block-type="cta">
            <p data-pve-field="layout.1.body">Body</p>
          </section>
        </div>
      </main>
    `
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  })

  afterEach(() => {
    teardown?.()
    teardown = undefined
    post.mockRestore()
  })

  it('reports the sections and the selection to the admin, and names the section on the page', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    sendFromAdmin('names', { fields: {}, sections: { 'layout.1': 'Got a site in mind?' } })
    sendFromAdmin('select-section', { path: 'layout.1' })
    await nextFrame()

    const outlines = outgoing(post).filter((m) => m.type === 'payload-visual-editor:outline')
    const outline = outlines.at(-1)!.payload as PveOutline
    expect(outline.sections.map((section) => section.path)).toEqual(['layout.0', 'layout.1'])
    expect(outline.selected).toBe('layout.1')
    expect(outline.sections[1]!.ops).toMatchObject({
      add: true,
      duplicate: true,
      edit: true,
      move: true,
    })

    // The section tag names it, selects it and drags it; the other actions live in the
    // admin's panel
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    expect(chip.style.display).toBe('flex')
    expect(chip.textContent).toBe('02 Got a site in mind?')
    expect(
      [...chip.querySelectorAll('[data-pve-chip-action]')].map((el) =>
        el.getAttribute('data-pve-chip-action'),
      ),
    ).toEqual(['select', 'drag'])
    // One Add section per gap, kept for the keyboard and shown only when pointed at
    const seams = overlayRoot().querySelectorAll('[data-pve-seam]')
    expect(seams).toHaveLength(1)
    expect(seams[0]!.classList.contains('idle')).toBe(true)
    expect(seams[0]!.getAttribute('aria-label')).toBe('Add section after Hero')

    // The admin's panel points at the gap: the page shows it and reports it back
    sendFromAdmin('show-gap', { after: 'layout.0' })
    await nextFrame()
    expect(seams[0]!.classList.contains('idle')).toBe(false)
    const latest = outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:outline')
      .at(-1)!.payload as PveOutline
    expect(latest.gap).toBe('layout.0')
  })

  /** Two sections stacked 100px high each, from the page's top. */
  const stackSections = () =>
    document.querySelectorAll('section').forEach((element, index) => {
      element.getBoundingClientRect = () =>
        ({
          bottom: (index + 1) * 100,
          height: 100,
          left: 0,
          right: 400,
          top: index * 100,
          width: 400,
          x: 0,
          y: index * 100,
        }) as DOMRect
    })
  const lastOutline = () =>
    outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:outline')
      .at(-1)!.payload as PveOutline

  it('reports a drag by the tag’s grip to the admin, so its panel draws the same line', async () => {
    stackSections()
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    sendFromAdmin('select-section', { path: 'layout.0' })
    await nextFrame()
    const grip = overlayRoot().querySelector<HTMLElement>('[data-pve-chip-action="drag"]')!
    grip.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    )
    window.dispatchEvent(
      new MouseEvent('pointermove', { cancelable: true, clientX: 10, clientY: 190 }),
    )
    await nextFrame()
    expect(lastOutline().drop).toEqual({ anchor: { rowId: 'row2', side: 'after' }, rowId: 'row1' })

    post.mockClear()
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 10, clientY: 190 }))
    await nextFrame()
    expect(lastOutline().drop).toBeNull()
    expect(
      outgoing(post)
        .filter((m) => m.type === 'payload-visual-editor:op')
        .map((m) => m.payload),
    ).toMatchObject([{ anchor: { rowId: 'row2', side: 'after' }, op: 'move', rowId: 'row1' }])
  })

  it('draws the drop line for a section moving in the admin’s panel', () => {
    stackSections()
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    const line = overlayRoot().querySelector<HTMLElement>('[data-pve-drop-indicator]')!
    expect(line.style.display).not.toBe('block')

    // Above the second section: on the boundary at 100px, 3 admin pixels thick at a scale of 0.8
    sendFromAdmin('show-drop', { anchor: { rowId: 'row2', side: 'before' } })
    expect(line.style.display).toBe('block')
    expect(parseFloat(line.style.top) + parseFloat(line.style.height) / 2).toBeCloseTo(100)
    // Under the last
    sendFromAdmin('show-drop', { anchor: { rowId: 'row2', side: 'after' } })
    expect(parseFloat(line.style.top) + parseFloat(line.style.height) / 2).toBeCloseTo(200)

    // A row the page doesn't have, a malformed anchor, or none: no line
    for (const anchor of [
      { rowId: 'gone', side: 'before' },
      { rowId: 'row2', side: 'sideways' },
      null,
    ]) {
      sendFromAdmin('show-drop', { anchor: { rowId: 'row1', side: 'before' } })
      expect(line.style.display).toBe('block')
      sendFromAdmin('show-drop', { anchor })
      expect(line.style.display, JSON.stringify(anchor)).toBe('none')
    }
  })

  it('runs section actions from the admin as block ops on the page', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    post.mockClear()

    sendFromAdmin('section-action', { action: 'duplicate', path: 'layout.1' })
    sendFromAdmin('section-action', { action: 'move-up', path: 'layout.1' })
    sendFromAdmin('section-action', { action: 'move-to', path: 'layout.0', toIndex: 1 })
    sendFromAdmin('section-action', { action: 'move-to', path: 'layout.0', toIndex: 7 })
    const ops = outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:op')
      .map((m) => m.payload)
    expect(ops).toMatchObject([
      { op: 'duplicate', rowId: 'row2', rowIndex: 1 },
      { moveFromIndex: 1, moveToIndex: 0, op: 'move', rowId: 'row2' },
      { moveFromIndex: 0, moveToIndex: 1, op: 'move', rowId: 'row1' },
    ])
  })

  it('locks a clicked field for editing, and hands back its section when the popover closes', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    await nextFrame()
    let outline = outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:outline')
      .at(-1)!.payload as PveOutline
    expect(outline.field).toMatchObject({ path: 'layout.0.heading', state: 'editing' })
    expect(outline.selected).toBeNull()

    sendFromAdmin('deselect', null)
    await nextFrame()
    outline = outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:outline')
      .at(-1)!.payload as PveOutline
    expect(outline.selected).toBe('layout.0')
    expect(outline.field).toBeNull()
  })

  it('tells the admin each time a section is clicked, even one already selected', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    post.mockClear()
    const section = document.querySelector('[data-pve-field="layout.1"]')!
    const click = () =>
      section.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    const selects = () =>
      outgoing(post)
        .filter((m) => m.type === 'payload-visual-editor:select')
        .map((m) => (m.payload as { path: string }).path)

    click()
    expect(selects()).toEqual(['layout.1'])
    // The panel went back to the page level; the page still has the section selected
    click()
    expect(selects()).toEqual(['layout.1', 'layout.1'])
    // The same click on its tag
    const chip = overlayRoot().querySelector<HTMLElement>('[data-pve-chip-action="select"]')!
    chip.click()
    expect(selects()).toEqual(['layout.1', 'layout.1', 'layout.1'])
    // Nothing closes on the admin's side: the section never stopped being the selection
    expect(outgoing(post).some((m) => m.type === 'payload-visual-editor:deselect')).toBe(false)
  })

  it('keeps a section selected when the popover that edited it whole closes', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    sendFromAdmin('select-section', { path: 'layout.1' })
    sendFromAdmin('section-action', { action: 'edit', path: 'layout.1' })
    sendFromAdmin('deselect', null)
    await nextFrame()
    const outline = outgoing(post)
      .filter((m) => m.type === 'payload-visual-editor:outline')
      .at(-1)!.payload as PveOutline
    expect(outline.selected).toBe('layout.1')
  })

  it('keeps room under the dock and sizes its marks for the admin’s scale', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    const spacer = document.querySelector<HTMLElement>('[data-pve-spacer]')!
    // 88 admin pixels at a scale of 0.8 is 110 page pixels
    expect(spacer.style.getPropertyValue('height')).toBe('110px')
    const layer = overlayRoot().querySelector<HTMLElement>('.layer')!
    expect(Number(layer.style.getPropertyValue('--u'))).toBeCloseTo(1.25)
    expect(layer.style.getPropertyValue('--pve-theme-accent')).toBe('rgb(156, 74, 50)')

    sendFromAdmin('chrome', { actionsOnPage: true, bottomInset: 0, scale: 1 })
    expect(document.querySelector('[data-pve-spacer]')).toBeNull()
  })

  it('shows an edited field as updating until the page shows its text, then clears', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    sendFromAdmin('pending', {
      fields: [{ path: 'layout.0.heading', text: 'Hello there, friend' }],
    })
    const cue = () => overlayRoot().querySelector('[data-pve-updating="layout.0.heading"]')
    // Only a change still on its way after the show delay draws the cue
    expect(cue()).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, SHOW_DELAY_MS + 20))
    expect(cue()).not.toBeNull()
    expect(
      overlayRoot().querySelector('[data-pve-updating-tag="layout.0.heading"]')!.textContent,
    ).toBe('Updating')

    // A change that isn't the typed text yet keeps it
    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.textContent = 'Hello there,'
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(cue()).not.toBeNull()

    heading.textContent = 'Hello there, friend'
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(cue()).toBeNull()
  })

  it('lets go of an updating cue after ten seconds without a refresh', () => {
    vi.useFakeTimers()
    try {
      teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
      sendFromAdmin('hello', hello)
      sendFromAdmin('pending', { fields: [{ path: 'layout.1.body.nested' }] })
      vi.advanceTimersByTime(SHOW_DELAY_MS)
      // A path the page doesn't mark falls back to its nearest marked ancestor
      expect(overlayRoot().querySelector('[data-pve-updating="layout.1.body"]')).not.toBeNull()
      vi.advanceTimersByTime(10_001)
      expect(overlayRoot().querySelector('[data-pve-updating]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
