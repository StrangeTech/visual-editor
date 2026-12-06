import type { PendingOverlay } from '../overlay/indicators'
import type { PveMessagePayloads } from '../protocol'
import type { ScannedRegion } from '../scanner'
import type { DocAccess } from './docAccess'

import { PVE_OVERLAY_ATTR, PVE_RENDERED_EVENT } from '../attrs'

/** Never longer than this after the last keystroke: a refresh that never comes can't leave it on. */
export const PENDING_TIMEOUT_MS = 10_000
/**
 * A change shows as updating only once it has waited this long. A page that renders as the editor
 * types shows each change well inside it, so typing never draws the cue; a slow update (a
 * server render, a slow request) still does. The section ops' shimmer waits as long.
 */
export const SHOW_DELAY_MS = 300
/**
 * The page changed but doesn't show the typed text exactly (the site transforms it, or the
 * element holds more than the field): give a following refresh this long, then let go.
 */
const MISMATCH_GRACE_MS = 2500

type Entry = {
  grace: null | ReturnType<typeof setTimeout>
  reveal: null | ReturnType<typeof setTimeout>
  /** Drawn as updating. Once shown it stays until the change lands, so it never flickers. */
  shown: boolean
  /** When the oldest change still on its way was made; the cue shows once it is old enough. */
  since: number
  /** What the page showed when the editing started. */
  snapshot: string
  timeout: null | ReturnType<typeof setTimeout>
  /** Plain-text fields: the text of each change still on its way, oldest first. */
  waiting: { at: number; text: string }[]
}

export type PendingFields = {
  clear: () => void
  /** Re-checks every pending field against the page as it is now. */
  check: () => void
  isPending: (element: Element) => boolean
  mark: (fields: PveMessagePayloads['pending']['fields']) => void
}

// Asterisks colour words on this site's headings, and line breaks become <br>: compare the words
const normalise = (text: string): string => text.replace(/\*/g, '').replace(/\s+/g, '')

/** What the page shows for an element: its text and the addresses of its images and links. */
const signature = (element: Element): string => {
  const sources = [element, ...element.querySelectorAll('img, source, a')]
    .slice(0, 40)
    .map(
      (node) =>
        node.getAttribute('src') ?? node.getAttribute('srcset') ?? node.getAttribute('href') ?? '',
    )
  return `${element.textContent ?? ''}|${sources.join('|')}`
}

const isOverlayNode = (node: Node): boolean => {
  const element = node instanceof Element ? node : node.parentElement
  return element?.closest(`[${PVE_OVERLAY_ATTR}]`) != null
}

const now = (): number => performance.now()

/**
 * The "Updating" cue on edited content. The admin reports each field the editor changes; the
 * marked element nearest that path (the field itself, or the link, group or section holding it)
 * shows as updating while the change is on its way to the page, once it has waited
 * `SHOW_DELAY_MS`. A plain-text field has landed when the element shows the typed text; an
 * earlier keystroke's text lands that keystroke and the ones before it. Anything else has landed
 * when what the element shows changes, or when the page reports that it rendered the field's
 * section (`PVE_RENDERED_EVENT`), which also covers a change that changes nothing on the page.
 * Ten seconds after the last change it clears regardless.
 */
export const createPendingFields = ({
  access,
  getRegions,
  pending,
  refresh,
}: {
  access: Pick<DocAccess, 'matchesDoc'>
  getRegions: () => ScannedRegion[]
  pending: Pick<PendingOverlay, 'setFields'>
  /** Redraws the overlay, so tags step aside or come back. */
  refresh: () => void
}): PendingFields => {
  const entries = new Map<string, Entry>()
  let observer: MutationObserver | null = null
  let listening = false
  let scheduled = false

  /** The marked elements that show a path: the path's own field, else its nearest marked ancestor. */
  const elementsFor = (
    path: string,
  ): { elements: Element[]; exact: boolean; regionPath: string } | null => {
    const regions = getRegions().filter(
      (region) =>
        region.kind !== 'container' &&
        region.element.isConnected &&
        access.matchesDoc(region.scope),
    )
    for (let candidate = path; candidate; candidate = candidate.split('.').slice(0, -1).join('.')) {
      const elements = regions
        .filter((region) => region.path === candidate)
        .map((region) => region.element)
      if (elements.length > 0) {
        return {
          elements: [...new Set(elements)],
          exact: candidate === path,
          regionPath: candidate,
        }
      }
    }
    return null
  }

  const sync = (): void => {
    const marked = new Map<Element, string>()
    for (const [regionPath, entry] of entries) {
      if (!entry.shown) {
        continue
      }
      for (const element of elementsFor(regionPath)?.elements ?? []) {
        marked.set(element, regionPath)
      }
    }
    pending.setFields(marked)
    if (entries.size > 0) {
      watch()
    } else {
      unwatch()
    }
    refresh()
  }

  const drop = (regionPath: string): void => {
    const entry = entries.get(regionPath)
    if (!entry) {
      return
    }
    for (const timer of [entry.timeout, entry.grace, entry.reveal]) {
      if (timer !== null) {
        clearTimeout(timer)
      }
    }
    entries.delete(regionPath)
  }

  /** Shows the entry once its oldest waiting change is `SHOW_DELAY_MS` old. */
  const scheduleReveal = (regionPath: string, entry: Entry): void => {
    if (entry.shown || entry.reveal !== null) {
      return
    }
    entry.reveal = setTimeout(
      () => {
        entry.reveal = null
        if (entries.get(regionPath) !== entry) {
          return
        }
        if (now() - entry.since >= SHOW_DELAY_MS - 1) {
          entry.shown = true
          sync()
        } else {
          scheduleReveal(regionPath, entry)
        }
      },
      Math.max(0, entry.since + SHOW_DELAY_MS - now()),
    )
  }

  /** True when every change on its way has landed; otherwise steps past the ones that have. */
  const landed = (regionPath: string, entry: Entry): boolean => {
    const elements = elementsFor(regionPath)?.elements ?? []
    if (elements.length === 0) {
      return false
    }
    const changed = elements.some((element) => signature(element) !== entry.snapshot)
    if (entry.waiting.length === 0) {
      return changed
    }
    const shown = elements.map((element) => normalise(element.textContent ?? ''))
    const latest = normalise(entry.waiting.at(-1)!.text)
    // The newest text, alone, or inside an element that holds more than the field once it re-rendered
    if (
      shown.some((text) => text === latest || (changed && latest !== '' && text.includes(latest)))
    ) {
      return true
    }
    // An earlier keystroke's text: it and the ones before it have landed
    let reached = -1
    entry.waiting.forEach((change, i) => {
      if (shown.includes(normalise(change.text))) {
        reached = i
      }
    })
    if (reached >= 0) {
      entry.waiting.splice(0, reached + 1)
      entry.since = entry.waiting[0]!.at
      scheduleReveal(regionPath, entry)
      return false
    }
    if (entry.grace === null && changed) {
      entry.grace = setTimeout(() => {
        drop(regionPath)
        sync()
      }, MISMATCH_GRACE_MS)
    }
    return false
  }

  const check = (): void => {
    if (entries.size === 0) {
      return
    }
    for (const [regionPath, entry] of [...entries]) {
      if (landed(regionPath, entry)) {
        drop(regionPath)
      }
    }
    // Elements may have been replaced by the re-render: re-attach the boxes either way
    sync()
  }

  const scheduleCheck = (): void => {
    if (scheduled) {
      return
    }
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      check()
    })
  }

  /**
   * The page rendered a section: every change on its way to that section is taken as landed, as if
   * the render came from the editor's latest form. Plain text is left to the page's own text. A
   * render of an older answer can therefore clear a newer change's cue early; that is cosmetic,
   * since the newer render follows within the show delay or the cue never showed.
   */
  const onRendered = (event: Event): void => {
    const path = (event as CustomEvent<{ path?: unknown }>).detail?.path
    if (typeof path !== 'string') {
      return
    }
    let dropped = false
    for (const [regionPath, entry] of [...entries]) {
      // Plain text is checked against the page's own text, which is exact
      if (
        entry.waiting.length === 0 &&
        (regionPath === path || regionPath.startsWith(`${path}.`))
      ) {
        drop(regionPath)
        dropped = true
      }
    }
    if (dropped) {
      sync()
    }
  }

  // Text changes arrive as characterData mutations, which the region scanner doesn't watch; this
  // observer and the render listener run only while something is pending
  const watch = (): void => {
    if (!listening) {
      window.addEventListener(PVE_RENDERED_EVENT, onRendered)
      listening = true
    }
    if (observer || typeof MutationObserver === 'undefined') {
      return
    }
    observer = new MutationObserver((mutations) => {
      if (mutations.every((mutation) => isOverlayNode(mutation.target))) {
        return
      }
      scheduleCheck()
    })
    observer.observe(document.documentElement, {
      attributeFilter: ['src', 'srcset', 'href'],
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    })
  }

  const unwatch = (): void => {
    observer?.disconnect()
    observer = null
    if (listening) {
      window.removeEventListener(PVE_RENDERED_EVENT, onRendered)
      listening = false
    }
  }

  return {
    check,
    clear: () => {
      for (const regionPath of [...entries.keys()]) {
        drop(regionPath)
      }
      sync()
    },
    isPending: (element) => {
      for (const [regionPath, entry] of entries) {
        if (entry.shown && elementsFor(regionPath)?.elements.includes(element)) {
          return true
        }
      }
      return false
    },
    mark: (fields) => {
      const at = now()
      for (const field of fields.slice(0, 50)) {
        if (typeof field?.path !== 'string') {
          continue
        }
        const target = elementsFor(field.path)
        if (!target) {
          continue
        }
        const text = target.exact && typeof field.text === 'string' ? field.text : undefined
        // Typed back to what the page already shows: nothing is on its way
        if (
          text !== undefined &&
          target.elements.some(
            (element) => normalise(element.textContent ?? '') === normalise(text),
          )
        ) {
          drop(target.regionPath)
          continue
        }
        let entry = entries.get(target.regionPath)
        if (entry) {
          for (const timer of [entry.timeout, entry.grace]) {
            if (timer !== null) {
              clearTimeout(timer)
            }
          }
          entry.grace = null
        } else {
          entry = {
            grace: null,
            reveal: null,
            shown: false,
            since: at,
            snapshot: signature(target.elements[0]!),
            timeout: null,
            waiting: [],
          }
          entries.set(target.regionPath, entry)
        }
        if (text !== undefined) {
          if (entry.waiting.length === 0) {
            entry.since = at
          }
          entry.waiting.push({ at, text })
        }
        entry.timeout = setTimeout(() => {
          drop(target.regionPath)
          sync()
        }, PENDING_TIMEOUT_MS)
        scheduleReveal(target.regionPath, entry)
      }
      sync()
    },
  }
}
