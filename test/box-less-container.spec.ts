// @vitest-environment jsdom
/**
 * <EditableBlocks> renders a `display: contents` element, which has no box of its
 * own. The overlay measures it from its children, so a section op's Updating cue covers the
 * sections, not a zero box in the page's corner.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { boxOf, PendingOverlay } from '../src/core'

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({
    bottom: top + height,
    height,
    left,
    right: left + width,
    top,
    width,
    x: left,
    y: top,
  }) as DOMRect

const place = (element: Element, box: DOMRect | null): void => {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(box ?? rect(0, 0, 0, 0))
  vi.spyOn(element, 'getClientRects').mockReturnValue((box ? [box] : []) as unknown as DOMRectList)
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('boxOf: a box-less container measured from its children', () => {
  it('a display: contents element is the union of its drawn children', () => {
    document.body.innerHTML = `<div id="wrap" style="display: contents"><div id="a"></div><div id="b"></div><div id="hidden"></div></div>`
    place(document.getElementById('wrap')!, null)
    place(document.getElementById('a')!, rect(10, 100, 300, 50))
    place(document.getElementById('b')!, rect(20, 180, 400, 60))
    place(document.getElementById('hidden')!, null)
    const box = boxOf(document.getElementById('wrap')!)
    expect({ height: box.height, left: box.left, top: box.top, width: box.width }).toEqual({
      height: 140,
      left: 10,
      top: 100,
      width: 410,
    })
  })

  it('any other element is its own box', () => {
    document.body.innerHTML = `<div id="plain"><div id="a"></div></div>`
    place(document.getElementById('plain')!, rect(5, 6, 7, 8))
    place(document.getElementById('a')!, rect(100, 100, 100, 100))
    expect(boxOf(document.getElementById('plain')!).left).toBe(5)
  })

  it("a section op's Updating cue on a box-less container covers its sections", () => {
    document.body.innerHTML = `<div id="layer"></div><div id="wrap" style="display: contents"><div id="a"></div><div id="b"></div></div>`
    place(document.getElementById('wrap')!, null)
    place(document.getElementById('a')!, rect(10, 100, 300, 50))
    place(document.getElementById('b')!, rect(10, 160, 300, 50))
    const pending = new PendingOverlay()
    pending.mount(document.getElementById('layer')!)
    pending.add(document.getElementById('wrap')!)
    const box = document.querySelector<HTMLElement>('#layer [data-pve-pending]')!
    expect([box.style.left, box.style.top, box.style.width, box.style.height]).toEqual([
      '10px',
      '100px',
      '300px',
      '110px',
    ])
  })
})
