import type { SiteBridge } from '../bridge'
import type { PveInlineField, PveMessagePayloads, PveOverlayStrings } from '../protocol'
import type { ScannedRegion } from '../scanner'
import type { DocAccess } from './docAccess'

import { PVE_ATTR } from '../attrs'
import { inlineKeyAction, plainPaste } from '../keys'
import { placeTag } from '../overlay/index'
import { DEFAULT_OVERLAY_STRINGS } from '../protocol'
import { hidesMarks, sourceMarks, sourceOffset } from './sourceOffsets'

type Names = PveMessagePayloads['names']

/** Field kinds typed on the page: plain text, and a link's words. */
const TYPEABLE = new Set(['link', 'text', 'textarea'])

/** The page's own type styles the editor copies, so the source wraps where the page's words do. */
const COPIED = [
  'color',
  'direction',
  'font-family',
  'font-feature-settings',
  'font-kerning',
  'font-optical-sizing',
  'font-size',
  'font-size-adjust',
  'font-stretch',
  'font-style',
  'font-synthesis',
  'font-variant',
  'font-variation-settings',
  'font-weight',
  'hyphens',
  'letter-spacing',
  'line-height',
  'overflow-wrap',
  'tab-size',
  'text-align',
  'text-decoration-color',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-indent',
  'text-rendering',
  'text-shadow',
  'text-transform',
  'text-underline-offset',
  'text-underline-position',
  'text-wrap-style',
  'word-break',
  'word-spacing',
  '-webkit-font-smoothing',
]

/** What hides the page's own words under the editor, and holds its height to the editor's. */
const HIDDEN = {
  '-webkit-text-fill-color': 'transparent',
  'text-decoration-color': 'transparent',
} as const

const HIGHLIGHT_MARK = 'pve-inline-mark'
const HIGHLIGHT_EMPH = 'pve-inline-emph'

/** Room between the editor and its frame, in page pixels. */
const FRAME_PAD = 6
/** Gap between the frame and the chips under it, in admin pixels. */
const FOOT_GAP = 6

export type InlineText = {
  readonly active: boolean
  /** The admin's answer to a request: open the editor, or not. */
  answer: (payload: PveMessagePayloads['inline-field']) => void
  /** Whether the page may type this region: a plain-text field of this document, marked by hand. */
  canType: (region: ScannedRegion) => boolean
  /** Ends typing, keeping the text. */
  end: () => void
  /** A validation error for the field being typed, or none. */
  error: (payload: PveMessagePayloads['inline-error']) => void
  /** The field being typed, by its own path or the region it is typed in. */
  isTyping: (path: string) => boolean
  /** The element the editor is laid over: the overlay draws no box or tag of its own on it. */
  isTypingElement: (element: Element) => boolean
  mount: (layer: HTMLElement, getUnit: () => number) => void
  /** Follows scrolling, resizing and the page redrawing under the editor. */
  refresh: () => void
  /**
   * Asks the admin to type a region; `point` is where it was clicked, for the caret. `onRefused`
   * runs if the admin says no.
   */
  request: (
    region: ScannedRegion,
    point: null | { x: number; y: number },
    onRefused?: () => void,
  ) => void
  setStrings: (strings: PveOverlayStrings) => void
  unmount: () => void
}

export type InlineTextDeps = {
  access: Pick<DocAccess, 'isEditable' | 'isSwitchRegion' | 'matchesDoc'>
  bridge: Pick<SiteBridge, 'readOnly' | 'send'>
  getNames: () => Names
  getRegions: () => ScannedRegion[]
  /** Typing started or ended: the overlay redraws. */
  onChange?: () => void
}

type Session = {
  /** The element double-clicked, until the editor is laid over it. */
  anchor: Element
  before: string
  emph: null | string
  error: null | string
  field: PveInlineField
  /** Whether the page hides paired asterisks; null until the source has a pair to tell by. */
  hides: boolean | null
  /** The element the editor is laid over, and its inline styles before the editor touched them. */
  hidden: null | {
    element: HTMLElement
    /** Other fields marked inside it, which keep their words showing. */
    nested: { element: HTMLElement; saved: Map<string, [string, string]> }[]
    saved: Map<string, [string, string]>
  }
  inline: boolean
  regionPath: string
  ui: {
    breaks: HTMLElement[]
    counter: HTMLElement
    editor: HTMLDivElement
    errorChip: HTMLElement
    foot: HTMLElement
    frame: HTMLElement
    hint: HTMLElement
    root: HTMLElement
    tag: HTMLElement
  }
  value: string
}

/** Another field marked inside the one typed (a section label's number): its words are its own. */
const nestedFields = (element: Element): Element[] => [
  ...element.querySelectorAll(`[${PVE_ATTR.field}]`),
]

/**
 * The page's words in an element: its own text nodes, with a "\n" between block-level parts. Text
 * inside another marked field is that field's, and left out.
 */
export const styledWords = (
  element: Element,
): { nodes: { node: Text; start: number }[]; text: string } => {
  const doc = element.ownerDocument
  const nested = nestedFields(element)
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      nested.some((field) => field.contains(node))
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  const nodes: { node: Text; start: number }[] = []
  let text = ''
  let lastBlock: Element | null = null
  const blockOf = (node: Node): Element => {
    for (
      let parent = node.parentElement;
      parent && parent !== element;
      parent = parent.parentElement
    ) {
      // inline-block, inline-flex and the like sit on the line too
      const display = getComputedStyle(parent).display
      if (!display.startsWith('inline') && display !== 'contents' && display !== '') {
        return parent
      }
    }
    return element
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const block = blockOf(node)
    if (lastBlock && block !== lastBlock) {
      text += '\n'
    }
    lastBlock = block
    nodes.push({ node: node as Text, start: text.length })
    text += (node as Text).data
  }
  return { nodes, text }
}

/** The point in the page's words under a viewport point, when it falls in `element`. */
const styledPointAt = (element: Element, x: number, y: number): null | number => {
  const doc = element.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offset: number; offsetNode: Node } | null
    caretRangeFromPoint?: (x: number, y: number) => null | Range
  }
  let node: Node | undefined
  let offset = 0
  if (typeof doc.caretPositionFromPoint === 'function') {
    const position = doc.caretPositionFromPoint(x, y)
    node = position?.offsetNode
    offset = position?.offset ?? 0
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(x, y)
    node = range?.startContainer
    offset = range?.startOffset ?? 0
  }
  if (!node || !element.contains(node)) {
    return null
  }
  const hit = styledWords(element).nodes.find((entry) => entry.node === node)
  return hit ? hit.start + offset : null
}

/** The editor's value: its text, less the line the browser keeps after a final line break. */
const editorValue = (editor: HTMLElement): string => {
  let text = ''
  const walk = (node: Node): void => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += (child as Text).data
      } else if (child.nodeName === 'BR') {
        text += '\n'
      } else {
        walk(child)
      }
    }
  }
  walk(editor)
  return text.endsWith('\n') ? text.slice(0, -1) : text
}

/** What the editor holds for a value: a final line break needs a line after it to show. */
const editorText = (value: string): string => (value.endsWith('\n') ? `${value}\n` : value)

/** The text node and offset for an offset into the editor's text. */
const pointIn = (editor: HTMLElement, offset: number): { node: Node; offset: number } => {
  const walker = editor.ownerDocument.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  let seen = 0
  let last: null | Text = null
  for (let node = walker.nextNode() as null | Text; node; node = walker.nextNode() as null | Text) {
    if (offset <= seen + node.data.length) {
      return { node, offset: offset - seen }
    }
    seen += node.data.length
    last = node
  }
  return last ? { node: last, offset: last.data.length } : { node: editor, offset: 0 }
}

const rangeOf = (editor: HTMLElement, start: number, end: number): Range => {
  const range = editor.ownerDocument.createRange()
  const from = pointIn(editor, start)
  const to = pointIn(editor, end)
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  return range
}

const fill = (template: string, values: Record<string, number | string>): string =>
  template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  )

const px = (value: string): number => {
  const parsed = parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

type HighlightRegistry = {
  delete: (name: string) => void
  set: (name: string, value: unknown) => void
}

const highlights = (): HighlightRegistry | null => {
  const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS
  const Highlight = (globalThis as { Highlight?: unknown }).Highlight
  return css?.highlights && typeof Highlight === 'function' ? css.highlights : null
}

let sessionCount = 0

/**
 * Typing on the page. A double-click (or Enter on a field selected from the keyboard) on a
 * plain-text field asks the admin for it. The answer lays a plain-text editor over the field's
 * element, in the overlay's shadow root, with the element's type styles, so the source wraps where
 * the page's words do; the element's own words are hidden under it and its height held to the
 * editor's. The editor shows the source as stored: the asterisks that colour words and the line
 * ends show faintly (painted with the CSS Custom Highlight API, so the text stays plain), and the
 * coloured words keep their colour. Each change goes to the admin as the field's whole value; the
 * page redraws under the editor as it does for the panel. Escape, a click elsewhere, and Enter in a
 * one-line field (Cmd/Ctrl+Enter in a multi-line one) end it with the text kept.
 */
export const createInlineText = ({
  access,
  bridge,
  getNames,
  getRegions,
  onChange = () => {},
}: InlineTextDeps): InlineText => {
  let layer: HTMLElement | null = null
  let getUnit: () => number = () => 1
  let strings: PveOverlayStrings = DEFAULT_OVERLAY_STRINGS
  let requested: null | {
    element: Element
    onRefused?: () => void
    path: string
    styledOffset: null | number
    styledText: string
  } = null
  let session: null | Session = null
  let ending = false

  const canType = (region: ScannedRegion): boolean =>
    region.kind === 'field' &&
    !region.auto &&
    !bridge.readOnly &&
    access.matchesDoc(region.scope) &&
    !access.isSwitchRegion(region) &&
    access.isEditable(region) &&
    typeable(getNames().fields[region.path]?.type)

  // Until the admin's names are in (150 ms or more after its regions) a field's kind is unknown: the
  // page asks, and the admin answers or refuses, so a double-click or Enter in the first moments
  // after editing starts still types
  function typeable(type: string | undefined): boolean {
    return type === undefined || TYPEABLE.has(type)
  }

  /** The element showing the field now: the page may have drawn it again since. */
  const currentElement = (current: Element | null, regionPath: string): HTMLElement | null => {
    if (current?.isConnected && current instanceof HTMLElement) {
      return current
    }
    const region = getRegions().find(
      (candidate) =>
        candidate.kind === 'field' &&
        candidate.path === regionPath &&
        candidate.element.isConnected &&
        access.matchesDoc(candidate.scope),
    )
    return region?.element instanceof HTMLElement ? region.element : null
  }

  const restoreStyles = (element: HTMLElement, saved: Map<string, [string, string]>): void => {
    for (const [property, [value, priority]] of saved) {
      if (value) {
        element.style.setProperty(property, value, priority)
      } else {
        element.style.removeProperty(property)
      }
    }
  }

  const saveStyles = (element: HTMLElement, properties: string[]): Map<string, [string, string]> =>
    new Map(
      properties.map((property) => [
        property,
        [element.style.getPropertyValue(property), element.style.getPropertyPriority(property)],
      ]),
    )

  const restore = (hidden: Session['hidden']): void => {
    if (!hidden) {
      return
    }
    restoreStyles(hidden.element, hidden.saved)
    for (const nested of hidden.nested) {
      restoreStyles(nested.element, nested.saved)
    }
  }

  /** Writes a style only when it differs, so the page's mutation observers stay quiet. */
  const setStyle = (element: HTMLElement, property: string, value: string): void => {
    if (
      element.style.getPropertyValue(property) !== value ||
      element.style.getPropertyPriority(property) !== 'important'
    ) {
      element.style.setProperty(property, value, 'important')
    }
  }

  /**
   * The element's type onto the editor. Again on each refresh, so a size that follows the window
   * keeps up; by then the element's words are hidden, and what hides them is never copied.
   */
  const copyType = (s: Session, element: HTMLElement, hidden: boolean): CSSStyleDeclaration => {
    const computed = getComputedStyle(element)
    for (const property of COPIED) {
      if (!hidden || !(property in HIDDEN)) {
        s.ui.editor.style.setProperty(property, computed.getPropertyValue(property))
      }
    }
    s.inline = computed.display.startsWith('inline')
    s.ui.editor.classList.toggle('is-inline', s.inline)
    return computed
  }

  const copyStyles = (s: Session, element: HTMLElement): void => {
    const computed = copyType(s, element, false)
    // The coloured words' own colour, from the page: the first text in another colour than the field
    const own = computed.color
    s.emph = null
    for (const { node } of styledWords(element).nodes) {
      const color = node.parentElement ? getComputedStyle(node.parentElement).color : own
      if (color && color !== own) {
        s.emph = color
        break
      }
    }
    if (s.emph) {
      s.ui.editor.style.setProperty('--pve-inline-emph', s.emph)
    } else {
      s.ui.editor.style.removeProperty('--pve-inline-emph')
    }
  }

  /** Hides the element's words under the editor; a new element (the page redrew it) takes over. */
  const hide = (s: Session): HTMLElement | null => {
    const element = currentElement(s.hidden?.element ?? s.anchor, s.regionPath)
    if (!element) {
      return null
    }
    if (s.hidden?.element !== element) {
      if (s.hidden?.element.isConnected) {
        restore(s.hidden)
      }
      s.hidden = {
        element,
        nested: nestedFields(element)
          .filter((nested): nested is HTMLElement => nested instanceof HTMLElement)
          .map((nested) => ({ element: nested, saved: saveStyles(nested, Object.keys(HIDDEN)) })),
        saved: saveStyles(element, [...Object.keys(HIDDEN), 'min-height']),
      }
      copyStyles(s, element)
    }
    for (const [property, value] of Object.entries(HIDDEN)) {
      setStyle(element, property, value)
      // Another field inside it (a section label's number) keeps showing
      for (const nested of s.hidden.nested) {
        setStyle(nested.element, property, 'currentcolor')
      }
    }
    return element
  }

  const paintMarks = (s: Session): void => {
    const registry = highlights()
    if (!registry) {
      return
    }
    const HighlightClass = (
      globalThis as unknown as { Highlight: new (...ranges: Range[]) => unknown }
    ).Highlight
    const { marks, runs } = sourceMarks(s.value)
    if (s.hides !== true || marks.length === 0) {
      registry.delete(HIGHLIGHT_MARK)
      registry.delete(HIGHLIGHT_EMPH)
      return
    }
    const editor = s.ui.editor
    registry.set(
      HIGHLIGHT_MARK,
      new HighlightClass(...marks.map((mark) => rangeOf(editor, mark, mark + 1))),
    )
    registry.set(
      HIGHLIGHT_EMPH,
      new HighlightClass(...runs.map(([start, end]) => rangeOf(editor, start, end))),
    )
  }

  /** A ↵ at the end of each line that ends in a line break. */
  const placeBreaks = (s: Session): void => {
    const { breaks } = sourceMarks(s.value)
    const editor = s.ui.editor
    while (s.ui.breaks.length > breaks.length) {
      s.ui.breaks.pop()!.remove()
    }
    while (s.ui.breaks.length < breaks.length) {
      const mark = editor.ownerDocument.createElement('span')
      mark.className = 'inline-break'
      mark.setAttribute('data-pve-inline-break', '')
      mark.setAttribute('aria-hidden', 'true')
      mark.textContent = '↵'
      s.ui.root.appendChild(mark)
      s.ui.breaks.push(mark)
    }
    const fontSize = px(editor.style.getPropertyValue('font-size')) || 16
    const size = Math.max(10, fontSize * 0.3)
    breaks.forEach((offset, i) => {
      const mark = s.ui.breaks[i]!
      const range = rangeOf(
        editor,
        offset > 0 ? offset - 1 : offset,
        offset > 0 ? offset : offset + 1,
      )
      const rects = typeof range.getClientRects === 'function' ? [...range.getClientRects()] : []
      const rect = rects.at(-1)
      if (!rect) {
        mark.style.display = 'none'
        return
      }
      const lineEnd = offset > 0 && s.value[offset - 1] !== '\n' ? rect.right : rect.left
      mark.style.display = 'block'
      mark.style.fontSize = `${size}px`
      mark.style.left = `${lineEnd + size * 0.35}px`
      mark.style.top = `${rect.top + rect.height / 2 - size * 0.55}px`
    })
  }

  const syncCounter = (s: Session): void => {
    const max = s.field.max
    const counter = s.ui.counter
    if (!max) {
      counter.style.display = 'none'
      return
    }
    const length = s.value.length
    counter.style.display = ''
    counter.textContent =
      length > max
        ? fill(strings.inlineCounterOver, { length, max, over: length - max })
        : fill(strings.inlineCounter, { length, max })
    counter.classList.toggle('is-over', length > max)
  }

  const syncError = (s: Session): void => {
    const { editor, errorChip, frame } = s.ui
    errorChip.textContent = s.error ?? ''
    errorChip.style.display = s.error ? '' : 'none'
    editor.setAttribute('aria-invalid', s.error ? 'true' : 'false')
    frame.classList.toggle('is-invalid', Boolean(s.error))
    const described = [
      s.ui.hint.id,
      s.field.max ? s.ui.counter.id : '',
      s.error ? errorChip.id : '',
    ]
    editor.setAttribute('aria-describedby', described.filter(Boolean).join(' '))
  }

  /** Lays the editor over the element, and the frame, tag and chips around it. */
  const place = (s: Session): void => {
    const element = hide(s)
    const unit = getUnit()
    const editor = s.ui.editor
    if (element) {
      const computed = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      const left = px(computed.borderLeftWidth) + px(computed.paddingLeft)
      const right = px(computed.borderRightWidth) + px(computed.paddingRight)
      const top = px(computed.borderTopWidth) + px(computed.paddingTop)
      const bottom = px(computed.borderBottomWidth) + px(computed.paddingBottom)
      if (s.inline) {
        // A button's or a link's words: where the words are, one line, growing to the right
        const words = styledWords(element).nodes.filter(({ node }) => node.data.trim() !== '')
        const range = element.ownerDocument.createRange()
        const first = words[0]?.node
        const last = words.at(-1)?.node
        let box: DOMRect | null = null
        if (first && last && typeof range.getBoundingClientRect === 'function') {
          range.setStart(first, 0)
          range.setEnd(last, last.data.length)
          box = range.getBoundingClientRect()
        }
        const lineHeight = px(computed.lineHeight) || px(computed.fontSize) * 1.2
        const wordsLeft = box && box.width > 0 ? box.left : rect.left + left
        const middle = box && box.height > 0 ? box.top + box.height / 2 : rect.top + rect.height / 2
        editor.style.left = `${wordsLeft}px`
        editor.style.top = `${middle - lineHeight / 2}px`
        editor.style.removeProperty('width')
      } else {
        editor.style.left = `${rect.left + left}px`
        editor.style.top = `${rect.top + top}px`
        editor.style.width = `${Math.max(0, rect.width - left - right)}px`
        // Another field drawn first in the element (a section label's number): the source starts
        // where the field's own words do, and wraps from the element's edge as they do
        const first = s.hidden?.nested.length ? styledWords(element).nodes[0]?.node : undefined
        if (first && typeof element.ownerDocument.createRange().getClientRects === 'function') {
          const range = element.ownerDocument.createRange()
          range.selectNodeContents(first)
          const start = range.getClientRects()[0]
          const indent = start ? start.left - (rect.left + left) : 0
          editor.style.setProperty('text-indent', `${Math.max(0, indent)}px`)
        }
        // The element keeps the editor's height, so the page below moves as the source grows
        const height = editor.getBoundingClientRect().height
        const held = computed.boxSizing === 'border-box' ? height + top + bottom : height
        const current = px(element.style.getPropertyValue('min-height'))
        if (Math.abs(current - held) > 0.5) {
          element.style.setProperty('min-height', `${held}px`, 'important')
        }
      }
    }
    // The frame, its tag and the chips under it
    const box = editor.getBoundingClientRect()
    const frame = {
      bottom: box.bottom + FRAME_PAD,
      height: box.height + FRAME_PAD * 2,
      left: box.left - FRAME_PAD,
      right: box.right + FRAME_PAD,
      top: box.top - FRAME_PAD,
      width: box.width + FRAME_PAD * 2,
    }
    Object.assign(s.ui.frame.style, {
      height: `${frame.height}px`,
      left: `${frame.left}px`,
      top: `${frame.top}px`,
      width: `${frame.width}px`,
    })
    placeTag(s.ui.tag, frame as DOMRect, unit)
    s.ui.foot.style.left = `${frame.left}px`
    s.ui.foot.style.top = `${frame.bottom + FOOT_GAP * unit}px`
    s.ui.foot.style.width = `${frame.width / unit}px`
    placeBreaks(s)
  }

  const changed = (s: Session, value: string): void => {
    s.value = value
    if (s.hides === null && s.hidden?.element.isConnected) {
      s.hides = hidesMarks(styledWords(s.hidden.element).text, value)
    }
    bridge.send('inline-input', { path: s.field.path, value })
    syncCounter(s)
    paintMarks(s)
    place(s)
  }

  const onInput = (): void => {
    const s = session
    if (!s) {
      return
    }
    let value = editorValue(s.ui.editor)
    if (!s.field.multiline && value.includes('\n')) {
      // A drop or an IME can still bring a line break into a one-line field: as a space, in place
      const selection = s.ui.editor.ownerDocument.getSelection()
      const caret = selection?.focusNode ? caretOffset(s.ui.editor) : value.length
      value = plainPaste(value, false)
      s.ui.editor.textContent = value
      selection?.collapse(pointIn(s.ui.editor, caret).node, pointIn(s.ui.editor, caret).offset)
    }
    if (value !== s.value) {
      changed(s, value)
    }
  }

  /** The caret's offset in the editor's text. */
  const caretOffset = (editor: HTMLElement): number => {
    const selection = editor.ownerDocument.getSelection() as
      | (Selection & {
          getComposedRanges?: (options: { shadowRoots: ShadowRoot[] }) => StaticRange[]
        })
      | null
    const root = editor.getRootNode()
    const range =
      typeof selection?.getComposedRanges === 'function' && root instanceof ShadowRoot
        ? selection.getComposedRanges({ shadowRoots: [root] })[0]
        : selection?.rangeCount
          ? selection.getRangeAt(0)
          : undefined
    if (!range || !editor.contains(range.endContainer)) {
      return editorValue(editor).length
    }
    const walker = editor.ownerDocument.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    let seen = 0
    for (
      let node = walker.nextNode() as null | Text;
      node;
      node = walker.nextNode() as null | Text
    ) {
      if (node === range.endContainer) {
        return seen + range.endOffset
      }
      seen += node.data.length
    }
    return seen
  }

  const onPaste = (event: ClipboardEvent): void => {
    const s = session
    if (!s) {
      return
    }
    event.preventDefault()
    const text = plainPaste(event.clipboardData?.getData('text/plain') ?? '', s.field.multiline)
    if (!text) {
      return
    }
    // Through the editing commands, so the browser's own undo takes it back
    const inserted =
      typeof s.ui.editor.ownerDocument.execCommand === 'function' &&
      s.ui.editor.ownerDocument.execCommand('insertText', false, text)
    if (!inserted) {
      const at = caretOffset(s.ui.editor)
      const value = editorValue(s.ui.editor)
      s.ui.editor.textContent = editorText(value.slice(0, at) + text + value.slice(at))
      const caret = pointIn(s.ui.editor, at + text.length)
      s.ui.editor.ownerDocument.getSelection()?.collapse(caret.node, caret.offset)
      onInput()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const s = session
    if (!s) {
      return
    }
    // The page's own keys (arrows, history, Alt) are for the page, not for the field being typed
    event.stopPropagation()
    if (inlineKeyAction(event, s.field.multiline) === 'end') {
      event.preventDefault()
      end()
    }
  }

  const stopKey = (event: KeyboardEvent): void => event.stopPropagation()

  const onFocusOut = (): void => {
    if (!ending) {
      end()
    }
  }

  const build = (field: PveInlineField, regionPath: string): Session['ui'] => {
    const doc = layer!.ownerDocument
    const id = `pve-inline-${++sessionCount}`
    const root = doc.createElement('div')
    root.className = 'inline'
    root.setAttribute('data-pve-inline', '')

    const frame = doc.createElement('div')
    frame.className = 'inline-frame'
    frame.setAttribute('data-pve-inline-frame', '')

    const tag = doc.createElement('div')
    tag.className = 'tag inline-tag'
    tag.setAttribute('data-pve-inline-tag', '')
    tag.setAttribute('aria-hidden', 'true')
    const name = doc.createElement('span')
    name.className = 'name'
    name.textContent = getNames().fields[regionPath]?.label ?? field.label
    const state = doc.createElement('span')
    state.className = 'state'
    state.textContent = `· ${strings.inlineTyping}`
    tag.append(name, state)

    const editor = doc.createElement('div')
    editor.className = 'inline-editor'
    editor.id = `${id}-editor`
    editor.setAttribute('data-pve-inline-editor', '')
    editor.setAttribute('contenteditable', 'plaintext-only')
    editor.setAttribute('role', 'textbox')
    editor.setAttribute('aria-multiline', String(field.multiline))
    editor.setAttribute('aria-label', field.label)
    editor.setAttribute('spellcheck', 'true')
    if (field.required) {
      editor.setAttribute('aria-required', 'true')
    }
    editor.textContent = editorText(field.value)

    const foot = doc.createElement('div')
    foot.className = 'inline-foot'
    const hint = doc.createElement('span')
    hint.className = 'inline-chip'
    hint.id = `${id}-hint`
    hint.setAttribute('data-pve-inline-hint', '')
    const kbd = (text: string): HTMLElement => {
      const element = doc.createElement('kbd')
      element.textContent = text
      return element
    }
    if (field.multiline) {
      const dot = doc.createElement('span')
      dot.className = 'dot'
      dot.textContent = '·'
      hint.append(
        kbd('Enter'),
        ` ${strings.inlineNewLine} `,
        dot,
        ' ',
        kbd('Esc'),
        ` ${strings.inlineDone}`,
      )
    } else {
      hint.append(kbd('Enter'), ` ${strings.inlineDone}`)
    }
    const errorChip = doc.createElement('span')
    errorChip.className = 'inline-chip inline-error'
    errorChip.id = `${id}-error`
    errorChip.setAttribute('data-pve-inline-error', '')
    errorChip.setAttribute('role', 'alert')
    const counter = doc.createElement('span')
    counter.className = 'inline-chip inline-counter'
    counter.id = `${id}-counter`
    counter.setAttribute('data-pve-inline-counter', '')
    const left = doc.createElement('span')
    left.className = 'inline-foot-start'
    left.append(hint, errorChip)
    foot.append(left, counter)

    root.append(frame, tag, foot)
    layer!.appendChild(root)
    // The editor sits straight in the shadow root, not inside the layer: Chromium inserts a pasted
    // line break as a new <div> in an editing host whose parent is an element, and as "\n" in one
    // whose parent is the root. It takes the layer's theme with it for its marks.
    const layerStyle = getComputedStyle(layer!)
    for (const property of ['--pve-accent', '--pve-font-ui']) {
      editor.style.setProperty(property, layerStyle.getPropertyValue(property))
    }
    const shadow = layer!.getRootNode()
    ;(shadow instanceof ShadowRoot ? shadow : layer!).appendChild(editor)
    return { breaks: [], counter, editor, errorChip, foot, frame, hint, root, tag }
  }

  const end = (): void => {
    // An answer still on its way opens nothing once typing is ended or cancelled
    requested = null
    const s = session
    if (!s || ending) {
      return
    }
    ending = true
    session = null
    const { editor } = s.ui
    editor.removeEventListener('input', onInput)
    editor.removeEventListener('paste', onPaste)
    editor.removeEventListener('keydown', onKeyDown)
    editor.removeEventListener('keyup', stopKey)
    editor.removeEventListener('focusout', onFocusOut)
    editor.ownerDocument.defaultView?.removeEventListener('blur', onFocusOut)
    s.ui.root.remove()
    editor.remove()
    restore(s.hidden)
    const registry = highlights()
    registry?.delete(HIGHLIGHT_MARK)
    registry?.delete(HIGHLIGHT_EMPH)
    ending = false
    bridge.send('inline-end', { after: s.value, before: s.before, path: s.field.path })
    onChange()
  }

  const open = (field: PveInlineField, request: NonNullable<typeof requested>): void => {
    if (!layer) {
      return
    }
    end()
    const ui = build(field, request.path)
    const s: Session = {
      anchor: request.element,
      before: field.value,
      emph: null,
      error: null,
      field,
      hides: null,
      hidden: null,
      inline: false,
      regionPath: request.path,
      ui,
      value: field.value,
    }
    session = s
    if (!hide(s)) {
      // The field left the page while the admin answered
      end()
      return
    }
    s.hides = hidesMarks(request.styledText, field.value)
    syncCounter(s)
    syncError(s)
    paintMarks(s)
    place(s)
    const { editor } = ui
    editor.addEventListener('input', onInput)
    editor.addEventListener('paste', onPaste)
    editor.addEventListener('keydown', onKeyDown)
    editor.addEventListener('keyup', stopKey)
    editor.focus({ preventScroll: true })
    // The caret where the editor clicked, else at the end
    const offset =
      request.styledOffset === null
        ? field.value.length
        : sourceOffset(request.styledText, request.styledOffset, field.value)
    const caret = pointIn(editor, offset)
    // WebKit ignores addRange() for a range inside a shadow root; collapse() works in both
    editor.ownerDocument.getSelection()?.collapse(caret.node, caret.offset)
    // Listened for once focus is in: a click elsewhere, or the admin taking focus, ends typing
    editor.addEventListener('focusout', onFocusOut)
    editor.ownerDocument.defaultView?.addEventListener('blur', onFocusOut)
    onChange()
  }

  return {
    get active() {
      return session !== null
    },
    answer: (payload) => {
      const request = requested
      // The field asked about, or a link's words, which the admin answers with
      if (
        !request ||
        (payload.path !== request.path && payload.path !== `${request.path}.label`)
      ) {
        return
      }
      requested = null
      if ('refused' in payload) {
        request.onRefused?.()
        return
      }
      open(payload, request)
    },
    canType,
    end,
    error: (payload) => {
      if (session && payload.path === session.field.path) {
        session.error = payload.message
        syncError(session)
      }
    },
    isTyping: (path) =>
      session !== null && (path === session.field.path || path === session.regionPath),
    isTypingElement: (element) => session?.hidden?.element === element,
    mount: (target, unit) => {
      layer = target
      getUnit = unit
    },
    refresh: () => {
      if (session) {
        if (session.hidden?.element.isConnected) {
          copyType(session, session.hidden.element, true)
        }
        place(session)
      }
    },
    request: (region, point, onRefused) => {
      if (!canType(region)) {
        return
      }
      // The admin closes the field being typed before the next one starts, whatever focus did
      end()
      const { text } = styledWords(region.element)
      requested = {
        element: region.element,
        onRefused,
        path: region.path,
        styledOffset: point ? styledPointAt(region.element, point.x, point.y) : null,
        styledText: text,
      }
      bridge.send('inline-start', { path: region.path })
    },
    setStrings: (next) => {
      strings = next
    },
    unmount: () => {
      end()
      layer = null
    },
  }
}
