import { describe, expect, it } from 'vitest'

import { placePopover } from '../src/plugin/utils/popoverPosition'

const viewport = { height: 900, width: 1440 }
const size = { height: 300, width: 440 }

describe('a field popover opens under its field', () => {
  it('sits under the field, its left edge at the anchor', () => {
    expect(
      placePopover({
        anchor: { field: { bottom: 459, top: 270 }, x: 508, y: 330 },
        size,
        viewport,
      }),
    ).toEqual({
      left: 508,
      top: 473,
    })
  })

  it('opens over the field when there is no room under it', () => {
    expect(
      placePopover({
        anchor: { field: { bottom: 760, top: 700 }, x: 100, y: 720 },
        size,
        viewport,
      }),
    ).toEqual({
      left: 100,
      top: 700 - 14 - 300,
    })
  })

  it('stays inside the window', () => {
    const placed = placePopover({
      anchor: { field: { bottom: 200, top: 100 }, x: 1300, y: 150 },
      size,
      viewport,
    })
    expect(placed.left + size.width).toBeLessThanOrEqual(viewport.width - 8)
  })

  // The editor's top bar ends at 52px. A tall popover over a field mid-screen hid the bar's
  // device switch.
  describe('never over the top bar', () => {
    const minTop = 60

    it('opens over the field only when it fits under the bar', () => {
      const placed = placePopover({
        anchor: { field: { bottom: 760, top: 700 }, x: 100, y: 720 },
        minTop,
        size,
        viewport,
      })
      expect(placed).toEqual({ left: 100, top: 700 - 14 - 300 })
    })

    it('takes the roomier side, held to that room, when neither holds it whole', () => {
      // A 440px link popover on a field at 485 to 505: 395px below, 411px above under the bar
      const placed = placePopover({
        anchor: { field: { bottom: 505, top: 485 }, x: 540, y: 495 },
        minTop,
        size: { height: 440, width: 440 },
        viewport,
      })
      expect(placed).toEqual({ left: 540, maxHeight: 485 - 14 - minTop, top: minTop })
      expect(placed.top + placed.maxHeight!, 'clear of the field').toBeLessThanOrEqual(485 - 14)
    })

    it('goes over the field, under the bar, when neither side has room', () => {
      const placed = placePopover({
        anchor: { field: { bottom: 760, top: 200 }, x: 100, y: 400 },
        minTop,
        size,
        viewport,
      })
      expect(placed.top).toBeGreaterThanOrEqual(minTop)
      expect(placed.top + size.height).toBeLessThanOrEqual(viewport.height - 8)
      expect(placed.maxHeight).toBeUndefined()
    })

    it('is held to the room under the bar when it is taller than that room', () => {
      const placed = placePopover({
        anchor: { field: { bottom: 760, top: 200 }, x: 100, y: 400 },
        minTop,
        size: { height: 1200, width: 440 },
        viewport,
      })
      expect(placed).toEqual({ left: 100, maxHeight: 900 - 8 - minTop, top: minTop })
    })

    it('keeps a popover with no field under the bar too', () => {
      const placed = placePopover({ anchor: { x: 100, y: 10 }, minTop, size, viewport })
      expect(placed.top).toBeGreaterThanOrEqual(minTop)
    })
  })
})
