// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { trapTab } from '../src/plugin/utils/popoverFocus'

/** Tab stays inside the popover. */
describe('the popover holds focus', () => {
  let root: HTMLElement
  beforeEach(() => {
    document.body.innerHTML = `<button id="outside">Rail</button><div id="pop"><button id="close">Close</button><input id="field" /><button id="done">Done</button><button id="off" disabled>Off</button></div>`
    root = document.getElementById('pop')!
    // jsdom lays nothing out; every control here is on screen
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  })

  const press = (shiftKey = false) => {
    const event = { key: 'Tab', preventDefault: vi.fn(), shiftKey, target: document.activeElement }
    trapTab(event, root)
    return event.preventDefault
  }

  it('Tab from the last control goes to the first', () => {
    document.getElementById('done')!.focus()
    expect(press()).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('close')
  })

  it('Shift+Tab from the first control goes to the last enabled one', () => {
    document.getElementById('close')!.focus()
    expect(press(true)).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('done')
  })

  it('Tab between controls inside moves to the next one, here too (WebKit would skip buttons)', () => {
    document.getElementById('field')!.focus()
    expect(press()).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('done')
    expect(press(true)).toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('field')
  })

  it('other keys pass', () => {
    document.getElementById('done')!.focus()
    const event = { key: 'Enter', preventDefault: vi.fn(), shiftKey: false, target: document.activeElement }
    trapTab(event, root)
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('Tab from outside the popover passes (a drawer it opened, whose keys bubble here through a portal)', () => {
    const drawer = document.createElement('div')
    drawer.innerHTML = '<button id="in-drawer">Row</button>'
    document.body.append(drawer)
    document.getElementById('in-drawer')!.focus()
    expect(press()).not.toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('in-drawer')
  })

  it('a Tab a field already handled passes', () => {
    document.getElementById('field')!.focus()
    const event = {
      defaultPrevented: true,
      key: 'Tab',
      preventDefault: vi.fn(),
      shiftKey: false,
      target: document.activeElement,
    }
    trapTab(event, root)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('field')
  })

  it('a radio group is one Tab stop, on its checked option', () => {
    root.innerHTML = `<button id="first">Close</button>
      <input type="radio" name="kind" id="r1" /><input type="radio" name="kind" id="r2" checked />
      <input type="radio" name="kind" id="r3" /><button id="last">Done</button>`
    document.getElementById('first')!.focus()
    press()
    expect(document.activeElement?.id).toBe('r2')
    press()
    expect(document.activeElement?.id).toBe('last')
    press(true)
    expect(document.activeElement?.id).toBe('r2')
  })

  it('a radio group with nothing checked stops on its first option', () => {
    root.innerHTML = `<button id="first">Close</button>
      <input type="radio" name="kind" id="r1" /><input type="radio" name="kind" id="r2" />
      <button id="last">Done</button>`
    document.getElementById('last')!.focus()
    press(true)
    expect(document.activeElement?.id).toBe('r1')
  })
})
