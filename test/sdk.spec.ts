// @vitest-environment jsdom
import type { createPveMessage } from '../src/core'
import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ADMIN_ORIGIN = 'http://admin.example.com'

/** The overlay renders in an open shadow root under the `[data-pve-overlay]` host. */
const overlayRoot = (): DocumentFragment =>
  document.querySelector('[data-pve-overlay]')?.shadowRoot ?? document.createDocumentFragment()

const sendFromAdmin = (type: string, payload: unknown, sessionId = 'session-1'): void => {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: {
        payload,
        sessionId,
        type: `payload-visual-editor:${type}`,
        version: PROTOCOL_VERSION,
      },
      origin: ADMIN_ORIGIN,
      source: window.parent,
    }),
  )
}

const helloPayload = {
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: { hero: 'Hero section' },
  permissions: { canPublish: true, canSave: true, fields: {} },
}

const outgoing = (post: MockInstance<typeof window.postMessage>) =>
  post.mock.calls.map(([message]) => message as ReturnType<typeof createPveMessage>)

describe('initVisualEditing (site SDK end-to-end)', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>

  beforeEach(() => {
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">
            <h1 data-pve-field="layout.0.heading">Hi</h1>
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

  it('stays inert until hello, then mounts the overlay and reports regions', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    expect(document.querySelector('[data-pve-overlay]')).toBeNull()

    sendFromAdmin('hello', helloPayload)

    expect(document.querySelector('[data-pve-overlay]')).not.toBeNull()
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual([
      'payload-visual-editor:hello-ack',
      'payload-visual-editor:regions',
    ])
    const regions = (messages[1]!.payload as { regions: unknown[] }).regions
    expect(regions).toHaveLength(3)
  })

  it('renders the overlay UI inside a shadow root, out of reach of site CSS', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const host = document.querySelector<HTMLElement>('[data-pve-overlay]')!
    // The host is the only overlay element site selectors can match; it pins itself with !important
    expect(host.children).toHaveLength(0)
    expect(host.style.getPropertyPriority('display')).toBe('important')
    expect(host.shadowRoot?.querySelector('[data-pve-hover-box]')).not.toBeNull()
    expect(document.querySelector('[data-pve-hover-box]')).toBeNull()
  })

  it('shows a hover highlight with a label and reports hover + select', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new Event('pointermove', { bubbles: true }))

    const box = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement
    const label = overlayRoot().querySelector('[data-pve-hover-label]') as HTMLElement
    expect(box.style.display).toBe('block')
    expect(label.textContent).toBe('Heading')

    let messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:hover'])
    expect(messages[0]!.payload).toMatchObject({ path: 'layout.0.heading' })

    // Row hover uses the block label from hello
    post.mockClear()
    const row = document.querySelector('[data-pve-row]')!
    row.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(label.textContent).toBe('Hero section')

    // One click edits the field, suppressed and reported with its geometry (the admin
    // anchors the popover near the cursor)
    post.mockClear()
    const click = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 25,
      detail: 1,
    })
    heading.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:select'])
    expect(messages[0]!.payload).toMatchObject({
      path: 'layout.0.heading',
      point: { x: 40, y: 25 },
      rect: { height: 0, width: 0, x: 0, y: 0 },
      scope: 'collection:pages;id:abc',
    })
  })

  it('clears the highlight when the pointer moves off marked regions', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new Event('pointermove', { bubbles: true }))
    post.mockClear()

    document.body.dispatchEvent(new Event('pointermove', { bubbles: true }))

    const box = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement
    expect(box.style.display).toBe('none')
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:hover'])
    expect(messages[0]!.payload).toBeNull()
  })

  it('re-reports regions after DOM mutations while editing', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    const extra = document.createElement('p')
    extra.setAttribute('data-pve-field', 'layout.0.subheading')
    document.querySelector('[data-pve-row]')!.appendChild(extra)
    await new Promise((resolve) => setTimeout(resolve, 150))

    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:regions'])
    const regions = (messages[0]!.payload as { regions: { path: string }[] }).regions
    expect(regions.some((region) => region.path === 'layout.0.subheading')).toBe(true)
  })

  it('reports a document with no marked field that appears or goes, and only then', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    const settle = () => new Promise((resolve) => setTimeout(resolve, 150))
    const reported = () =>
      outgoing(post)
        .filter((message) => message.type === 'payload-visual-editor:regions')
        .map((message) => (message.payload as { scopes: string[] }).scopes)
    await settle()
    post.mockClear()

    // A header with no nav items, drawn late: its logo opens it, so the admin must know of it
    document.body.insertAdjacentHTML('afterbegin', '<header data-pve-scope="global:header"></header>')
    await settle()
    expect(reported()).toEqual([['global:header', 'collection:pages;id:abc']])

    // The scope put on an element already there
    document.body.insertAdjacentHTML('beforeend', '<footer></footer>')
    const footer = document.querySelector('footer')!
    await settle()
    expect(reported()).toHaveLength(1)
    footer.setAttribute('data-pve-scope', 'global:footer')
    await settle()
    expect(reported()).toHaveLength(2)
    expect(reported()[1]).toContain('global:footer')

    // The same documents again, redrawn or in another order, are no news
    document.querySelector('header')!.replaceWith(document.querySelector('header')!.cloneNode(true))
    document.body.append(document.querySelector('header')!)
    await settle()
    expect(reported()).toHaveLength(2)

    document.querySelector('header')!.remove()
    await settle()
    expect(reported()).toHaveLength(3)
    expect(reported()[2]).not.toContain('global:header')
  })

  it('flashes the page element on an admin focus message', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    sendFromAdmin('focus', { path: 'layout.0.heading' })
    const flashBox = overlayRoot().querySelector('[data-pve-flash-box]') as HTMLElement
    expect(flashBox.style.display).toBe('block')
  })

  it('hides affordances for non-updatable paths but selects the nearest editable ancestor', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', {
      ...helloPayload,
      permissions: {
        canPublish: true,
        canSave: true,
        fields: { 'layout.hero.heading': { update: false } },
      },
    })
    post.mockClear()

    // The denied leaf itself gets no highlight...
    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new Event('pointermove', { bubbles: true }))
    const label = overlayRoot().querySelector('[data-pve-hover-label]') as HTMLElement
    // ...but hover/select walk up to the editable row region
    expect(label.textContent).toBe('Hero section')

    // A click on the denied leaf lands on the row: it locks the section, whose chip edits it
    heading.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(outgoing(post).filter((m) => m.type === 'payload-visual-editor:select')).toHaveLength(0)
    expect(
      (overlayRoot().querySelector('[data-pve-locked-label]') as HTMLElement).textContent,
    ).toBe('Hero section')
    ;(overlayRoot().querySelector('[data-pve-chip-action="edit"]') as HTMLElement).click()
    const selects = outgoing(post).filter((m) => m.type === 'payload-visual-editor:select')
    expect(selects).toHaveLength(1)
    expect(selects[0]!.payload).toMatchObject({ path: 'layout.0' })
  })

  // Read-only (Payload's own read-only state) outlines and opens read-only, and
  // offers no section actions. The page used to be fully inert for a read-only editor.
  it('a read-only editor sees outlines and opens fields read-only, with no section actions', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', {
      ...helloPayload,
      permissions: { canPublish: false, canSave: false, fields: {} },
    })
    post.mockClear()

    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new Event('pointermove', { bubbles: true }))
    const box = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement
    expect(box.style.display).toBe('block')
    expect((overlayRoot().querySelector('[data-pve-chip]') as HTMLElement).style.display).toBe(
      'none',
    )

    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    heading.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    const types = outgoing(post).map((m) => m.type)
    expect(types).toContain('payload-visual-editor:select')
    expect(types).not.toContain('payload-visual-editor:op')
    expect((overlayRoot().querySelector('[data-pve-chip]') as HTMLElement).style.display).toBe(
      'none',
    )
  })

  it('offers doc-switch on regions of other documents', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    document.body.insertAdjacentHTML(
      'afterbegin',
      `<header data-pve-scope="global:header"><span data-pve-field="navItems.0.label">Nav</span></header>`,
    )
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    // Hover names the other document (not the field) and reports no hover/chip
    const nav = document.querySelector('[data-pve-field="navItems.0.label"]')!
    nav.dispatchEvent(new Event('pointermove', { bubbles: true }))
    const box = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement
    const label = overlayRoot().querySelector('[data-pve-hover-label]') as HTMLElement
    expect(box.style.display).toBe('block')
    expect(label.textContent).toBe('Header')
    expect(outgoing(post)).toHaveLength(0)
    expect((overlayRoot().querySelector('[data-pve-chip]') as HTMLElement).style.display).toBe(
      'none',
    )

    // One click blocks navigation and asks to switch documents
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    nav.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:doc-switch-request'])
    expect(messages[0]!.payload).toEqual({ path: 'navItems.0.label', scope: 'global:header' })

    // Editing the header global instead flips which side is live vs switchable
    sendFromAdmin('hello', { ...helloPayload, docs: [{ global: 'header' }] }, 'session-2')
    post.mockClear()
    nav.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(label.textContent).toBe('Label')
    expect(outgoing(post).map((m) => m.type)).toEqual(['payload-visual-editor:hover'])

    post.mockClear()
    const heading = document.querySelector('[data-pve-field="layout.0.heading"]')!
    heading.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(outgoing(post).map((m) => m.type)).toEqual(['payload-visual-editor:doc-switch-request'])
    expect(outgoing(post)[0]!.payload).toEqual({
      path: 'layout.0.heading',
      scope: 'collection:pages;id:abc',
    })
  })

  // A header's logo comes from code, not the global, so its space opens the global
  it("a click on another document's own space, outside its fields, asks to open that document", () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    document.body.insertAdjacentHTML(
      'afterbegin',
      `<header data-pve-scope="global:header"><a href="/" id="logo">Logo</a><nav><a data-pve-field="navItems.0.link" href="/a">A</a></nav></header>`,
    )
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.getElementById('logo')!.dispatchEvent(click)
    expect(click.defaultPrevented, 'the logo link does not navigate').toBe(true)
    expect(outgoing(post).map((m) => [m.type, m.payload])).toEqual([
      ['payload-visual-editor:doc-switch-request', { scope: 'global:header' }],
    ])

    // Space in the edited page itself still just clears the selection
    post.mockClear()
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(outgoing(post).map((m) => m.type)).not.toContain(
      'payload-visual-editor:doc-switch-request',
    )
  })

  it('shows a row chip on hover and posts ops for its actions', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    expect(chip.style.display).toBe('flex')
    // Single row in the container: move is pointless, the rest are offered
    const actions = [...chip.querySelectorAll('[data-pve-chip-action]')].map((el) =>
      el.getAttribute('data-pve-chip-action'),
    )
    expect(actions).toEqual([
      'edit',
      'add-above',
      'add-below',
      'duplicate',
      // A section copies; Paste below comes only while the admin holds a copy
      'copy',
      'remove',
      'show-in-layout',
    ])

    post.mockClear()
    ;(chip.querySelector('[data-pve-chip-action="duplicate"]') as HTMLElement).click()
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:op'])
    expect(messages[0]!.payload).toMatchObject({
      containerPath: 'layout',
      op: 'duplicate',
      rowId: 'row1',
      rowIndex: 0,
      scope: 'collection:pages;id:abc',
    })

    post.mockClear()
    ;(chip.querySelector('[data-pve-chip-action="add-below"]') as HTMLElement).click()
    expect(outgoing(post)[0]!.payload).toMatchObject({
      containerPath: 'layout',
      op: 'add',
      rowIndex: 1,
    })
  })

  it('shows the chip when hovering a field inside the row', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    document
      .querySelector('[data-pve-field="layout.0.heading"]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect((overlayRoot().querySelector('[data-pve-chip]') as HTMLElement).style.display).toBe(
      'flex',
    )
  })

  it('locks a row on click so its chip survives the pointer leaving it', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const row = document.querySelector('[data-pve-row]')!
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    const hoverBox = overlayRoot().querySelector('[data-pve-hover-box]') as HTMLElement
    const lockedBox = overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement

    // Hover alone: the transient highlight, no lock yet
    row.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(hoverBox.style.display).toBe('block')
    expect(lockedBox.style.display).toBe('none')
    expect(chip.style.display).toBe('flex')

    // Click locks it: the selection's own outline appears and the hover one steps aside
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(lockedBox.style.display).toBe('block')
    expect(lockedBox.classList.contains('is-section')).toBe(true)
    expect(hoverBox.style.display).toBe('none')

    // Pointer leaves every marked region — the chip stays because the row is locked
    document.body.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(chip.style.display).toBe('flex')
    expect(lockedBox.style.display).toBe('block')
  })

  it('releases the lock on Escape and on clicking unmarked page space, notifying the admin', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const row = document.querySelector('[data-pve-row]')!
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    const lockedBox = overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement

    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect(lockedBox.style.display).toBe('block')

    post.mockClear()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(lockedBox.style.display).toBe('none')
    expect(chip.style.display).toBe('none')
    // The admin closes its popover on deselect
    expect(outgoing(post).map((m) => m.type)).toEqual(['payload-visual-editor:deselect'])

    // Re-lock, then clear by clicking outside any marked region
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(lockedBox.style.display).toBe('block')
    post.mockClear()
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(lockedBox.style.display).toBe('none')
    expect(outgoing(post).map((m) => m.type)).toEqual(['payload-visual-editor:deselect'])
  })

  it('moves the lock on a click elsewhere, notifying the admin (stale popover closes)', () => {
    document
      .querySelector('[data-pve-container]')!
      .insertAdjacentHTML(
        'beforeend',
        '<section data-pve-field="layout.1" data-pve-row="row2" data-pve-block-type="cta">B</section>',
      )
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const rows = document.querySelectorAll('[data-pve-row]')
    rows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    post.mockClear()
    rows[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(outgoing(post).map((m) => m.type)).toEqual(['payload-visual-editor:deselect'])
    expect(
      (overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement).style.display,
    ).toBe('block')
  })

  it('clears the lock silently on an admin deselect (popover closed)', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const row = document.querySelector('[data-pve-row]')!
    const lockedBox = overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(lockedBox.style.display).toBe('block')

    post.mockClear()
    sendFromAdmin('deselect', null)
    expect(lockedBox.style.display).toBe('none')
    // No echo back to the admin
    expect(outgoing(post)).toHaveLength(0)
  })

  // A region leaving the page is the page catching up with the form, not the editor
  // dismissing it, so no deselect (it closed a popover mid-edit). The admin closes the popover
  // itself when the row leaves the form.
  it('drops the lock but sends no deselect when the locked region disappears from the page', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    const row = document.querySelector('[data-pve-row]')!
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    post.mockClear()

    row.remove()
    await new Promise((resolve) => setTimeout(resolve, 150))

    const types = outgoing(post).map((m) => m.type)
    expect(types).toContain('payload-visual-editor:regions')
    expect(types).not.toContain('payload-visual-editor:deselect')
    expect(
      (overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement).style.display,
    ).toBe('none')
  })

  it('honors blockOps from hello when rendering chip buttons', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', {
      ...helloPayload,
      blockOps: { add: false, duplicate: false, move: true, remove: true },
    })

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    const actions = [...chip.querySelectorAll('[data-pve-chip-action]')].map((el) =>
      el.getAttribute('data-pve-chip-action'),
    )
    // edit / show-in-layout ride on editability, not block-op config; copy on being a section
    expect(actions).toEqual(['edit', 'copy', 'remove', 'show-in-layout'])
  })

  it('renders overlay text from hello strings, English for anything missing', () => {
    document
      .querySelector('main')!
      .insertAdjacentHTML('beforeend', '<div data-pve-container="sidebar"></div>')
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', {
      ...helloPayload,
      strings: { addBlock: 'Dodaj blok', duplicateBlock: 'Duplikuj blok' },
    })

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    const titleOf = (action: string) =>
      chip.querySelector(`[data-pve-chip-action="${action}"]`)!.getAttribute('aria-label')
    expect(titleOf('duplicate')).toBe('Duplikuj blok')
    expect(titleOf('remove')).toBe('Remove')
    // An empty list's Add, before the admin names the list
    expect(overlayRoot().querySelector('[data-pve-empty-add]')!.textContent).toBe('Dodaj blok')
  })

  it('steps the lock through editable regions with arrow keys and edits it on Enter', () => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<input id="site-search" />')
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    const press = (key: string, target: EventTarget = document.body) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }))
    const selectedPath = () => {
      post.mockClear()
      press('Enter')
      // Enter opens the locked region, or asks to type it when it may be text
      return (
        outgoing(post).find(
          (m) =>
            m.type === 'payload-visual-editor:select' ||
            m.type === 'payload-visual-editor:inline-start',
        )?.payload as {
          path: string
        }
      )?.path
    }
    const lockedBox = overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement

    // Nothing locked: Enter does nothing, the first arrow press starts at the top
    expect(selectedPath()).toBeUndefined()
    press('ArrowDown')
    expect(lockedBox.style.display).toBe('block')
    expect(selectedPath()).toBe('layout.0')

    press('ArrowDown')
    expect(selectedPath()).toBe('layout.0.heading')
    // Clamped at the last region
    press('ArrowDown')
    expect(selectedPath()).toBe('layout.0.heading')
    press('ArrowUp')
    expect(selectedPath()).toBe('layout.0')

    // The page's own controls keep their keys
    press('ArrowDown', document.getElementById('site-search')!)
    expect(selectedPath()).toBe('layout.0')
  })

  it('moves the locked row with Alt+arrows, within its container', () => {
    document
      .querySelector('[data-pve-container="layout"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<section data-pve-field="layout.1" data-pve-row="row2"></section>',
      )
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    const press = (key: string) =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { altKey: true, bubbles: true, cancelable: true, key }),
      )

    document
      .querySelector('[data-pve-row="row1"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    post.mockClear()
    press('ArrowUp')
    expect(outgoing(post)).toEqual([])

    press('ArrowDown')
    const ops = outgoing(post).filter((m) => m.type === 'payload-visual-editor:op')
    expect(ops.map((m) => m.payload)).toEqual([
      expect.objectContaining({ moveFromIndex: 0, moveToIndex: 1, op: 'move', rowId: 'row1' }),
    ])
  })

  it('keeps the lock on a row whose path changed under it (reordered in place)', async () => {
    document
      .querySelector('[data-pve-container="layout"]')!
      .insertAdjacentHTML(
        'beforeend',
        '<section data-pve-field="layout.1" data-pve-row="row2"></section>',
      )
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    const row1 = document.querySelector('[data-pve-row="row1"]')!
    row1.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    // A keyed re-render moves the same node to index 1
    row1.setAttribute('data-pve-field', 'layout.1')
    document.querySelector('[data-pve-row="row2"]')!.setAttribute('data-pve-field', 'layout.0')
    await new Promise((resolve) => setTimeout(resolve, 150))

    post.mockClear()
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }),
    )
    const types = outgoing(post).map((m) => m.type)
    expect(types).not.toContain('payload-visual-editor:deselect')
    expect(
      outgoing(post).find((m) => m.type === 'payload-visual-editor:select')?.payload,
    ).toMatchObject({
      path: 'layout.1',
    })
  })

  it('forwards undo/redo shortcuts to the admin, except while typing in the page', () => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<input id="site-search" />')
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    const chord = (init: KeyboardEventInit, target: EventTarget = document.body) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      )
    chord({ ctrlKey: true, key: 'z' })
    chord({ key: 'z', metaKey: true, shiftKey: true })
    chord({ ctrlKey: true, key: 'z' }, document.getElementById('site-search')!)

    expect(outgoing(post).map((m) => [m.type, m.payload])).toEqual([
      ['payload-visual-editor:history', { action: 'undo' }],
      ['payload-visual-editor:history', { action: 'redo' }],
    ])
  })

  it('posts select for the row from the chip edit button and locks it', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    post.mockClear()
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    ;(chip.querySelector('[data-pve-chip-action="edit"]') as HTMLElement).click()

    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:select'])
    expect(messages[0]!.payload).toMatchObject({
      path: 'layout.0',
      scope: 'collection:pages;id:abc',
    })
    expect(
      (overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement).style.display,
    ).toBe('block')
  })

  it('posts reveal from the chip show-in-layout button', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    post.mockClear()
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    ;(chip.querySelector('[data-pve-chip-action="show-in-layout"]') as HTMLElement).click()

    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:reveal'])
    expect(messages[0]!.payload).toMatchObject({
      path: 'layout.0',
      scope: 'collection:pages;id:abc',
    })
    expect(
      (overlayRoot().querySelector('[data-pve-locked-box]') as HTMLElement).style.display,
    ).toBe('block')
  })

  it('offers no chip to read-only users', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', {
      ...helloPayload,
      permissions: { canPublish: false, canSave: false, fields: {} },
    })

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    expect((overlayRoot().querySelector('[data-pve-chip]') as HTMLElement).style.display).toBe(
      'none',
    )
  })

  it('shows a pending shimmer after op-ack until the page re-renders', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    post.mockClear()
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    ;(chip.querySelector('[data-pve-chip-action="remove"]') as HTMLElement).click()
    const { opId } = outgoing(post)[0]!.payload as { opId: string }

    sendFromAdmin('op-ack', { ok: true, opId })
    expect(overlayRoot().querySelector('[data-pve-pending]')).toBeNull()
    // Shimmer only starts if the page hasn't re-rendered shortly after the ack (SSR mode)
    await new Promise((resolve) => setTimeout(resolve, 350))
    expect(overlayRoot().querySelector('[data-pve-pending]')).not.toBeNull()

    // The live-preview re-render lands → region set changes → shimmer clears
    document.querySelector('[data-pve-row]')!.remove()
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(overlayRoot().querySelector('[data-pve-pending]')).toBeNull()
  })

  it('skips the shimmer when the re-render happens quickly (client mode)', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    document
      .querySelector('[data-pve-row]')!
      .dispatchEvent(new Event('pointermove', { bubbles: true }))
    post.mockClear()
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    ;(chip.querySelector('[data-pve-chip-action="duplicate"]') as HTMLElement).click()
    const { opId } = outgoing(post)[0]!.payload as { opId: string }

    sendFromAdmin('op-ack', { ok: true, opId })
    // Simulated client-mode re-render well inside the shimmer delay
    const clone = document.querySelector('[data-pve-row]')!.cloneNode(true) as Element
    clone.setAttribute('data-pve-field', 'layout.1')
    clone.setAttribute('data-pve-row', 'row2')
    document.querySelector('[data-pve-container]')!.appendChild(clone)
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(overlayRoot().querySelector('[data-pve-pending]')).toBeNull()
  })

  it('renders an add affordance over empty containers and posts the add op', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    document
      .querySelector('[data-pve-scope]')!
      .insertAdjacentHTML('beforeend', '<div data-pve-container="sidebar"></div>')
    sendFromAdmin('hello', helloPayload)
    post.mockClear()

    const affordances = overlayRoot().querySelectorAll('[data-pve-empty-add]')
    expect(affordances).toHaveLength(1)
    ;(affordances[0] as HTMLElement).click()
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:op'])
    expect(messages[0]!.payload).toMatchObject({ containerPath: 'sidebar', op: 'add', rowIndex: 0 })
  })

  it('says what an empty list is, in its own words, and gives it room while editing', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    document
      .querySelector('[data-pve-scope]')!
      .insertAdjacentHTML('beforeend', '<ul data-pve-container="layout.0.quotes"></ul>')
    sendFromAdmin('hello', helloPayload)
    sendFromAdmin('names', {
      fields: {},
      lists: { 'layout.0.quotes': { add: 'Add quote', empty: 'No quotes yet' } },
      sections: {},
    })
    const box = overlayRoot().querySelector<HTMLElement>('[data-pve-empty]')!
    expect(box.querySelector('.empty-note')!.textContent).toBe('No quotes yet')
    expect(box.querySelector('[data-pve-empty-add]')!.textContent).toBe('Add quote')
    expect(document.querySelector('style[data-pve-empty-lists]')!.textContent).toContain(
      '[data-pve-container="layout.0.quotes"]:empty{min-height:9rem}',
    )
  })

  it('hides the add affordance while its empty container is not rendered', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    document
      .querySelector('[data-pve-scope]')!
      .insertAdjacentHTML('beforeend', '<div data-pve-container="sidebar"></div>')
    const container = document.querySelector<HTMLElement>('[data-pve-container="sidebar"]')!
    // jsdom renders nothing: no client rects, as for a `display: none` element in a browser
    sendFromAdmin('hello', helloPayload)
    // The box drawn over the list holds its Add button
    const affordance = overlayRoot().querySelector<HTMLElement>('[data-pve-empty]')!
    expect(affordance.style.display).toBe('none')

    container.getClientRects = () => [{}] as unknown as DOMRectList
    window.dispatchEvent(new Event('resize'))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(affordance.style.display).toBe('flex')
  })

  it('reorders rows via drag with a drop indicator', () => {
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">A</section>
          <section data-pve-field="layout.1" data-pve-row="row2" data-pve-block-type="content">B</section>
          <section data-pve-field="layout.2" data-pve-row="row3" data-pve-block-type="cta">C</section>
        </div>
      </main>
    `
    const rows = [...document.querySelectorAll('[data-pve-row]')]
    rows.forEach((row, index) => {
      ;(row as HTMLElement).getBoundingClientRect = () =>
        ({
          bottom: index * 100 + 100,
          height: 100,
          left: 0,
          right: 400,
          top: index * 100,
          width: 400,
        }) as DOMRect
    })
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)

    rows[0]!.dispatchEvent(new Event('pointermove', { bubbles: true }))
    const chip = overlayRoot().querySelector('[data-pve-chip]') as HTMLElement
    const handle = chip.querySelector('[data-pve-chip-action="drag"]') as HTMLElement
    post.mockClear()

    handle.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    )
    window.dispatchEvent(
      new MouseEvent('pointermove', { cancelable: true, clientX: 10, clientY: 260 }),
    )
    const indicator = overlayRoot().querySelector('[data-pve-drop-indicator]') as HTMLElement
    expect(indicator.style.display).toBe('block')
    expect(indicator.style.top).toBe('298.5px')
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 10, clientY: 260 }))

    expect(indicator.style.display).toBe('none')
    const messages = outgoing(post)
    expect(messages.map((m) => m.type)).toEqual(['payload-visual-editor:op'])
    expect(messages[0]!.payload).toMatchObject({
      containerPath: 'layout',
      moveFromIndex: 0,
      moveToIndex: 2,
      op: 'move',
      rowId: 'row1',
    })
  })

  it('flashes outlines around rows and fields on entering edit mode', () => {
    vi.useFakeTimers()
    try {
      teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
      sendFromAdmin('hello', helloPayload)
      // The row and the heading; the container only bounds drop zones
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(2)
      vi.advanceTimersByTime(1500)
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps outlines while outline-all is on, from hello or a later message', () => {
    vi.useFakeTimers()
    try {
      teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
      sendFromAdmin('hello', { ...helloPayload, outlineAll: true })
      vi.advanceTimersByTime(5000)
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(2)

      sendFromAdmin('outline-all', { enabled: false })
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(0)

      sendFromAdmin('outline-all', { enabled: true })
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(2)

      // Edit mode off removes them with the rest of the overlay; back on, they return
      sendFromAdmin('edit-mode', { enabled: false })
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(0)
      sendFromAdmin('edit-mode', { enabled: true })
      vi.advanceTimersByTime(5000)
      expect(overlayRoot().querySelectorAll('[data-pve-outline]')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('tears down the overlay on edit-mode off and full teardown', () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', helloPayload)
    expect(document.querySelector('[data-pve-overlay]')).not.toBeNull()

    sendFromAdmin('edit-mode', { enabled: false })
    expect(document.querySelector('[data-pve-overlay]')).toBeNull()

    sendFromAdmin('edit-mode', { enabled: true })
    expect(document.querySelector('[data-pve-overlay]')).not.toBeNull()

    teardown!()
    teardown = undefined
    expect(document.querySelector('[data-pve-overlay]')).toBeNull()
  })
})
