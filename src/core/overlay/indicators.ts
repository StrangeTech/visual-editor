import type { PveOverlayStrings } from '../protocol'
import type { dropIndicatorLine } from './dnd'

import { isValidDataPath, PVE_ATTR } from '../attrs'
import { iconElement } from '../icons'
import { DEFAULT_OVERLAY_STRINGS } from '../protocol'
import { placeTag } from './index'

/**
 * An element's box on the page. A `display: contents` element (the wrapper `<EditableBlocks>`
 * renders) has none of its own, so it is measured from its drawn children.
 */
export const boxOf = (element: Element): DOMRect => {
  const own = element.getBoundingClientRect()
  if (own.width > 0 || own.height > 0 || getComputedStyle(element).display !== 'contents') {
    return own
  }
  const boxes = [...element.children]
    .filter((child) => child.getClientRects().length > 0)
    .map((child) => boxOf(child))
  if (boxes.length === 0) {
    return own
  }
  const left = Math.min(...boxes.map((b) => b.left))
  const top = Math.min(...boxes.map((b) => b.top))
  const right = Math.max(...boxes.map((b) => b.right))
  const bottom = Math.max(...boxes.map((b) => b.bottom))
  return { bottom, height: bottom - top, left, right, top, width: right - left, x: left, y: top, toJSON: () => ({}) } as DOMRect
}

/** The drop-target line, in admin pixels. */
const LINE_THICKNESS = 3

/** The 3px drop-target line shown while dragging a row. */
export class DropIndicator {
  private getUnit: () => number = () => 1
  private line: HTMLDivElement | null = null

  hide(): void {
    if (this.line) {
      this.line.style.display = 'none'
    }
  }

  mount(layer: HTMLElement, getUnit?: () => number): void {
    if (this.line) {
      return
    }
    if (getUnit) {
      this.getUnit = getUnit
    }
    const line = layer.ownerDocument.createElement('div')
    line.setAttribute('data-pve-drop-indicator', '')
    layer.appendChild(line)
    this.line = line
  }

  show(target: NonNullable<ReturnType<typeof dropIndicatorLine>>): void {
    if (!this.line) {
      return
    }
    const thickness = LINE_THICKNESS * this.getUnit()
    this.line.style.display = 'block'
    this.line.style.borderRadius = `${thickness / 2}px`
    if (target.orientation === 'horizontal') {
      this.line.style.left = `${target.x - thickness / 2}px`
      this.line.style.top = `${target.y}px`
      this.line.style.width = `${thickness}px`
      this.line.style.height = `${target.length}px`
    } else {
      this.line.style.left = `${target.x}px`
      this.line.style.top = `${target.y - thickness / 2}px`
      this.line.style.width = `${target.length}px`
      this.line.style.height = `${thickness}px`
    }
  }

  unmount(): void {
    this.line?.remove()
    this.line = null
  }
}

type PendingEntry = {
  box: HTMLDivElement
  tag: HTMLDivElement
}

/**
 * "Updating": content whose change is on its way to the page. Section ops (a container whose
 * re-render hasn't landed) and edited fields (a value typed in the form that the page doesn't
 * show yet) draw the same thing: the accent outline with a slow sweep across it, and an
 * "Updating" tag where the field's own tag would be. Under reduced motion both stay still.
 * Boxes track their elements until cleared; nothing here touches the page's layout.
 */
export class PendingOverlay {
  private readonly containers = new Map<Element, PendingEntry>()
  private readonly fields = new Map<Element, PendingEntry & { path: string }>()
  private getUnit: () => number = () => 1
  private layer: HTMLElement | null = null
  private strings: PveOverlayStrings = DEFAULT_OVERLAY_STRINGS

  /** Any section op waiting for its re-render. */
  get active(): boolean {
    return this.containers.size > 0
  }

  /** A section op's container, until `clear()`. */
  add(container: Element): void {
    if (!this.layer || this.containers.has(container)) {
      return
    }
    const entry = this.createEntry()
    entry.box.setAttribute('data-pve-pending', '')
    this.containers.set(container, entry)
    this.refresh()
  }

  /** Clears the section-op boxes (the page re-rendered). Field boxes have their own life. */
  clear(): void {
    for (const entry of this.containers.values()) {
      entry.box.remove()
      entry.tag.remove()
    }
    this.containers.clear()
  }

  /** The Updating tags on screen, in page viewport pixels: what an Add section marker steps aside for. */
  tagBoxes(): { bottom: number; left: number; right: number; top: number }[] {
    return [...this.containers.values(), ...this.fields.values()]
      .filter(({ tag }) => tag.isConnected && tag.style.display !== 'none')
      .map(({ tag }) => {
        const box = tag.getBoundingClientRect()
        return { bottom: box.bottom, left: box.left, right: box.right, top: box.top }
      })
  }

  /** Whether an element is drawn as updating, so its own tag can step aside. */
  has(element: Element): boolean {
    return this.fields.has(element) || this.containers.has(element)
  }

  mount(layer: HTMLElement, getUnit?: () => number): void {
    this.layer = layer
    if (getUnit) {
      this.getUnit = getUnit
    }
  }

  refresh(): void {
    const unit = this.getUnit()
    for (const [element, entry] of [...this.containers, ...this.fields]) {
      if (!element.isConnected) {
        entry.box.style.display = 'none'
        entry.tag.style.display = 'none'
        continue
      }
      const rect = boxOf(element)
      entry.box.style.display = 'block'
      entry.box.style.left = `${rect.left}px`
      entry.box.style.top = `${rect.top}px`
      entry.box.style.width = `${rect.width}px`
      entry.box.style.height = `${Math.max(rect.height, 8)}px`
      entry.tag.style.display = 'flex'
      placeTag(entry.tag, rect, unit)
    }
    for (const [element, entry] of this.containers) {
      if (!element.isConnected) {
        entry.box.remove()
        entry.tag.remove()
        this.containers.delete(element)
      }
    }
  }

  /** The edited fields to draw as updating, keyed by the element each one marks. */
  setFields(fields: Map<Element, string>): void {
    for (const [element, entry] of this.fields) {
      if (fields.get(element) !== entry.path) {
        entry.box.remove()
        entry.tag.remove()
        this.fields.delete(element)
      }
    }
    if (!this.layer) {
      return
    }
    for (const [element, path] of fields) {
      if (this.fields.has(element)) {
        continue
      }
      const entry = this.createEntry()
      entry.box.setAttribute('data-pve-updating', path)
      entry.tag.setAttribute('data-pve-updating-tag', path)
      this.fields.set(element, { ...entry, path })
    }
    this.refresh()
  }

  setStrings(strings: PveOverlayStrings): void {
    this.strings = strings
    for (const entry of [...this.containers.values(), ...this.fields.values()]) {
      entry.tag.querySelector('.name')!.textContent = strings.updating
    }
  }

  unmount(): void {
    this.clear()
    this.setFields(new Map())
    this.layer = null
  }

  private createEntry(): PendingEntry {
    const doc = this.layer!.ownerDocument
    const box = doc.createElement('div')
    box.className = 'pending'
    const tag = doc.createElement('div')
    tag.className = 'tag pending-tag'
    tag.setAttribute('role', 'status')
    const dot = doc.createElement('i')
    dot.className = 'dot'
    const name = doc.createElement('span')
    name.className = 'name'
    name.textContent = this.strings.updating
    tag.append(dot, name)
    this.layer!.append(box, tag)
    return { box, tag }
  }
}

export type EmptyContainerItem = {
  element: Element
  key: string
  onAdd: () => void
  /** The list's form path, for its own words ("Add quote", "No quotes yet"). */
  path: string
}

/** What an empty list says, from the admin: its Add button and, for a list inside a section, a note. */
export type EmptyListLabels = Record<string, { add: string; empty?: string } | undefined>

const MIN_EMPTY_HEIGHT = 40

/** Room an empty list keeps while editing, so its note and button sit inside it: page pixels. */
const LIST_ROOM = '9rem'
/** An empty page keeps more: the document's own list, which is also its scope. */
const PAGE_ROOM = '22rem'

/**
 * Empty lists while editing: a dashed box over the list with the list's own Add ("Add
 * quote"), and for a list inside a section a note ("No quotes yet"). An empty list draws nothing, so
 * a stylesheet in the page's head, added in edit mode only, gives each one offered here some room;
 * public HTML never changes.
 */
export class EmptyContainerAffordances {
  private getUnit: () => number = () => 1
  private items = new Map<string, { box: HTMLDivElement; element: Element; path: string }>()
  private labels: EmptyListLabels = {}
  private layer: HTMLElement | null = null
  private strings: PveOverlayStrings = DEFAULT_OVERLAY_STRINGS
  private style: HTMLStyleElement | null = null
  private styleText = ''

  mount(layer: HTMLElement, getUnit?: () => number): void {
    this.layer = layer
    if (getUnit) {
      this.getUnit = getUnit
    }
  }

  refresh(): void {
    const unit = this.getUnit()
    for (const { box, element } of this.items.values()) {
      // No client rects = not rendered (display: none, e.g. a column hidden at
      // this breakpoint); its rect would be all zeros and pin the box top-left
      if (!element.isConnected || element.getClientRects().length === 0) {
        box.style.display = 'none'
        continue
      }
      const rect = element.getBoundingClientRect()
      box.style.display = 'flex'
      box.style.left = `${rect.left}px`
      box.style.top = `${rect.top}px`
      box.style.width = `${Math.max(rect.width, 160 * unit)}px`
      box.style.height = `${Math.max(rect.height, MIN_EMPTY_HEIGHT * unit)}px`
    }
  }

  /** Each list's words, by form path, from the admin's names. */
  setLabels(labels: EmptyListLabels): void {
    this.labels = labels
    for (const item of this.items.values()) {
      this.fill(item.box, item.path)
    }
  }

  setStrings(strings: PveOverlayStrings): void {
    this.strings = strings
    for (const item of this.items.values()) {
      this.fill(item.box, item.path)
    }
  }

  set(items: EmptyContainerItem[]): void {
    if (!this.layer) {
      return
    }
    const nextKeys = new Set(items.map((item) => item.key))
    for (const [key, item] of this.items) {
      if (!nextKeys.has(key)) {
        item.box.remove()
        this.items.delete(key)
      }
    }
    for (const item of items) {
      const existing = this.items.get(item.key)
      if (existing) {
        existing.element = item.element
        if (existing.path !== item.path) {
          existing.path = item.path
          this.fill(existing.box, item.path)
        }
        this.button(existing.box).onclick = (event) => {
          event.stopPropagation()
          item.onAdd()
        }
        continue
      }
      const box = this.render(item.key)
      this.fill(box, item.path)
      this.button(box).onclick = (event) => {
        event.stopPropagation()
        item.onAdd()
      }
      this.layer.appendChild(box)
      this.items.set(item.key, { box, element: item.element, path: item.path })
    }
    this.syncRoom()
    this.refresh()
  }

  unmount(): void {
    for (const item of this.items.values()) {
      item.box.remove()
    }
    this.items.clear()
    this.style?.remove()
    this.style = null
    this.styleText = ''
    this.layer = null
  }

  private button(box: HTMLElement): HTMLButtonElement {
    return box.querySelector('button')!
  }

  private fill(box: HTMLElement, path: string): void {
    const words = this.labels[path]
    const note = box.querySelector<HTMLElement>('.empty-note')!
    note.textContent = words?.empty ?? ''
    note.hidden = !words?.empty
    box.querySelector<HTMLElement>('.empty-label')!.textContent = words?.add ?? this.strings.addBlock
  }

  private render(key: string): HTMLDivElement {
    const doc = this.layer!.ownerDocument
    const box = doc.createElement('div')
    box.setAttribute('data-pve-empty', key)
    const inner = doc.createElement('div')
    inner.className = 'empty-inner'
    const note = doc.createElement('p')
    note.className = 'empty-note'
    const button = doc.createElement('button')
    button.type = 'button'
    button.setAttribute('data-pve-empty-add', key)
    const label = doc.createElement('span')
    label.className = 'empty-label'
    button.append(iconElement(doc, 'add'), label)
    inner.append(note, button)
    box.appendChild(inner)
    return box
  }

  /** Room for each list offered, in the page's head; rewritten only when the lists change. */
  private syncRoom(): void {
    const doc = this.layer?.ownerDocument
    if (!doc) {
      return
    }
    const rules = [...new Set(this.items.values())]
      .filter(({ path }) => isValidDataPath(path))
      .map(({ element, path }) => {
        const room = element.hasAttribute(PVE_ATTR.scope) ? PAGE_ROOM : LIST_ROOM
        return `[${PVE_ATTR.container}="${path}"]:empty{min-height:${room}}`
      })
    const text = [...new Set(rules)].join('\n')
    if (text === this.styleText) {
      return
    }
    this.styleText = text
    if (!this.style) {
      this.style = doc.createElement('style')
      this.style.setAttribute('data-pve-empty-lists', '')
      doc.head.appendChild(this.style)
    }
    this.style.textContent = text
  }
}
