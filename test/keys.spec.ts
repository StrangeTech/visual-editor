// @vitest-environment jsdom
import {
  clipboardShortcut,
  hasTextSelection,
  historyShortcut,
  inlineKeyAction,
  isTypingTarget,
  plainPaste,
} from '../src/core'
import { describe, expect, it } from 'vitest'

const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init)

describe('historyShortcut', () => {
  it('maps the undo/redo chords on both platforms', () => {
    expect(historyShortcut(key({ ctrlKey: true, key: 'z' }))).toBe('undo')
    expect(historyShortcut(key({ key: 'z', metaKey: true }))).toBe('undo')
    expect(historyShortcut(key({ ctrlKey: true, key: 'Z', shiftKey: true }))).toBe('redo')
    expect(historyShortcut(key({ key: 'z', metaKey: true, shiftKey: true }))).toBe('redo')
    expect(historyShortcut(key({ ctrlKey: true, key: 'y' }))).toBe('redo')
  })

  it('ignores everything else', () => {
    expect(historyShortcut(key({ key: 'z' }))).toBeNull()
    expect(historyShortcut(key({ altKey: true, ctrlKey: true, key: 'z' }))).toBeNull()
    expect(historyShortcut(key({ key: 'y', metaKey: true }))).toBeNull()
    expect(historyShortcut(key({ ctrlKey: true, key: 'x' }))).toBeNull()
  })
})

describe('isTypingTarget', () => {
  it('recognizes form controls and editable content', () => {
    document.body.innerHTML = '<input /><div contenteditable="true"><span></span></div><p></p>'
    expect(isTypingTarget(document.querySelector('input'))).toBe(true)
    expect(isTypingTarget(document.querySelector('span'))).toBe(true)
    expect(isTypingTarget(document.querySelector('p'))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('isTypingTarget: typing on the page', () => {
  it('reads the element a keydown started on inside a shadow root, not the host', () => {
    document.body.innerHTML = '<div id="host"></div>'
    const host = document.getElementById('host')!
    const root = host.attachShadow({ mode: 'open' })
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'plaintext-only')
    root.appendChild(editor)
    let seen: boolean | null = null
    document.addEventListener('keydown', (event) => (seen = isTypingTarget(event)), { once: true })
    editor.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'a' }))
    expect(seen).toBe(true)
    expect(isTypingTarget(host), 'the host alone is not a control').toBe(false)
  })

  it('still takes a plain target', () => {
    document.body.innerHTML = '<div contenteditable="plaintext-only"></div><p></p>'
    expect(isTypingTarget(document.querySelector('div'))).toBe(true)
    expect(isTypingTarget(document.querySelector('p'))).toBe(false)
  })
})

describe('inlineKeyAction: the keys while typing on the page', () => {
  const press = (init: Partial<KeyboardEvent>) => ({
    ctrlKey: false,
    isComposing: false,
    key: '',
    keyCode: 0,
    metaKey: false,
    ...init,
  })

  it('ends typing on Escape in either kind of field', () => {
    expect(inlineKeyAction(press({ key: 'Escape' }), false)).toBe('end')
    expect(inlineKeyAction(press({ key: 'Escape' }), true)).toBe('end')
  })

  it('ends a one-line field on Enter, and adds a line in a multi-line one', () => {
    expect(inlineKeyAction(press({ key: 'Enter' }), false)).toBe('end')
    expect(inlineKeyAction(press({ key: 'Enter' }), true)).toBe('none')
  })

  it('ends a multi-line field on Cmd+Enter or Ctrl+Enter', () => {
    expect(inlineKeyAction(press({ key: 'Enter', metaKey: true }), true)).toBe('end')
    expect(inlineKeyAction(press({ ctrlKey: true, key: 'Enter' }), true)).toBe('end')
  })

  it('never ends typing on a key that belongs to an IME composition', () => {
    expect(inlineKeyAction(press({ isComposing: true, key: 'Enter' }), false)).toBe('none')
    expect(inlineKeyAction(press({ key: 'Enter', keyCode: 229 }), false)).toBe('none')
    expect(inlineKeyAction(press({ isComposing: true, key: 'Escape' }), true)).toBe('none')
  })

  it('leaves every other key to the browser', () => {
    expect(inlineKeyAction(press({ key: 'a' }), false)).toBe('none')
    expect(inlineKeyAction(press({ key: 'z', metaKey: true }), true)).toBe('none')
  })
})

describe('plainPaste: pasted text as the field stores it', () => {
  it('keeps line breaks in a multi-line field, as "\\n"', () => {
    expect(plainPaste('one\r\ntwo\rthree\nfour', true)).toBe('one\ntwo\nthree\nfour')
  })

  it('turns line breaks into spaces in a one-line field', () => {
    expect(plainPaste('one\r\ntwo\nthree', false)).toBe('one two three')
  })
})

describe('clipboardShortcut: copy and paste a section', () => {
  it('maps Cmd/Ctrl+C and V on both platforms', () => {
    expect(clipboardShortcut(key({ ctrlKey: true, key: 'c' }))).toBe('copy')
    expect(clipboardShortcut(key({ key: 'c', metaKey: true }))).toBe('copy')
    expect(clipboardShortcut(key({ ctrlKey: true, key: 'v' }))).toBe('paste')
    expect(clipboardShortcut(key({ key: 'V', metaKey: true }))).toBe('paste')
  })

  it('ignores the keys alone and with Shift or Alt (paste as plain text, special characters)', () => {
    expect(clipboardShortcut(key({ key: 'c' }))).toBeNull()
    expect(clipboardShortcut(key({ ctrlKey: true, key: 'v', shiftKey: true }))).toBeNull()
    expect(clipboardShortcut(key({ altKey: true, key: 'c', metaKey: true }))).toBeNull()
    expect(clipboardShortcut(key({ ctrlKey: true, key: 'x' }))).toBeNull()
  })
})

describe('hasTextSelection: selected words copy as text', () => {
  it('is true only while words on the page are selected', () => {
    document.body.innerHTML = '<p>Buildings that hold the light</p>'
    const selection = document.getSelection()!
    selection.removeAllRanges()
    expect(hasTextSelection(document)).toBe(false)
    const range = document.createRange()
    range.selectNodeContents(document.querySelector('p')!)
    selection.addRange(range)
    expect(hasTextSelection(document)).toBe(true)
    selection.collapseToStart()
    expect(hasTextSelection(document)).toBe(false)
  })
})
