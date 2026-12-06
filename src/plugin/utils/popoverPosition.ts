export type PopoverPoint = {
  /**
   * The edited field's box, top and bottom edges: the popover opens under it (its left edge at
   * `x`), or over it when there's no room below, so it never covers what is being edited.
   */
  field?: { bottom: number; top: number }
  /** Where the editor clicked, across: the nub points here. Defaults to `x`. */
  nubX?: number
  x: number
  y: number
}

/** The gap between a field and its popover. */
const FIELD_GAP = 14

export type PopoverSize = { height: number; width: number }

export type IframeRectLike = { left: number; top: number; width: number }

/**
 * Map a point in iframe-viewport CSS pixels to admin-viewport coordinates.
 * Live Preview scales the iframe with a CSS transform: its bounding rect is the
 * visual (scaled) box while the layout width is the device width — their ratio
 * is the effective scale for any zoom/breakpoint combination.
 */
export const translateIframePoint = (args: {
  /** The iframe's layout size (offsetWidth/offsetHeight) — unaffected by the transform. */
  contentSize: PopoverSize
  iframeRect: IframeRectLike
  point: PopoverPoint
}): PopoverPoint => {
  const { contentSize, iframeRect, point } = args
  const scale = contentSize.width > 0 ? iframeRect.width / contentSize.width : 1
  // The point comes from the untrusted iframe — confine it to the visible page
  const x = Math.min(Math.max(Number.isFinite(point.x) ? point.x : 0, 0), contentSize.width)
  const y = Math.min(Math.max(Number.isFinite(point.y) ? point.y : 0, 0), contentSize.height)
  return { x: iframeRect.left + x * scale, y: iframeRect.top + y * scale }
}

/** Where a popover goes, and the height it is held to when it can't fit whole. */
export type PopoverPlacement = {
  left: number
  /** Set only when the popover is taller than its room: its body scrolls inside this height. */
  maxHeight?: number
  top: number
}

/** The least room worth opening a field popover into, beside its field, before it covers it. */
const MIN_ROOM = 200

/**
 * Place a popover of `size` near `anchor`: below-right by default, flipped then clamped to fit.
 * It never goes above `minTop` (the foot of the editor's top bar), and a popover too tall for its
 * room gets a `maxHeight` so its body scrolls instead of running off screen.
 */
export const placePopover = (args: {
  anchor: PopoverPoint
  margin?: number
  /** The highest the popover may start: under the editor's top bar. */
  minTop?: number
  offset?: number
  size: PopoverSize
  viewport: PopoverSize
}): PopoverPlacement => {
  const { anchor, margin = 8, minTop = 0, offset = 12, size, viewport } = args
  const highest = Math.max(margin, minTop)
  const lowest = viewport.height - margin
  const room = Math.max(0, lowest - highest)

  if (anchor.field) {
    const left = Math.max(margin, Math.min(anchor.x, viewport.width - size.width - margin))
    const below = anchor.field.bottom + FIELD_GAP
    const above = anchor.field.top - FIELD_GAP - size.height
    if (below + size.height <= lowest) {
      return { left, top: below }
    }
    if (above >= highest) {
      return { left, top: above }
    }
    // Neither side holds it whole: the roomier side, beside the field, with its body scrolling
    const roomBelow = lowest - below
    const roomAbove = anchor.field.top - FIELD_GAP - highest
    if (Math.max(roomBelow, roomAbove) >= MIN_ROOM) {
      return roomBelow >= roomAbove
        ? { left, maxHeight: roomBelow, top: below }
        : { left, maxHeight: roomAbove, top: highest }
    }
    // Too little room beside the field: over it, inside the space under the bar
    return size.height <= room
      ? { left, top: Math.max(highest, Math.min(below, lowest - size.height)) }
      : { left, maxHeight: room, top: highest }
  }

  let left = anchor.x + offset
  if (left + size.width > viewport.width - margin) {
    left = anchor.x - offset - size.width
  }
  left = Math.max(margin, Math.min(left, viewport.width - size.width - margin))

  if (size.height > room) {
    return { left, maxHeight: room, top: highest }
  }
  let top = anchor.y + offset
  if (top + size.height > lowest) {
    top = anchor.y - offset - size.height
  }
  top = Math.max(highest, Math.min(top, lowest - size.height))

  return { left, top }
}

/** The nub's size, and the least room it keeps from the popover's corners. */
const NUB_SIZE = 12
const NUB_INSET = 14

export type PopoverNub = {
  /** The popover's edge it sits on: `top` when the popover is under what it points at. */
  side: 'bottom' | 'top'
  /** Its left edge, from the popover's left edge. */
  x: number
}

/**
 * The small nub that points from the popover at the field (or the click): on the edge facing it,
 * across at the click, clear of the corners. None when the popover had to sit over the field.
 */
export const placeNub = (args: {
  anchor: PopoverPoint
  placement: { left: number; top: number }
  size: PopoverSize
}): null | PopoverNub => {
  const { anchor, placement, size } = args
  const edgeTop = anchor.field ? anchor.field.bottom : anchor.y
  const edgeBottom = anchor.field ? anchor.field.top : anchor.y
  const side =
    placement.top >= edgeTop ? 'top' : placement.top + size.height <= edgeBottom ? 'bottom' : null
  if (!side) {
    return null
  }
  const target = (anchor.nubX ?? anchor.x) - placement.left - NUB_SIZE / 2
  const x = Math.max(NUB_INSET, Math.min(target, size.width - NUB_SIZE - NUB_INSET))
  return { side, x }
}
