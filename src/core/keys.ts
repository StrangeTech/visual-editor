const TYPING_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

/**
 * Focus is in a control that owns its keystrokes (form field, rich text, the page's own editor).
 * Given an event, it reads the element the event started on: a keydown from inside a shadow root
 * (typing on the page) reaches the document with its target retargeted to the host.
 */
export const isTypingTarget = (target: Event | EventTarget | null): boolean => {
  const origin =
    target instanceof Event
      ? ((typeof target.composedPath === 'function' ? target.composedPath()[0] : undefined) ??
        target.target)
      : target
  return (
    origin instanceof Element &&
    (origin.closest(TYPING_SELECTOR) !== null ||
      (origin instanceof HTMLElement && origin.isContentEditable === true))
  )
}

/** Ctrl/Cmd+Z → undo; Ctrl/Cmd+Shift+Z or Ctrl+Y → redo. */
export const historyShortcut = (event: KeyboardEvent): 'redo' | 'undo' | null => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null
  }
  const key = event.key.toLowerCase()
  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo'
  }
  return key === 'y' && event.ctrlKey && !event.shiftKey ? 'redo' : null
}

/** Cmd/Ctrl+C → copy, Cmd/Ctrl+V → paste: a whole section. Shift or Alt leave them alone. */
export const clipboardShortcut = (event: KeyboardEvent): 'copy' | 'paste' | null => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
    return null
  }
  const key = event.key.toLowerCase()
  return key === 'c' ? 'copy' : key === 'v' ? 'paste' : null
}

/** Words are selected in `doc`: Cmd/Ctrl+C copies them as text, as it always does. */
export const hasTextSelection = (doc: Document): boolean => {
  const selection = doc.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim())
}

/**
 * What a key does while a field is typed on the page. Escape ends typing, keeping the text.
 * Enter ends it in a one-line field; in a multi-line one it is the line break the browser inserts,
 * and Cmd/Ctrl+Enter ends it. A key that belongs to an IME composition never ends anything.
 */
export const inlineKeyAction = (
  event: Pick<KeyboardEvent, 'ctrlKey' | 'isComposing' | 'key' | 'keyCode' | 'metaKey'>,
  multiline: boolean,
): 'end' | 'none' => {
  // Safari sends the Enter that commits a composition after compositionend, as keyCode 229
  if (event.isComposing || event.keyCode === 229) {
    return 'none'
  }
  if (event.key === 'Escape') {
    return 'end'
  }
  if (event.key === 'Enter') {
    return !multiline || event.metaKey || event.ctrlKey ? 'end' : 'none'
  }
  return 'none'
}

/** Pasted text as a field stores it: "\n" line endings, and in a one-line field spaces. */
export const plainPaste = (text: string, multiline: boolean): string => {
  const lines = text.replace(/\r\n?/g, '\n')
  return multiline ? lines : lines.replace(/\n/g, ' ')
}
