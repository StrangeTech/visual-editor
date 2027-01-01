import { FIELD_FOCUS_TIMEOUT_MS } from '../../utils/popoverFocus'

const TEXT =
  'input[type="text"]:not([disabled]), input:not([type]):not([disabled]), input[type="email"]:not([disabled]), textarea:not([disabled]), [contenteditable="true"]'

/**
 * Focuses the first text field shown in `root`, and returns a cleanup (used after Add). A new row's
 * fields arrive over a moment and not in order (a row of two fields can draw after the field under
 * it), so until the editor presses a key or clicks, or `timeoutMs` passes, focus moves up to a text
 * field that turns up above the one it is on. The control that added the row (a picker card, an Add
 * button) goes meanwhile, leaving focus on nothing; focus anywhere outside `within` means the
 * editor chose something else, and it stops. So does focus going back to where it started once a
 * field has had it: after a paste made on the page that is the preview frame, whose clicks and keys
 * this document never hears.
 */
export const focusFirstTextWhenReady = (
  root: HTMLElement,
  /** Focus anywhere in here (the panel) is still on its way to the field. */
  within: HTMLElement = root,
  timeoutMs = FIELD_FOCUS_TIMEOUT_MS,
): (() => void) => {
  const doc = root.ownerDocument
  const startedOn = doc.activeElement
  let done = false
  let focused = false
  let observer: MutationObserver | null = null
  let timer: null | ReturnType<typeof setTimeout> = null

  const stop = (): void => {
    done = true
    observer?.disconnect()
    observer = null
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    doc.removeEventListener('keydown', stop, { capture: true })
    doc.removeEventListener('pointerdown', stop, { capture: true })
  }

  const attempt = (): void => {
    if (done) {
      return
    }
    const active = doc.activeElement
    const elsewhere =
      active !== null &&
      active !== doc.body &&
      (focused || active !== startedOn) &&
      active.isConnected &&
      !within.contains(active)
    if (elsewhere) {
      stop()
      return
    }
    const field = [...root.querySelectorAll<HTMLElement>(TEXT)].find(
      (candidate) => candidate.getClientRects().length > 0,
    )
    if (field && active !== field) {
      field.focus({ preventScroll: false })
      focused ||= doc.activeElement === field
    }
  }

  doc.addEventListener('keydown', stop, { capture: true })
  doc.addEventListener('pointerdown', stop, { capture: true })
  attempt()
  if (!done) {
    observer = new MutationObserver(attempt)
    observer.observe(root, { attributes: true, childList: true, subtree: true })
    timer = setTimeout(stop, timeoutMs)
  }
  return stop
}
