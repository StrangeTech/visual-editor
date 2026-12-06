import { fieldElementId, focusFormField, isValidDataPath } from './formFocus'

/** Payload's collapsible rows and groups, closed: the field inside is mounted but hidden. */
const COLLAPSED = '.collapsible--collapsed'
const TOGGLE = ':scope > .collapsible__toggle-wrap .collapsible__toggle'
/** How long the field holds focus against the drawer's focus trap. */
const TRAP_WAIT_MS = 1500
/** Where the trap puts focus: the drawer's own close buttons. */
const TRAP_LANDING = '.pve-doc-drawer__close, .drawer__close'
const FIELD_INPUT = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"]'
/** Where typing goes in a group such as a link: its text, ahead of its choices. */
const TEXT_INPUT =
  'input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), textarea, [contenteditable="true"]'

const shown = (element: Element): boolean => element.getClientRects().length > 0

/** The control in a field that takes typing: the field itself, else its first shown text input. */
const typingTarget = (field: Element): HTMLElement | null => {
  if (field.matches(FIELD_INPUT)) {
    return field as HTMLElement
  }
  const wrapper = field.closest('.field-type') ?? field
  // Payload's own text inputs carry the field's id; a relationship's search box does not
  const candidates = [
    ...wrapper.querySelectorAll<HTMLElement>(`:is(${TEXT_INPUT})[id^="field-"]`),
    ...wrapper.querySelectorAll<HTMLElement>(TEXT_INPUT),
    ...wrapper.querySelectorAll<HTMLElement>(FIELD_INPUT),
  ]
  return candidates.find(shown) ?? null
}

/**
 * Opens a field inside a document drawer (a header or footer global): the drawer has its own
 * form, so its rows open the way an editor opens them, by their toggles, outermost first. Then the
 * field takes focus. Rows start collapsed in these globals (`initCollapsed`).
 */
export const revealDrawerField = async ({
  path,
  root,
  shouldContinue,
  timeoutMs = 5000,
}: {
  path: string
  root: () => HTMLElement | null
  shouldContinue?: () => boolean
  timeoutMs?: number
}): Promise<Element | null> => {
  if (!isValidDataPath(path)) {
    return null
  }
  const deadline = Date.now() + timeoutMs
  const opened = new Set<Element>()
  while (shouldContinue?.() !== false && Date.now() < deadline) {
    const scope = root()
    const id = fieldElementId(path)
    const element =
      scope?.querySelector(`#${CSS.escape(id)}`) ??
      scope?.querySelector(`[data-field-path="${path}"]`) ??
      scope?.querySelector(`[id^="${CSS.escape(id)}__"]`)
    if (element && scope) {
      const closed: Element[] = []
      for (let at = element.parentElement; at && at !== scope; at = at.parentElement) {
        if (at.matches(COLLAPSED) && !opened.has(at)) {
          closed.unshift(at)
        }
      }
      for (const collapsible of closed) {
        opened.add(collapsible)
        collapsible.querySelector<HTMLButtonElement>(TOGGLE)?.click()
      }
      const field = await focusFormField({
        doc: scope.ownerDocument,
        path,
        shouldContinue,
        timeoutMs: Math.max(0, deadline - Date.now()),
      })
      // The drawer's focus trap can move focus to its close button after the field took it, and a
      // just-opened row shows its input late, so hold focus on the input for a while. Take it back
      // only from places the editor didn't choose (the body, the preview, the trap's close button,
      // a control this code focused); any other control is the editor's choice, and this stops
      const doc = scope.ownerDocument
      const placed = new Set<Element>()
      if (field && doc.activeElement && field.contains(doc.activeElement)) {
        placed.add(doc.activeElement)
      }
      let holdUntil = deadline
      while (field && Date.now() < holdUntil && shouldContinue?.() !== false) {
        const input = typingTarget(field)
        if (input && holdUntil === deadline) {
          holdUntil = Math.min(deadline, Date.now() + TRAP_WAIT_MS)
        }
        const active = doc.activeElement
        if (input && active !== input) {
          const unchosen =
            !active ||
            active === doc.body ||
            active.tagName === 'IFRAME' ||
            active.matches(TRAP_LANDING) ||
            placed.has(active)
          if (!unchosen) {
            break
          }
          input.focus({ preventScroll: true })
          placed.add(input)
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      return field
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return null
}
