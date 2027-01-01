import { isValidDataPath } from '../../core/attrs'

/**
 * Admin-form DOM targeting for click-to-edit (verified on 3.85):
 * field inputs/wrappers carry `id="field-${path.replace(/\./g, '__')}"`;
 * Lexical rich-text wrappers carry `data-field-path="${path}"`. Row paths
 * (`layout.0`) have no own id — the first `field-layout__0__*` descendant
 * stands in.
 */

const FIELD_ID_PREFIX = 'field-'

// One check for data paths, shared with the page's stylesheets (core/attrs)
export { isValidDataPath }

/**
 * Whether the document's form holds a data path: a field, a group or a row that exists now. A path
 * from the page that names a row or field the form doesn't have is ignored, never opened.
 */
export const formHasPath = (fields: Record<string, unknown>, path: string): boolean =>
  isValidDataPath(path) &&
  Object.keys(fields).some((key) => key === path || key.startsWith(`${path}.`))

export const fieldElementId = (path: string): string => `${FIELD_ID_PREFIX}${path.replace(/\./g, '__')}`

export const findFieldElement = (doc: Document, path: string): Element | null => {
  if (!isValidDataPath(path)) {
    return null
  }
  return (
    doc.getElementById(fieldElementId(path)) ??
    doc.querySelector(`[data-field-path="${path}"]`) ??
    doc.querySelector(`[id^="${fieldElementId(path)}__"]`)
  )
}

/** Reverse of the id/attribute conventions above, walking up from a focused/hovered node. */
export const pathFromFormElement = (start: Element): null | string => {
  for (let element: Element | null = start; element; element = element.parentElement) {
    const attrPath = element.getAttribute('data-field-path')
    if (attrPath) {
      return attrPath
    }
    // Not `element.id`: a form holding an input named "id" answers that with the input
    const id = element.getAttribute('id')
    if (id?.startsWith(FIELD_ID_PREFIX)) {
      return id.slice(FIELD_ID_PREFIX.length).replace(/__/g, '.')
    }
  }
  return null
}

export type RowLike = {
  collapsed?: boolean
}

export type RowExpansion<R extends RowLike = RowLike> = {
  path: string
  updatedRows: R[]
}

/**
 * SET_ROW_COLLAPSED payloads that expand every collapsed ancestor row of a
 * data path (`layout.0.columns.1.heading` → rows `layout[0]`,
 * `layout.0.columns[1]`). Dispatching these does not touch collapse
 * preferences or form modified state — the expansion is transient by design.
 */
export const collectRowExpansions = <R extends RowLike>(
  fields: Record<string, { rows?: R[] } | undefined>,
  path: string,
): RowExpansion<R>[] => {
  const segments = path.split('.')
  const expansions: RowExpansion<R>[] = []
  for (let i = 1; i < segments.length; i++) {
    if (!/^\d+$/.test(segments[i]!)) {
      continue
    }
    const containerPath = segments.slice(0, i).join('.')
    const rowIndex = Number(segments[i])
    const rows = fields[containerPath]?.rows
    if (rows?.[rowIndex]?.collapsed) {
      expansions.push({
        path: containerPath,
        updatedRows: rows.map((row, index) => (index === rowIndex ? ({ ...row, collapsed: false } as R) : row)),
      })
    }
  }
  return expansions
}

/**
 * SET_ROW_COLLAPSED payloads that isolate a data path in the fields panel
 * ("show in layout"): in every ancestor container along the path, the path's
 * own row is expanded and all sibling rows collapse. Like the expansions
 * above, dispatching these is transient — no collapse preferences, no form
 * modified state.
 */
export const collectRowIsolation = <R extends RowLike>(
  fields: Record<string, { rows?: R[] } | undefined>,
  path: string,
): RowExpansion<R>[] => {
  const segments = path.split('.')
  const isolations: RowExpansion<R>[] = []
  for (let i = 1; i < segments.length; i++) {
    if (!/^\d+$/.test(segments[i]!)) {
      continue
    }
    const containerPath = segments.slice(0, i).join('.')
    const rowIndex = Number(segments[i])
    const rows = fields[containerPath]?.rows
    if (!rows?.length) {
      continue
    }
    if (rows.some((row, index) => Boolean(row.collapsed) !== (index !== rowIndex))) {
      isolations.push({
        path: containerPath,
        updatedRows: rows.map((row, index) => ({ ...row, collapsed: index !== rowIndex }) as R),
      })
    }
  }
  return isolations
}

const FOCUSABLE_SELECTOR = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"]'

// Collapsed rows keep their fields mounted behind aria-hidden + inline
// display:none (Payload's AnimateHeight) — detect that without layout access.
const isDisplayed = (element: Element): boolean => {
  for (let el: Element | null = element; el; el = el.parentElement) {
    if (el instanceof HTMLElement && el.style.display === 'none') {
      return false
    }
    if (el.getAttribute('aria-hidden') === 'true') {
      return false
    }
  }
  return true
}

export const flashFormField = (element: Element): void => {
  if (typeof element.animate !== 'function') {
    return
  }
  // Payload's native blue/success accent (rgb(21,135,186)); matches the site
  // overlay highlight in packages/core (overlay/theme.ts).
  element.animate(
    [
      { boxShadow: '0 0 0 2px rgba(21, 135, 186, 0.9), 0 0 0 6px rgba(21, 135, 186, 0.25)' },
      { boxShadow: '0 0 0 2px rgba(21, 135, 186, 0), 0 0 0 6px rgba(21, 135, 186, 0)' },
    ],
    { duration: 1200, easing: 'ease-out' },
  )
}

export type FocusFormFieldArgs = {
  doc?: Document
  path: string
  pollIntervalMs?: number
  /** Aborts the poll loop when it returns false (e.g. a newer select superseded this one). */
  shouldContinue?: () => boolean
  timeoutMs?: number
}

const scrollIntoView = (element: Element): void => {
  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

/**
 * A list or blocks row's own element: Payload ids it `<container with dashes>-row-<index>`. It
 * stands in for a row whose fields aren't rendered yet, because Payload renders them only once the
 * row is in view.
 */
const rowElement = (doc: Document, path: string): Element | null => {
  const segments = path.split('.')
  const index = segments.pop()!
  return /^\d+$/.test(index) && segments.length > 0
    ? doc.getElementById(`${segments.join('-')}-row-${index}`)
    : null
}

const inViewport = (element: Element): boolean => {
  const rect = element.getBoundingClientRect()
  const height = element.ownerDocument.defaultView?.innerHeight ?? 0
  return rect.bottom > 0 && rect.top < height
}

/** How long a field with nothing to focus must stay unchanged before it counts as fully drawn. */
const FIELD_SETTLE_MS = 300
/** How long a found field is kept in view while the rows above it finish rendering. */
const HOLD_IN_VIEW_MS = 1500
/** The editor taking over: from then on the form stays where they put it. */
const EDITOR_INPUT = ['keydown', 'pointerdown', 'touchstart', 'wheel'] as const

const scrollParent = (element: Element): Element => {
  for (let at = element.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at)
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) {
      return at
    }
  }
  return element.ownerDocument.scrollingElement ?? element.ownerDocument.documentElement
}

const inFullView = (element: Element): boolean => {
  const rect = element.getBoundingClientRect()
  const height = element.ownerDocument.defaultView?.innerHeight ?? 0
  return (rect.top >= 0 && rect.bottom <= height) || rect.height > height
}

let releaseHold: (() => void) | null = null

/**
 * Keeps a field just scrolled to in view for a moment. WebKit can render the field while the
 * form is still scrolling to its row; the rows above it then render as the scroll passes them and
 * push it out of view. Once the scroll has stopped, a field that isn't fully in view is aimed at
 * again, until the editor scrolls, clicks or types, a newer jump starts, or the moment is over.
 */
const holdInView = (element: Element, pollIntervalMs: number, shouldContinue?: () => boolean): void => {
  releaseHold?.()
  const doc = element.ownerDocument
  const container = scrollParent(element)
  const until = Date.now() + HOLD_IN_VIEW_MS
  let lastTop = container.scrollTop
  let timer: ReturnType<typeof setTimeout> | undefined
  const release = (): void => {
    clearTimeout(timer)
    for (const type of EDITOR_INPUT) {
      doc.removeEventListener(type, release, true)
    }
    if (releaseHold === release) {
      releaseHold = null
    }
  }
  const check = (): void => {
    if (!element.isConnected || Date.now() >= until || shouldContinue?.() === false) {
      release()
      return
    }
    const top = container.scrollTop
    if (top === lastTop && !inFullView(element)) {
      scrollIntoView(element)
    }
    lastTop = top
    timer = setTimeout(check, pollIntervalMs)
  }
  for (const type of EDITOR_INPUT) {
    doc.addEventListener(type, release, true)
  }
  releaseHold = release
  timer = setTimeout(check, pollIntervalMs)
}

/**
 * Scrolls the nearest ancestor that exists into view. Returns the row element it aimed at when no
 * field of the row is rendered yet, so the caller can aim again if fields rendering above it push
 * it off the screen; null otherwise, as one scroll is enough.
 */
const scrollToNearestAncestor = (doc: Document, path: string): Element | null => {
  const segments = path.split('.')
  for (let length = segments.length - 1; length > 0; length--) {
    const ancestorPath = segments.slice(0, length).join('.')
    const field = findFieldElement(doc, ancestorPath)
    const ancestor = field ?? rowElement(doc, ancestorPath)
    if (ancestor) {
      scrollIntoView(ancestor)
      return field ? null : ancestor
    }
  }
  return null
}

/**
 * Scroll/focus/flash the admin form field for a data path. Polls until the
 * target renders — ancestor rows may have just been expanded and Payload
 * lazy-renders off-screen rows, so scrolling the nearest existing ancestor
 * into view is part of making the target appear. A row with no field rendered
 * yet can be pushed off the screen by fields rendering above it on the way, so
 * a later poll aims at that row again if it isn't on the screen. The field
 * itself is then held in view for a moment (`holdInView`).
 */
export const focusFormField = async ({
  doc = document,
  path,
  pollIntervalMs = 100,
  shouldContinue,
  timeoutMs = 3000,
}: FocusFormFieldArgs): Promise<Element | null> => {
  const deadline = Date.now() + timeoutMs
  let aimed = false
  let unrenderedRow: Element | null = null
  let shown: Element | null = null
  let size = -1
  let changedAt = 0

  while (shouldContinue?.() !== false) {
    const element = findFieldElement(doc, path)
    if (element && isDisplayed(element)) {
      const wrapper = element.closest('.field-type') ?? element
      if (shown !== wrapper) {
        shown = wrapper
        scrollIntoView(wrapper)
        holdInView(wrapper, pollIntervalMs, shouldContinue)
      }
      const focusable = element.matches(FOCUSABLE_SELECTOR)
        ? element
        : (wrapper.querySelector(FOCUSABLE_SELECTOR) ?? undefined)
      if (focusable instanceof HTMLElement) {
        focusable.focus({ preventScroll: true })
        flashFormField(wrapper)
        return element
      }
      // Payload can draw a group's frame before its controls (a link group): nothing to
      // focus is only final once the field has stopped changing for a moment, as an empty upload does
      const now = wrapper.getElementsByTagName('*').length
      if (now !== size) {
        size = now
        changedAt = Date.now()
      }
      if (Date.now() - changedAt >= FIELD_SETTLE_MS || Date.now() >= deadline) {
        flashFormField(wrapper)
        return element
      }
    } else if (!aimed) {
      aimed = true
      unrenderedRow = scrollToNearestAncestor(doc, path)
    } else if (unrenderedRow?.isConnected && !inViewport(unrenderedRow)) {
      scrollIntoView(unrenderedRow)
    }
    if (Date.now() >= deadline) {
      return null
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
  }
  return null
}
