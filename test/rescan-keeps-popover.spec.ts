// @vitest-environment jsdom
import type { createPveMessage } from '../src/core'
import { initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Sections draw a heading only when it has text, so emptying a heading to
 * retype it takes its element off the page at the next refresh. The page used to answer by sending
 * `deselect`, which closed the popover with focus and keystrokes in it. A rescan is the page
 * catching up with the form, not the editor dismissing anything.
 */

const ADMIN_ORIGIN = 'http://admin.example.com'

const sendFromAdmin = (type: string, payload: unknown): void => {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { payload, sessionId: 'session-1', type: `payload-visual-editor:${type}`, version: PROTOCOL_VERSION },
      origin: ADMIN_ORIGIN,
      source: window.parent,
    }),
  )
}

const hello = {
  chrome: { actionsOnPage: false, bottomInset: 88, scale: 1 },
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: {},
  permissions: { canPublish: true, canSave: true, fields: {} },
}

describe('a field that leaves the page while its popover is open', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>
  const types = () =>
    post.mock.calls.map(([message]) => (message as ReturnType<typeof createPveMessage>).type)

  beforeEach(() => {
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <div data-pve-container="layout">
          <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="text">
            <h2 data-pve-field="layout.0.head.heading">Heading</h2>
            <p data-pve-field="layout.0.body">Body</p>
          </section>
        </div>
      </main>
    `
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  })

  afterEach(() => {
    teardown?.()
    post.mockRestore()
  })

  it('stays open: the page sends no deselect', async () => {
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    const heading = document.querySelector('[data-pve-field="layout.0.head.heading"]')!
    heading.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    expect(types()).toContain('payload-visual-editor:select')
    post.mockClear()

    // The refresh draws the section without its now-empty heading
    heading.remove()
    // The rescan has run once the page reports its regions again
    await vi.waitFor(() => expect(types()).toContain('payload-visual-editor:regions'), { timeout: 3_000 })
    expect(types()).not.toContain('payload-visual-editor:deselect')
  })
})
