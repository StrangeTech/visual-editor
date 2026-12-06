// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { revealDrawerField } from '../src/plugin/utils/drawerFocus'

/**
 * While the drawer held focus on the clicked field, focus
 * anywhere in the same field group counted as its own, so moving from a link's label to its URL
 * was pulled back. Now it takes focus back only from the page body or the drawer's close button,
 * where its focus trap puts it, and yields to any control the editor chooses.
 */

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const active = () => (document.activeElement as HTMLElement | null)?.id || document.activeElement?.className

describe('the drawer holds focus on the clicked field', () => {
  let stop = false
  beforeEach(() => {
    stop = false
    document.body.innerHTML = `
      <div class="drawer">
        <button class="pve-doc-drawer__close">Close</button>
        <div id="body">
          <div class="field-type group-field" id="field-navItems__0__link">
            <input type="radio" id="field-navItems__0__link__type-reference" />
            <input type="text" id="field-navItems__0__link__label" />
            <input type="text" id="field-navItems__0__link__url" />
          </div>
        </div>
      </div>`
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const css = (globalThis as { CSS?: { escape?: (value: string) => string } }).CSS
    if (!css?.escape) {
      ;(globalThis as { CSS?: unknown }).CSS = { escape: (value: string) => value }
    }
  })
  afterEach(() => {
    stop = true
    vi.restoreAllMocks()
  })

  const reveal = () =>
    revealDrawerField({
      path: 'navItems.0.link',
      root: () => document.getElementById('body'),
      shouldContinue: () => !stop,
      timeoutMs: 2000,
    })

  it("takes focus to the link's label, and back from the close button the trap moves it to", async () => {
    void reveal()
    await wait(150)
    expect(active()).toBe('field-navItems__0__link__label')
    ;(document.querySelector('.pve-doc-drawer__close') as HTMLElement).focus()
    await wait(150)
    expect(active(), 'taken back from the close button').toBe('field-navItems__0__link__label')
  })

  it('lets the editor move from the label to the URL in the same link', async () => {
    void reveal()
    await wait(150)
    expect(active()).toBe('field-navItems__0__link__label')
    document.getElementById('field-navItems__0__link__url')!.focus()
    await wait(300)
    expect(active(), 'the URL keeps focus').toBe('field-navItems__0__link__url')
  })
})
