import type { IconName } from '../icons'
import type { PveTheme } from '../protocol'

import { PVE_OVERLAY_ATTR as LAYER_ATTR } from '../attrs'
import { iconElement } from '../icons'
import { applyScale, applyTheme, installOverlayStyles, loadThemeFonts, unitFor } from './theme'

/** A tag's height in admin pixels; on the page it is this times the unit. */
export const TAG_HEIGHT = 24
const FLASH_MS = 1200

export type OverlayHoverTarget = {
  element: Element
  /** The tag's icon; fields only. */
  icon?: IconName
  /** A whole section: drawn as the selection, named by the section tag rather than a field tag. */
  kind?: 'field' | 'section'
  label: string
}

type Tag = { icon: IconName | null; name: HTMLSpanElement; root: HTMLDivElement }

const makeTag = (doc: Document, attr: string): Tag => {
  const root = doc.createElement('div')
  root.className = 'tag'
  root.setAttribute(attr, '')
  const name = doc.createElement('span')
  name.className = 'name'
  root.appendChild(name)
  return { icon: null, name, root }
}

const setTagContent = (tag: Tag, label: string, icon: IconName | undefined): void => {
  tag.name.textContent = label
  const wanted = icon ?? null
  if (tag.icon === wanted) {
    return
  }
  tag.root.querySelector('svg')?.remove()
  if (wanted) {
    tag.root.insertBefore(iconElement(tag.root.ownerDocument, wanted), tag.name)
  }
  tag.icon = wanted
}

/** Places a tag on an element's top-left corner: above it, or just inside when there's no room. */
export const placeTag = (tag: HTMLElement, rect: DOMRect, unit: number): void => {
  const above = rect.top - TAG_HEIGHT * unit
  tag.style.left = `${Math.max(0, rect.left)}px`
  if (above >= 0) {
    tag.style.top = `${above}px`
    tag.classList.remove('inside')
  } else {
    tag.style.top = `${Math.max(0, rect.top)}px`
    tag.classList.add('inside')
  }
}

const placeBox = (box: HTMLElement, rect: DOMRect): void => {
  box.style.display = 'block'
  box.style.left = `${rect.left}px`
  box.style.top = `${rect.top}px`
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
}

// The host is the one overlay element in the site's DOM, so it is the one
// site CSS can reach (`div { display: none !important }`, `* { … }`): inline
// `!important` on what keeps it shown beats every site stylesheet, and
// `all: initial` stops typography and the like from being inherited into the
// shadow tree. Not `all: initial !important`: that would also lock letter,
// word and line spacing, which a reader's own text-spacing styles must be able
// to change (WCAG 1.4.12; WebKit reports it).
const SHOWN =
  'opacity:1 !important;visibility:visible !important;transform:none !important;' +
  'filter:none !important;clip-path:none !important;'
const HOST_CSS =
  'all:initial;display:block !important;position:fixed !important;inset:0 !important;' +
  `pointer-events:none !important;z-index:2147483000 !important;${SHOWN}`

// Extra page under the admin's floating dock, so the last of the page can scroll clear of it.
const SPACER_CSS = `all:initial;display:block !important;width:1px !important;pointer-events:none !important;${SHOWN}`

/**
 * Single fixed, pointer-events:none layer appended to <body>, inside an open
 * shadow root so site CSS cannot restyle it (site selectors stop at the
 * shadow boundary). Site CSS is never mutated; chips re-enable pointer events
 * locally. The layer is position:fixed so getBoundingClientRect viewport
 * coords map 1:1 — no scroll offset math. Everything it draws is sized in
 * admin pixels: the admin sends its preview scale and the layer divides by it.
 */
export class OverlayRenderer {
  private box: HTMLDivElement | null = null
  private flashBox: HTMLDivElement | null = null
  private flashTarget: Element | null = null
  private flashTimer: null | ReturnType<typeof setTimeout> = null
  private host: HTMLDivElement | null = null
  private hoverTarget: OverlayHoverTarget | null = null
  private isPending: (element: Element) => boolean = () => false
  private isTyping: (element: Element) => boolean = () => false
  private label: null | Tag = null
  private layer: HTMLDivElement | null = null
  private lockedBox: HTMLDivElement | null = null
  private lockedLabel: null | Tag = null
  private lockedResizeObserver: null | ResizeObserver = null
  private lockedTarget: OverlayHoverTarget | null = null
  private rafId: null | number = null
  private readonly refreshHooks = new Set<() => void>()
  private resizeObserver: null | ResizeObserver = null
  // The page's own height changes (images landing, a re-render) move everything without a scroll
  private pageObserver: null | ResizeObserver = null
  private scale = 1
  private spacer: HTMLDivElement | null = null
  private spacerHeight = 0
  private theme: PveTheme | undefined
  private unloadFonts: () => void = () => {}

  private readonly scheduleRefresh = (): void => {
    if (this.rafId !== null) {
      return
    }
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null
      this.refresh()
    })
  }

  get mounted(): boolean {
    return this.layer !== null
  }

  /** The overlay layer element — sub-views (chips, indicators) append here. */
  get layerElement(): HTMLElement | null {
    return this.layer
  }

  /** One page pixel in admin pixels, inverted: what admin-sized chrome multiplies by. */
  get unit(): number {
    return unitFor(this.scale)
  }

  /** Runs on every refresh (scroll/resize/hover changes) while mounted. */
  addRefreshHook(hook: () => void): () => void {
    this.refreshHooks.add(hook)
    return () => {
      this.refreshHooks.delete(hook)
    }
  }

  /**
   * Whether a node belongs to the overlay's own UI (chips, buttons, …).
   * Listeners outside the shadow tree see its events retargeted to the host.
   */
  layerContains(node: unknown): boolean {
    return (
      node instanceof Node &&
      this.host !== null &&
      (node === this.host || this.layer?.contains(node) === true)
    )
  }

  mount(doc: Document = document): void {
    if (this.layer) {
      return
    }
    const host = doc.createElement('div')
    host.setAttribute(LAYER_ATTR, '')
    host.style.cssText = HOST_CSS
    const root = host.attachShadow({ mode: 'open' })
    installOverlayStyles(root)
    const layer = doc.createElement('div')
    layer.className = 'layer'
    root.appendChild(layer)

    const box = doc.createElement('div')
    box.className = 'box'
    box.setAttribute('data-pve-hover-box', '')
    layer.appendChild(box)

    const lockedBox = doc.createElement('div')
    lockedBox.className = 'box'
    lockedBox.setAttribute('data-pve-locked-box', '')
    layer.appendChild(lockedBox)

    const flashBox = doc.createElement('div')
    flashBox.className = 'box'
    flashBox.setAttribute('data-pve-flash-box', '')
    layer.appendChild(flashBox)

    const label = makeTag(doc, 'data-pve-hover-label')
    label.root.classList.add('hover')
    layer.appendChild(label.root)

    const lockedLabel = makeTag(doc, 'data-pve-locked-label')
    layer.appendChild(lockedLabel.root)

    doc.body.appendChild(host)
    this.host = host
    this.layer = layer
    this.box = box
    this.label = label
    this.lockedBox = lockedBox
    this.lockedLabel = lockedLabel
    this.flashBox = flashBox
    applyTheme(layer, this.theme)
    applyScale(layer, this.scale)
    this.unloadFonts = loadThemeFonts(doc, this.theme)
    this.syncSpacer()

    const win = doc.defaultView ?? window
    win.addEventListener('resize', this.scheduleRefresh)
    doc.addEventListener('scroll', this.scheduleRefresh, { capture: true, passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      this.pageObserver = new ResizeObserver(this.scheduleRefresh)
      this.pageObserver.observe(doc.body)
    }
  }

  /** Draws a temporary highlight (admin-side field focus → page element). */
  flash(element: Element): void {
    if (!this.flashBox) {
      return
    }
    this.flashTarget = element
    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
    }
    this.flashTimer = setTimeout(() => {
      this.flashTimer = null
      this.flashTarget = null
      this.refresh()
    }, FLASH_MS)

    this.flashBox.style.display = 'block'
    if (typeof this.flashBox.animate === 'function') {
      this.flashBox.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], {
        duration: FLASH_MS,
        easing: 'ease-out',
      })
    }
    this.refresh()
  }

  refresh(): void {
    if (!this.box || !this.label || !this.lockedBox || !this.lockedLabel) {
      return
    }
    for (const hook of this.refreshHooks) {
      hook()
    }
    if (this.flashBox) {
      if (this.flashTarget?.isConnected) {
        placeBox(this.flashBox, this.flashTarget.getBoundingClientRect())
      } else {
        this.flashBox.style.display = 'none'
      }
    }

    const unit = this.unit
    // A field being typed on the page has its own frame and tag
    const locked =
      this.lockedTarget?.element.isConnected && !this.isTyping(this.lockedTarget.element)
        ? this.lockedTarget
        : null
    if (locked) {
      const rect = locked.element.getBoundingClientRect()
      placeBox(this.lockedBox, rect)
      this.lockedBox.classList.toggle('is-section', locked.kind === 'section')
      setTagContent(this.lockedLabel, locked.label, locked.icon)
      // A section is named by its own tag (the chip); content on its way shows "Updating" instead
      if (locked.kind === 'section' || this.isPending(locked.element)) {
        this.lockedLabel.root.style.display = 'none'
      } else {
        this.lockedLabel.root.style.display = 'flex'
        placeTag(this.lockedLabel.root, rect, unit)
      }
    } else {
      this.lockedBox.style.display = 'none'
      this.lockedLabel.root.style.display = 'none'
    }

    // Suppress the translucent hover on the locked element so it doesn't
    // double-draw over the solid box.
    const hover = this.hoverTarget?.element.isConnected ? this.hoverTarget : null
    if (hover && hover.element !== locked?.element && !this.isTyping(hover.element)) {
      const rect = hover.element.getBoundingClientRect()
      placeBox(this.box, rect)
      setTagContent(this.label, hover.label, hover.icon)
      if (hover.kind === 'section' || this.isPending(hover.element)) {
        this.label.root.style.display = 'none'
      } else {
        this.label.root.style.display = 'flex'
        placeTag(this.label.root, rect, unit)
      }
    } else {
      this.box.style.display = 'none'
      this.label.root.style.display = 'none'
    }
  }

  /** Holding Alt: the page as visitors see it. */
  setBrowsing(browsing: boolean): void {
    this.layer?.classList.toggle('browsing', browsing)
  }

  setHover(target: null | OverlayHoverTarget): void {
    if (
      this.hoverTarget?.element === target?.element &&
      this.hoverTarget?.label === target?.label &&
      this.hoverTarget?.kind === target?.kind &&
      this.hoverTarget?.icon === target?.icon
    ) {
      return
    }
    this.hoverTarget = target
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    if (target && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.scheduleRefresh)
      this.resizeObserver.observe(target.element)
    }
    this.refresh()
  }

  /** The persistent "selected" highlight after a click. */
  setLocked(target: null | OverlayHoverTarget): void {
    if (
      this.lockedTarget?.element === target?.element &&
      this.lockedTarget?.label === target?.label &&
      this.lockedTarget?.kind === target?.kind &&
      this.lockedTarget?.icon === target?.icon
    ) {
      return
    }
    this.lockedTarget = target
    this.lockedResizeObserver?.disconnect()
    this.lockedResizeObserver = null
    if (target && typeof ResizeObserver !== 'undefined') {
      this.lockedResizeObserver = new ResizeObserver(this.scheduleRefresh)
      this.lockedResizeObserver.observe(target.element)
    }
    this.refresh()
  }

  /** Content whose change is on its way gets the "Updating" tag in place of its own. */
  setPendingCheck(check: (element: Element) => boolean): void {
    this.isPending = check
  }

  /** The element a field is being typed over: no box or tag of the overlay's own on it. */
  setTypingCheck(check: (element: Element) => boolean): void {
    this.isTyping = check
  }

  /** Preview scale and the space the admin's dock covers, in admin pixels. */
  setScale(scale: number, bottomInset = 0): void {
    this.scale = scale
    if (this.layer) {
      applyScale(this.layer, scale)
    }
    this.spacerHeight = Math.max(0, Math.round(bottomInset * unitFor(scale)))
    this.syncSpacer()
    this.scheduleRefresh()
  }

  setTheme(theme: PveTheme | undefined): void {
    this.theme = theme
    if (this.layer) {
      applyTheme(this.layer, theme)
      this.unloadFonts()
      this.unloadFonts = loadThemeFonts(this.layer.ownerDocument, theme)
    }
  }

  unmount(): void {
    if (!this.host) {
      return
    }
    const doc = this.host.ownerDocument
    const win = doc.defaultView ?? window
    win.removeEventListener('resize', this.scheduleRefresh)
    doc.removeEventListener('scroll', this.scheduleRefresh, { capture: true })
    if (this.rafId !== null) {
      ;(doc.defaultView ?? window).cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.lockedResizeObserver?.disconnect()
    this.lockedResizeObserver = null
    this.pageObserver?.disconnect()
    this.pageObserver = null
    this.hoverTarget = null
    this.lockedTarget = null
    if (this.flashTimer !== null) {
      clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    this.flashTarget = null
    this.unloadFonts()
    this.unloadFonts = () => {}
    this.spacer?.remove()
    this.spacer = null
    this.host.remove()
    this.host = null
    this.layer = null
    this.box = null
    this.label = null
    this.lockedBox = null
    this.lockedLabel = null
    this.flashBox = null
  }

  private syncSpacer(): void {
    const doc = this.host?.ownerDocument
    if (!doc || this.spacerHeight <= 0) {
      this.spacer?.remove()
      this.spacer = null
      return
    }
    if (!this.spacer) {
      this.spacer = doc.createElement('div')
      this.spacer.setAttribute(LAYER_ATTR, '')
      this.spacer.setAttribute('data-pve-spacer', '')
      this.spacer.setAttribute('aria-hidden', 'true')
    }
    this.spacer.style.cssText = `${SPACER_CSS}height:${this.spacerHeight}px !important;`
    // Last in the body, after the overlay host: it adds scroll room and nothing else
    if (this.spacer.parentNode !== doc.body || doc.body.lastElementChild !== this.spacer) {
      doc.body.appendChild(this.spacer)
    }
  }
}
