const FOCUSABLE_FIELD = 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [contenteditable="true"]'

/** How long the popover waits for its field to appear before it stops trying to focus it. */
export const FIELD_FOCUS_TIMEOUT_MS = 3000

/**
 * Focuses the popover's first field as soon as it can take focus, and returns a cleanup.
 * The field can arrive late: RenderFields mounts it after the popover, a rich text field
 * comes back from a server round trip, and the popover stays `visibility: hidden` (which
 * refuses focus) until it has been placed. So it tries now, then on every change inside the
 * popover, for up to `timeoutMs`. If focus moves anywhere outside the popover in the meantime,
 * the editor chose something else, and it stops without taking focus back.
 */
export const focusFieldWhenReady = (root: HTMLElement, timeoutMs = FIELD_FOCUS_TIMEOUT_MS): (() => void) => {
  const doc = root.ownerDocument
  const startedOn = doc.activeElement
  let done = false
  let observer: MutationObserver | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  const stop = (): void => {
    done = true
    observer?.disconnect()
    observer = null
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const attempt = (): void => {
    if (done) {
      return
    }
    const active = doc.activeElement
    if (active !== startedOn && !root.contains(active)) {
      stop()
      return
    }
    const field = root.querySelector<HTMLElement>(FOCUSABLE_FIELD)
    if (!field) {
      return
    }
    field.focus()
    if (doc.activeElement === field) {
      stop()
    }
  }

  attempt()
  if (!done) {
    observer = new MutationObserver(attempt)
    observer.observe(root, { attributes: true, childList: true, subtree: true })
    timer = setTimeout(stop, timeoutMs)
  }
  return stop
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

/**
 * A radio group is one Tab stop, as the browser makes it: its checked option, or its first when
 * none is checked. The arrows move within it.
 */
const oneStopPerRadioGroup = (items: HTMLElement[]): HTMLElement[] => {
  const stops = new Map<string, HTMLInputElement>()
  for (const item of items) {
    if (item instanceof HTMLInputElement && item.type === 'radio' && item.name) {
      const stop = stops.get(item.name)
      if (!stop || (item.checked && !stop.checked)) {
        stops.set(item.name, item)
      }
    }
  }
  return items.filter(
    (item) =>
      !(item instanceof HTMLInputElement && item.type === 'radio' && item.name) ||
      stops.get(item.name) === item,
  )
}

/**
 * Keeps Tab inside the popover: Tab and Shift+Tab step through its controls and wrap at
 * either end. It moves focus itself rather than leaving the steps in between to the browser,
 * because Safari and WebKit Tab between text fields only by default and would leave the popover.
 * Only keys pressed inside the popover count: a drawer one of its fields opens is a portal, so its
 * keys still bubble here through the React tree, and the drawer has its own trap. A Tab a field
 * has already handled is left to it.
 */
export const trapTab = (
  event: {
    defaultPrevented?: boolean
    key: string
    preventDefault: () => void
    shiftKey: boolean
    target: EventTarget | null
  },
  root: HTMLElement | null,
): void => {
  if (
    event.key !== 'Tab' ||
    event.defaultPrevented ||
    !root ||
    !root.contains(event.target as Node | null)
  ) {
    return
  }
  const items = oneStopPerRadioGroup(
    [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
      (item) => item.tabIndex >= 0 && item.getClientRects().length > 0,
    ),
  )
  if (items.length === 0) {
    return
  }
  event.preventDefault()
  const active = root.ownerDocument.activeElement
  const sameGroup = (item: HTMLElement): boolean =>
    active instanceof HTMLInputElement &&
    active.type === 'radio' &&
    Boolean(active.name) &&
    item instanceof HTMLInputElement &&
    item.name === active.name
  const at = items.findIndex((item) => item === active || item.contains(active) || sameGroup(item))
  const next =
    at === -1
      ? event.shiftKey
        ? items.length - 1
        : 0
      : (at + (event.shiftKey ? -1 : 1) + items.length) % items.length
  items[next]!.focus()
}
