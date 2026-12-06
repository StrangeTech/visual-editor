import type { PveOverlayStrings } from '../protocol'

import { iconElement } from '../icons'
import { DEFAULT_OVERLAY_STRINGS } from '../protocol'

/** A box on the page, in page viewport pixels. */
export type SeamBox = { bottom: number; left: number; right: number; top: number }

/** One gap between two sections, where a section can be added. */
export type SeamItem = {
  key: string
  /** The section above the gap, for the marker's name: "Add section after Selected projects". */
  name: string
  onAdd: () => void
  /** The marker took (true) or lost keyboard focus. */
  onFocus: (focused: boolean) => void
  /** Drawn: the gap is under the pointer, holds focus, or the admin's panel points at it. */
  shown: boolean
  /** A copied section is held: "Paste Testimonials" beside Add section, its block named. */
  paste?: { block: string; onPaste: () => void }
  /** The point it centres on, in page viewport pixels. */
  x: number
  y: number
}

/** Room between Add section and Paste beside it, in admin pixels. */
const PASTE_GAP = 6

type Size = { height: number; width: number }

/** A gap's marker, and its Paste while a copy is held. */
type SeamEntry = {
  button: HTMLButtonElement
  item: SeamItem
  paste?: { button: HTMLButtonElement; size?: Size }
  size?: Size
}

/** Unscaled size of a marker before it has been laid out. */
const DEFAULT_WIDTH = 120
const DEFAULT_HEIGHT = 26
/** Room kept between a marker and an Updating cue it steps aside for, in admin pixels. */
const CLEARANCE = 6

/** The gap whose line a point is within `reach` of, between its section edges. Page pixels. */
export const gapAt = (
  gaps: { key: string; left: number; right: number; y: number }[],
  point: null | { x: number; y: number },
  reach: number,
): null | string => {
  if (!point) {
    return null
  }
  let best: null | { distance: number; key: string } = null
  for (const gap of gaps) {
    const distance = Math.abs(point.y - gap.y)
    if (
      point.x >= gap.left &&
      point.x <= gap.right &&
      distance <= reach &&
      (!best || distance < best.distance)
    ) {
      best = { distance, key: gap.key }
    }
  }
  return best?.key ?? null
}

const overlaps = (a: SeamBox, b: SeamBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/**
 * The left edge of a gap's buttons, `width` wide together, centred on `x`. Stepped right of any
 * Updating cue in the way, or left of it when the right has no room, and kept inside the page: a
 * phone-width preview is narrow. Page pixels.
 */
export const placeSeam = ({
  clearance,
  height,
  obstacles,
  pageWidth,
  top,
  width,
  x,
}: {
  clearance: number
  height: number
  obstacles: SeamBox[]
  pageWidth: number
  top: number
  width: number
  x: number
}): number => {
  const min = clearance
  const max = Math.max(min, pageWidth - width - clearance)
  const clamp = (left: number): number => Math.min(max, Math.max(min, left))
  const box = (left: number): SeamBox => ({ bottom: top + height, left, right: left + width, top })
  let left = clamp(x - width / 2)
  for (const obstacle of [...obstacles].sort((a, b) => a.left - b.left)) {
    if (overlaps(box(left), obstacle)) {
      left = obstacle.right + clearance
    }
  }
  if (left > max) {
    left = clamp(x - width / 2)
    for (const obstacle of [...obstacles].sort((a, b) => b.right - a.right)) {
      if (overlaps(box(left), obstacle)) {
        left = obstacle.left - clearance - width
      }
    }
  }
  return clamp(left)
}

/**
 * The "Add section" markers between sections: one per gap, kept in the page so the keyboard
 * reaches each, drawn only for the gap the pointer is on, the one holding focus, or the one the
 * admin's panel points at. Admin-sized, so each scales by the unit. Buttons are reused by key, so
 * focus survives a scroll or a re-render. A drawn marker steps right of any Updating cue in its way.
 */
export class SectionSeams {
  private getObstacles: () => SeamBox[] = () => []
  private getUnit: () => number = () => 1
  private readonly items = new Map<string, SeamEntry>()
  private layer: HTMLElement | null = null
  private strings: PveOverlayStrings = DEFAULT_OVERLAY_STRINGS

  mount(layer: HTMLElement, getUnit?: () => number, getObstacles?: () => SeamBox[]): void {
    this.layer = layer
    if (getUnit) {
      this.getUnit = getUnit
    }
    if (getObstacles) {
      this.getObstacles = getObstacles
    }
  }

  set(items: SeamItem[]): void {
    if (!this.layer) {
      return
    }
    const wanted = new Set(items.map((item) => item.key))
    for (const [key, entry] of this.items) {
      if (!wanted.has(key)) {
        entry.button.remove()
        entry.paste?.button.remove()
        this.items.delete(key)
      }
    }
    const unit = this.getUnit()
    const viewport = this.layer.ownerDocument.defaultView?.innerHeight ?? Infinity
    const pageWidth = this.layer.ownerDocument.defaultView?.innerWidth ?? Infinity
    const obstacles = items.some((item) => item.shown) ? this.getObstacles() : []
    for (const item of items) {
      let entry = this.items.get(item.key)
      if (!entry) {
        const button = this.render()
        this.layer.appendChild(button)
        entry = { button, item }
        this.items.set(item.key, entry)
      }
      entry.item = item
      const { button } = entry
      const current = entry
      button.onclick = (event) => {
        event.stopPropagation()
        current.item.onAdd()
      }
      button.onfocus = () => current.item.onFocus(true)
      button.onblur = () => current.item.onFocus(false)
      const label = this.strings.addSectionAfter.replace('{{name}}', item.name)
      if (button.getAttribute('aria-label') !== label) {
        button.setAttribute('aria-label', label)
      }
      button.classList.toggle('idle', !item.shown)
      const paste = this.syncPaste(entry)
      if (item.y < 0 || item.y > viewport) {
        button.style.display = 'none'
        if (paste) {
          paste.button.style.display = 'none'
        }
        continue
      }
      button.style.display = 'flex'
      // The layout size, unscaled (the transform scales it about its top-left corner), measured
      // once per marker: every marker reads the same words, and reading it each pointer move
      // would force a layout each time
      if (!entry.size && button.offsetWidth > 0) {
        entry.size = { height: button.offsetHeight, width: button.offsetWidth }
      }
      const width = (entry.size?.width ?? DEFAULT_WIDTH) * unit
      const height = (entry.size?.height ?? DEFAULT_HEIGHT) * unit
      if (paste) {
        paste.button.style.display = 'flex'
        if (!paste.size && paste.button.offsetWidth > 0) {
          paste.size = { height: paste.button.offsetHeight, width: paste.button.offsetWidth }
        }
      }
      const pasteWidth = paste ? (paste.size?.width ?? DEFAULT_WIDTH) * unit : 0
      const top = item.y - height / 2
      // Add section and its Paste move as one
      const left = placeSeam({
        clearance: CLEARANCE * unit,
        height,
        obstacles: item.shown ? obstacles : [],
        pageWidth,
        top,
        width: paste ? width + PASTE_GAP * unit + pasteWidth : width,
        x: item.x,
      })
      button.style.left = `${left}px`
      button.style.top = `${top}px`
      if (paste) {
        const pasteHeight = (paste.size?.height ?? DEFAULT_HEIGHT) * unit
        paste.button.style.left = `${left + width + PASTE_GAP * unit}px`
        paste.button.style.top = `${item.y - pasteHeight / 2}px`
      }
    }
  }

  /**
   * The gap's Paste button while a copy is held, made, renamed or removed to match. It goes
   * straight after its Add section, so Tab reaches the two together.
   */
  private syncPaste(entry: SeamEntry): SeamEntry['paste'] {
    const { item } = entry
    if (!item.paste) {
      entry.paste?.button.remove()
      entry.paste = undefined
      return undefined
    }
    if (!entry.paste) {
      const doc = this.layer!.ownerDocument
      const button = doc.createElement('button')
      button.type = 'button'
      button.className = 'seam'
      button.setAttribute('data-pve-seam-paste', '')
      button.appendChild(iconElement(doc, 'paste'))
      button.append(doc.createTextNode(''))
      entry.button.after(button)
      entry.paste = { button }
    }
    const { button } = entry.paste
    // Functions, so a `$` in a block's or a section's name is put in as it is
    const { block } = item.paste
    const words = this.strings.pasteNamed.replace('{{block}}', () => block)
    const text = button.lastChild!
    if (text.textContent !== words) {
      text.textContent = words
      entry.paste.size = undefined
    }
    const label = this.strings.pasteNamedAfter
      .replace('{{name}}', () => item.name)
      .replace('{{block}}', () => block)
    if (button.getAttribute('aria-label') !== label) {
      button.setAttribute('aria-label', label)
    }
    button.onclick = (event) => {
      event.stopPropagation()
      entry.item.paste?.onPaste()
    }
    button.onfocus = () => entry.item.onFocus(true)
    button.onblur = () => entry.item.onFocus(false)
    button.classList.toggle('idle', !item.shown)
    return entry.paste
  }

  setStrings(strings: PveOverlayStrings): void {
    this.strings = strings
    for (const entry of this.items.values()) {
      entry.button.remove()
      entry.paste?.button.remove()
    }
    this.items.clear()
  }

  unmount(): void {
    for (const entry of this.items.values()) {
      entry.button.remove()
      entry.paste?.button.remove()
    }
    this.items.clear()
    this.layer = null
  }

  private render(): HTMLButtonElement {
    const doc = this.layer!.ownerDocument
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'seam'
    button.setAttribute('data-pve-seam', '')
    button.appendChild(iconElement(doc, 'add'))
    button.append(this.strings.addBlock)
    return button
  }
}
