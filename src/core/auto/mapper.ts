/*
 * Automatic markup: gives `data-pve-field` (and `data-pve-auto`) to the one element of the
 * page that shows each value of the edited document, so a page with no `edit.field` written by
 * hand is still clickable.
 *
 * Text: the smallest drawn element whose text equals a text or textarea value (whitespace
 * normalised), or the deepest container element whose text equals a rich text value (compared
 * without whitespace). A link's label marks the `<a>` it is in, for the link group. Images: the
 * `<img>` whose currentSrc, src or srcset names one of an upload's files (`/_next/image` unwrapped).
 * Rows: an `<EditableBlocks>` wrapper's element children, in order (rows.ts).
 *
 * It refuses rather than guesses: a value shown twice, an element that shows two values, and
 * anything inside or around a mark the site made by hand get no mark. Hand-marked fields are
 * never marked again. It looks only inside this document's `edit.scope` elements or, with none,
 * inside its `<EditableBlocks>` wrappers and the page's one `<article>`, so a page's values are
 * never matched to the header or footer.
 *
 * Adapted from payload-canvas (packages/payload-canvas/src/react/canvas/inline/mapper.ts at
 * 9e48fc7), MIT, Copyright (c) 2026 Eugene Lominos; see LICENSE. Canvas maps per block with the
 * block's own props; here the whole page is one pass, because a document's values are unique
 * across the page, not per section.
 */
import type { PveAutoRow, PveAutoText, PveAutoValues } from '../protocol'

import { PVE_ATTR, PVE_OVERLAY_ATTR } from '../attrs'
import { AUTO_ATTR, BLOCKS_ATTR } from './attrs'
import { compactText, normalizeText, partOfRichText, srcsetUrls, urlKey } from './candidates'
import { rowMarks } from './rows'

/** Stands for a part of the page that isn't this document's: an element around it never matches. */
const NESTED = '\u0000'
/** Elements whose text is not content. */
const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'NOSCRIPT',
  'svg',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'CANVAS',
])
/**
 * Rich text is edited in the admin, but a click on it should take the whole text, so the mark goes
 * on a container, never a paragraph or an inline element.
 */
const RICH_CONTAINERS = new Set([
  'DIV',
  'SECTION',
  'ARTICLE',
  'ASIDE',
  'MAIN',
  'BLOCKQUOTE',
  'FIGCAPTION',
  'TD',
])
/** A page with more elements than this under its roots gets no text marks. */
const MAX_ELEMENTS = 4000
/** A page whose DOM changes by itself (a ticker, a carousel) maps again at most this often, in ms. */
export const DOM_REMAP_MS = 1000

type TextKind = PveAutoText['kind']

/** What an automatic mark says, and what it was matched by. */
type Mark = { kind?: TextKind; path: string; row?: PveAutoRow; textKey?: string }

/** Automatic marks made by this page's mapper, and whether each added its own scope. */
const state = new WeakMap<Element, Mark & { addedScope: boolean }>()

const visibleByLayout = (element: Element): boolean => element.getClientRects().length > 0

const outermost = (elements: Element[]): Element[] =>
  [...new Set(elements)].filter(
    (el) => !elements.some((other) => other !== el && other.contains(el)),
  )

/** Keeps only the elements that contain no other element of the list (the smallest ones). */
const innermost = (elements: Element[]): Element[] =>
  elements.filter((el) => !elements.some((other) => other !== el && el.contains(other)))

const textKey = (kind: TextKind, text: string): string =>
  kind === 'rich' ? `rich:${compactText(text)}` : `text:${normalizeText(text)}`

const isOurs = (element: Element): boolean => element.hasAttribute(AUTO_ATTR)

/**
 * Where automatic markup looks: this document's own `edit.scope` elements; with none, its
 * `<EditableBlocks>` wrappers and the page's `<article>`: the one around a wrapper, or the only
 * outermost one.
 */
export function autoRoots(doc: Document, scope: string): Element[] {
  const scoped = [...doc.querySelectorAll(`[${PVE_ATTR.scope}]`)].filter(
    (el) => !isOurs(el) && el.getAttribute(PVE_ATTR.scope) === scope,
  )
  const byHand = scoped.filter((el) => !el.hasAttribute(BLOCKS_ATTR))
  if (byHand.length > 0) return outermost(byHand)
  // The page's article: the one around this document's blocks wrapper, else the only one. Articles
  // inside it (post cards in an archive) don't count.
  const articles = outermost([...doc.querySelectorAll('article')])
  const around = articles.filter((article) => scoped.some((wrapper) => article.contains(wrapper)))
  const page = around.length > 0 ? around : articles.length === 1 ? articles : []
  return outermost([...scoped, ...page])
}

/** The text of each element under a root (line breaks for `<br>`); parts that aren't this document's are NESTED. */
function elementTexts(root: Element, boundary: (el: Element) => boolean): Map<Element, string> {
  const texts = new Map<Element, string>()
  const walk = (el: Element): string => {
    let out = ''
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) out += (child as Text).data
      else if (child.nodeType === 1) {
        const element = child as Element
        if (element.tagName === 'BR') out += '\n'
        else if (SKIP_TAGS.has(element.tagName)) continue
        else if (boundary(element)) out += NESTED
        else out += walk(element)
      }
    }
    texts.set(el, out)
    return out
  }
  walk(root)
  return texts
}

/** Image URLs an `<img>` shows, most specific first: the file on screen, its src, then the rest. */
function imageUrlGroups(img: HTMLImageElement): string[][] {
  const rest = srcsetUrls(img.getAttribute('srcset') ?? '')
  if (img.parentElement?.tagName === 'PICTURE') {
    for (const source of img.parentElement.querySelectorAll('source')) {
      rest.push(...srcsetUrls(source.getAttribute('srcset') ?? ''))
    }
  }
  return [[img.currentSrc ?? ''], [img.getAttribute('src') ?? ''], rest]
}

const setAttr = (el: Element, name: string, value: string): void => {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}

const unmark = (el: Element): void => {
  const was = state.get(el)
  for (const name of [PVE_ATTR.field, PVE_ATTR.row, PVE_ATTR.blockType, AUTO_ATTR]) {
    if (el.hasAttribute(name)) el.removeAttribute(name)
  }
  if (was?.addedScope) el.removeAttribute(PVE_ATTR.scope)
  state.delete(el)
}

const apply = (el: Element, mark: Mark, scope: string): void => {
  setAttr(el, PVE_ATTR.field, mark.path)
  if (mark.row) {
    setAttr(el, PVE_ATTR.row, mark.row.id)
    if (mark.row.blockType) setAttr(el, PVE_ATTR.blockType, mark.row.blockType)
    else el.removeAttribute(PVE_ATTR.blockType)
  } else {
    for (const name of [PVE_ATTR.row, PVE_ATTR.blockType])
      if (el.hasAttribute(name)) el.removeAttribute(name)
  }
  setAttr(el, AUTO_ATTR, '')
  // The editor finds a mark's document through its nearest scope: give it one when nothing above has
  let addedScope = state.get(el)?.addedScope ?? false
  if (!el.parentElement?.closest(`[${PVE_ATTR.scope}]`)) {
    setAttr(el, PVE_ATTR.scope, scope)
    addedScope = true
  } else if (addedScope) {
    el.removeAttribute(PVE_ATTR.scope)
    addedScope = false
  }
  state.set(el, { ...mark, addedScope })
}

/** Takes off every automatic mark, and any scope it added. Hand marks stay as they are. */
export function clearAutoMarks(doc: Document): void {
  for (const el of doc.querySelectorAll(`[${AUTO_ATTR}]`)) unmark(el)
}

export type MapOptions = {
  /** Whether an element is drawn. Default: it has a layout box. `check`, with no layout, passes its own. */
  isVisible?: (element: Element) => boolean
}

export type MapResult = { images: number; rows: number; texts: number }

/** One pass: marks the page for `values`, and takes off automatic marks that no longer hold. */
export function mapAutoMarks(
  doc: Document,
  values: PveAutoValues,
  options: MapOptions = {},
): MapResult {
  const visible = options.isVisible ?? visibleByLayout
  const scope = values.scope
  const before = [...doc.querySelectorAll(`[${AUTO_ATTR}]`)]
  const roots = autoRoots(doc, scope)
  const result: MapResult = { images: 0, rows: 0, texts: 0 }
  if (roots.length === 0) {
    for (const el of before) unmark(el)
    return result
  }

  // Not this document's: the editor's own layer, and another document's scope inside the page
  const boundary = (el: Element): boolean =>
    el.hasAttribute(PVE_OVERLAY_ATTR) ||
    (el.hasAttribute(PVE_ATTR.scope) && !isOurs(el) && el.getAttribute(PVE_ATTR.scope) !== scope)

  const texts = new Map<Element, string>()
  for (const root of roots)
    for (const [el, text] of elementTexts(root, boundary)) texts.set(el, text)
  const own = [...texts.keys()]

  // Marks the site made: its fields, rows and containers. A blocks wrapper is ours to read.
  const hand = own.filter(
    (el) =>
      !isOurs(el) &&
      !el.hasAttribute(BLOCKS_ATTR) &&
      (el.hasAttribute(PVE_ATTR.field) || el.hasAttribute(PVE_ATTR.container)),
  )
  const handPaths = new Set(
    [...doc.querySelectorAll(`[${PVE_ATTR.field}]`)]
      .filter(
        (el) =>
          !isOurs(el) &&
          (own.includes(el) ||
            el.closest(`[${PVE_ATTR.scope}]`)?.getAttribute(PVE_ATTR.scope) === scope),
      )
      .map((el) => el.getAttribute(PVE_ATTR.field)),
  )
  const nearHand = (el: Element): boolean =>
    hand.some((mark) => mark.contains(el) || el.contains(mark))

  const chosen = new Map<Element, Mark>()

  // Rows: each wrapper's children, when they pair up with the form's rows
  for (const wrapper of own.filter((el) => el.hasAttribute(BLOCKS_ATTR))) {
    // Inside a hand mark, the site marks its own rows; around hand-marked fields, rows still go on
    if (
      wrapper.getAttribute(PVE_ATTR.scope) !== scope ||
      hand.some((mark) => mark.contains(wrapper))
    )
      continue
    for (const { element, row } of rowMarks(wrapper, values.rows)) {
      chosen.set(element, { path: row.path, row })
      result.rows++
    }
  }

  // Sections: once its rows are marked, a section's values are matched inside its own row and the
  // rest outside every row, as Canvas maps each block within its own element. Without marked rows
  // the whole page is one region.
  const sections = [...chosen].map(([element, mark]) => ({ element, path: mark.path }))
  const sectionOfPath = (path: string): string =>
    sections.find((section) => path.startsWith(`${section.path}.`))?.path ?? ''
  const sectionOfElement = (el: Element): string =>
    sections.find((section) => section.element.contains(el))?.path ?? ''
  const inSection = (section: string, key: string): string => `${section}\u0001${key}`

  // Texts. Two values with the same words in one region: an element with them could show either,
  // so neither counts.
  const candidates = values.texts.filter((text) => !handPaths.has(text.path))
  const regionKey = (text: PveAutoText): string =>
    inSection(sectionOfPath(text.path), textKey(text.kind, text.text))
  const counts = new Map<string, number>()
  for (const text of candidates) counts.set(regionKey(text), (counts.get(regionKey(text)) ?? 0) + 1)
  const plain = new Map<string, PveAutoText>()
  const rich = new Map<string, PveAutoText>()
  let longest = 0
  // Words that are part of a rich text in the same region may be that rich text's own
  const richIn = (section: string): string[] =>
    candidates
      .filter((t) => t.kind === 'rich' && sectionOfPath(t.path) === section)
      .map((t) => t.text)
  // Still matched, so an element they share with another value is refused, but never marked
  const richOwned = new Set(
    candidates.filter(
      (text) => text.kind !== 'rich' && partOfRichText(text.text, richIn(sectionOfPath(text.path))),
    ),
  )
  for (const text of candidates) {
    const key = regionKey(text)
    if (counts.get(key) !== 1) continue
    ;(text.kind === 'rich' ? rich : plain).set(key, text)
    longest = Math.max(longest, text.text.length)
  }
  const matches = new Map<PveAutoText, Element[]>()
  if ((plain.size > 0 || rich.size > 0) && own.length <= MAX_ELEMENTS) {
    for (const [el, raw] of texts) {
      if (raw.length === 0 || raw.length > longest * 4 + 256 || raw.includes(NESTED)) continue
      const section = sectionOfElement(el)
      const hits = [
        plain.get(inSection(section, textKey('line', raw))),
        rich.get(inSection(section, textKey('rich', raw))),
      ]
      for (const hit of hits) {
        if (!hit) continue
        const list = matches.get(hit) ?? []
        list.push(el)
        matches.set(hit, list)
      }
    }
  }
  const textPicks = new Map<Element, PveAutoText[]>()
  for (const [text, elements] of matches) {
    const allowed = elements.filter((el) => !nearHand(el))
    let picks: Element[]
    if (text.kind === 'rich') {
      picks = innermost(allowed.filter((el) => RICH_CONTAINERS.has(el.tagName)))
    } else if (text.kind === 'link') {
      const links = allowed
        .map((el) => el.closest('a'))
        .filter((a): a is HTMLAnchorElement => a !== null)
      picks = [...new Set(links)].filter(
        (a) => texts.has(a) && !nearHand(a) && sectionOfElement(a) === sectionOfPath(text.path),
      )
    } else {
      picks = innermost(allowed)
    }
    picks = picks.filter(visible)
    // The value shows twice (or in a hidden copy and a drawn one at once): do not guess
    if (picks.length !== 1) continue
    textPicks.set(picks[0]!, [...(textPicks.get(picks[0]!) ?? []), text])
  }
  for (const [el, list] of textPicks) {
    // An element that shows two values, or a row's own element: no field mark
    if (list.length !== 1 || chosen.has(el) || richOwned.has(list[0]!)) continue
    const text = list[0]!
    chosen.set(el, { kind: text.kind, path: text.path, textKey: textKey(text.kind, text.text) })
  }
  // A rich text's own content is the rich text's: a heading inside it with another value's words
  // (the SEO title and the hero's heading), or a link inside it with a link field's label, is not
  // that other value on the page
  const richMarks = [...chosen].filter(([, mark]) => mark.kind === 'rich').map(([el]) => el)
  const insideRich = (el: Element): boolean =>
    richMarks.some((rich) => rich !== el && rich.contains(el))
  for (const [el, mark] of [...chosen]) {
    if (mark.row) continue
    if (insideRich(el)) chosen.delete(el)
    else result.texts++
  }

  // An image two uploads share (the hero's image is often the SEO image too) goes to the upload
  // whose group already shows beside it: another of its group's marks shares a container with the
  // image below the page's root. Neither or both: do not guess.
  const depth = (el: Element): number => {
    let n = 0
    for (let node = el.parentElement; node; node = node.parentElement) n++
    return n
  }
  const commonAncestor = (a: Element, b: Element): Element | null => {
    for (let node: Element | null = a; node; node = node.parentElement)
      if (node.contains(b)) return node
    return null
  }
  const besideItsGroup = (img: Element, paths: string[]): string | undefined => {
    const scored = paths.map((path) => {
      const group = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : ''
      let best = -1
      if (group) {
        for (const [el, mark] of chosen) {
          if (mark.row || mark.path === path || !mark.path.startsWith(`${group}.`)) continue
          const shared = commonAncestor(img, el)
          if (shared && !roots.includes(shared) && roots.some((root) => root.contains(shared))) {
            best = Math.max(best, depth(shared))
          }
        }
      }
      return { best, path }
    })
    const top = Math.max(...scored.map((s) => s.best))
    const winners = scored.filter((s) => s.best === top)
    return top >= 0 && winners.length === 1 ? winners[0]!.path : undefined
  }

  // Images: the first URL group that names an upload decides; two uploads in one group, do not guess
  const byUrl = new Map<string, Set<string>>()
  for (const image of values.images) {
    if (handPaths.has(image.path)) continue
    for (const url of image.urls) {
      const key = urlKey(url, doc.baseURI)
      if (!key) continue
      const at = inSection(sectionOfPath(image.path), key)
      byUrl.set(at, (byUrl.get(at) ?? new Set()).add(image.path))
    }
  }
  if (byUrl.size > 0) {
    const shown = new Map<string, Element[]>()
    for (const el of own) {
      if (el.tagName !== 'IMG' || nearHand(el) || insideRich(el)) continue
      const section = sectionOfElement(el)
      for (const urls of imageUrlGroups(el as HTMLImageElement)) {
        const paths = new Set<string>()
        for (const url of urls) {
          const key = url ? urlKey(url, doc.baseURI) : null
          for (const path of (key && byUrl.get(inSection(section, key))) || []) paths.add(path)
        }
        if (paths.size === 0) continue
        const path = paths.size === 1 ? [...paths][0] : besideItsGroup(el, [...paths])
        if (path) shown.set(path, [...(shown.get(path) ?? []), el])
        break
      }
    }
    for (const [path, elements] of shown) {
      const drawn = elements.filter(visible)
      if (drawn.length !== 1 || chosen.has(drawn[0]!)) continue
      chosen.set(drawn[0]!, { path, textKey: undefined })
      result.images++
    }
  }

  // A mark the editor is typing into keeps its element while the page still shows the old words:
  // the page catches up after the save, and the mark mustn't flicker off in between
  const claimed = new Set([...chosen.values()].map((mark) => mark.path))
  const current = new Map(candidates.map((text) => [text.path, text]))
  for (const el of before) {
    const was = state.get(el)
    const now = was && current.get(was.path)
    if (!was || !now || !was.kind || !was.textKey || chosen.has(el) || claimed.has(was.path))
      continue
    if (!el.isConnected || !texts.has(el) || nearHand(el)) continue
    const shows = textKey(was.kind, texts.get(el)!)
    if (shows === was.textKey && textKey(now.kind, now.text) !== was.textKey) {
      chosen.set(el, was)
      claimed.add(was.path)
    }
  }

  for (const el of before) if (!chosen.has(el)) unmark(el)
  for (const [el, mark] of chosen) apply(el, mark, scope)
  return result
}

/** Pointer events the page's selection reads by their target. */
const POINTER_EVENTS = ['pointermove', 'mousedown', 'click', 'dblclick'] as const

/** Events this module dispatched itself, so they are never redirected again. */
const redirected = new WeakSet<Event>()

/**
 * An automatically marked image under the pointer when the event's target is a box holding it:
 * an image drawn behind the content around it (the website template's hero) never gets the
 * pointer itself. Canvas does the same with `imageTarget(x, y)`. Only when nothing marked holds
 * the target, so a field over the image keeps its clicks.
 */
const markedImageUnder = (target: EventTarget | null, x: number, y: number): Element | null => {
  if (
    !(target instanceof Element) ||
    target.closest(`[${PVE_ATTR.field}], [${PVE_OVERLAY_ATTR}]`)
  ) {
    return null
  }
  for (const img of target.querySelectorAll(`img[${AUTO_ATTR}]`)) {
    const box = img.getBoundingClientRect()
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return img
  }
  return null
}

const redirectToImage = (event: Event): void => {
  const pointer = event as MouseEvent
  // Alt lets a click through to the page; our own events go where they were sent
  if (redirected.has(event) || pointer.altKey) return
  const img = markedImageUnder(event.target, pointer.clientX, pointer.clientY)
  if (!img) return
  event.stopImmediatePropagation()
  if (event.type !== 'pointermove') event.preventDefault()
  const Kind =
    typeof PointerEvent !== 'undefined' && event instanceof PointerEvent ? PointerEvent : MouseEvent
  const copy = new Kind(event.type, pointer)
  redirected.add(copy)
  img.dispatchEvent(copy)
}

export type AutoMapper = {
  /** Takes off every automatic mark and stops watching the page. */
  stop: () => void
  /** Starts marking the page, now and whenever it changes. */
  start: () => void
  /** The document's values from the admin; maps the page again in the next frame. */
  setValues: (values: PveAutoValues) => void
}

/**
 * Keeps the page's automatic marks current while the editor is on: at once (next frame) when new
 * values arrive, and at most once a second when the page's DOM changes by itself.
 */
export function createAutoMapper(options: MapOptions & { doc?: Document } = {}): AutoMapper {
  const doc = options.doc ?? document
  let values: null | PveAutoValues = null
  let running = false
  let frame = 0
  let timer: null | ReturnType<typeof setTimeout> = null
  let lastRun = -Infinity
  let observer: MutationObserver | null = null

  const run = (): void => {
    frame = 0
    lastRun = performance.now()
    if (running && values) mapAutoMarks(doc, values, options)
  }
  const soon = (): void => {
    if (!frame) frame = requestAnimationFrame(run)
  }
  const throttled = (): void => {
    const wait = DOM_REMAP_MS - (performance.now() - lastRun)
    if (wait <= 0) soon()
    else if (timer === null) {
      timer = setTimeout(() => {
        timer = null
        soon()
      }, wait)
    }
  }

  return {
    setValues: (next) => {
      values = next
      if (running) soon()
    },
    start: () => {
      if (running) return
      running = true
      observer = new MutationObserver((records) => {
        const ours = records.every((record) => {
          const node = record.target
          const el = node.nodeType === 1 ? (node as Element) : node.parentElement
          return el?.closest(`[${PVE_OVERLAY_ATTR}]`) != null
        })
        if (!ours) throttled()
      })
      observer.observe(doc.body ?? doc.documentElement, {
        attributeFilter: ['src', 'srcset'],
        characterData: true,
        childList: true,
        subtree: true,
      })
      // Before the selection's own listeners on the document
      for (const type of POINTER_EVENTS)
        doc.defaultView?.addEventListener(type, redirectToImage, { capture: true })
      soon()
    },
    stop: () => {
      running = false
      for (const type of POINTER_EVENTS)
        doc.defaultView?.removeEventListener(type, redirectToImage, { capture: true })
      observer?.disconnect()
      observer = null
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      if (timer !== null) clearTimeout(timer)
      timer = null
      clearAutoMarks(doc)
    },
  }
}
