// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SeamItem } from '../src/core/overlay/seams'

import { gapAt, placeSeam, SectionSeams } from '../src/core/overlay/seams'
import { DEFAULT_OVERLAY_STRINGS } from '../src/core/protocol'

// One Add section per gap. The page keeps a marker for every gap, so a
// keyboard can reach each, but shows only the gap under the pointer or holding focus; a shown marker
// never shares space with an Updating cue.

const item = (overrides: Partial<SeamItem> = {}): SeamItem => ({
  key: 'gap-1',
  name: 'Selected projects',
  onAdd: () => {},
  onFocus: () => {},
  shown: true,
  x: 100,
  y: 100,
  ...overrides,
})

describe('gapAt', () => {
  const gaps = [
    { key: 'a', left: 0, right: 400, y: 200 },
    { key: 'b', left: 0, right: 400, y: 600 },
  ]

  it('finds the gap a point is on, within reach of its line', () => {
    expect(gapAt(gaps, { x: 200, y: 210 }, 16)).toBe('a')
    expect(gapAt(gaps, { x: 200, y: 590 }, 16)).toBe('b')
  })

  it('finds none away from every gap, or beside one', () => {
    expect(gapAt(gaps, { x: 200, y: 400 }, 16)).toBeNull()
    expect(gapAt(gaps, { x: 200, y: 217 }, 16)).toBeNull()
    expect(gapAt(gaps, { x: 420, y: 200 }, 16)).toBeNull()
    expect(gapAt(gaps, null, 16)).toBeNull()
  })
})

describe('SectionSeams', () => {
  let seams: SectionSeams | undefined

  afterEach(() => {
    seams?.unmount()
    seams = undefined
    document.body.innerHTML = ''
  })

  const mount = (
    obstacles: () => { bottom: number; left: number; right: number; top: number }[] = () => [],
  ) => {
    const layer = document.createElement('div')
    document.body.appendChild(layer)
    seams = new SectionSeams()
    seams.mount(layer, () => 1, obstacles)
    return layer
  }

  it('keeps a marker for every gap and shows only the one asked for', () => {
    const layer = mount()
    seams!.set([item({ key: 'one', shown: false }), item({ key: 'two', y: 300 })])
    const buttons = [...layer.querySelectorAll<HTMLButtonElement>('[data-pve-seam]')]
    expect(buttons).toHaveLength(2)
    expect(buttons.map((button) => button.classList.contains('idle'))).toEqual([true, false])
    expect(buttons[1]!.textContent).toBe('Add section')
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Add section after Selected projects')
  })

  it('tells the page when a marker takes or loses focus, and adds on a click', () => {
    const layer = mount()
    const onFocus = vi.fn()
    const onAdd = vi.fn()
    seams!.set([item({ onAdd, onFocus, shown: false })])
    const button = layer.querySelector<HTMLButtonElement>('[data-pve-seam]')!
    button.dispatchEvent(new FocusEvent('focus'))
    button.dispatchEvent(new FocusEvent('blur'))
    button.click()
    expect(onFocus.mock.calls).toEqual([[true], [false]])
    expect(onAdd).toHaveBeenCalledOnce()
  })

  it('moves a shown marker clear of an Updating cue', () => {
    // The marker is 120 wide by default: centred on x 100 it spans 40 to 160
    const layer = mount(() => [{ bottom: 110, left: 30, right: 140, top: 90 }])
    seams!.set([item()])
    const button = layer.querySelector<HTMLButtonElement>('[data-pve-seam]')!
    expect(parseFloat(button.style.left)).toBeGreaterThanOrEqual(140)
  })

  it('leaves a marker where it is when no cue is in its way', () => {
    const layer = mount(() => [{ bottom: 40, left: 30, right: 140, top: 20 }])
    seams!.set([item()])
    const button = layer.querySelector<HTMLButtonElement>('[data-pve-seam]')!
    expect(parseFloat(button.style.left)).toBe(40)
  })

  it('offers the held copy beside Add section, named with the section above', () => {
    const layer = mount()
    const onPaste = vi.fn()
    seams!.setStrings(DEFAULT_OVERLAY_STRINGS)
    seams!.set([item({ paste: { block: 'Testimonials', onPaste } })])
    const paste = layer.querySelector<HTMLButtonElement>('[data-pve-seam-paste]')!
    expect(paste.textContent).toBe('Paste Testimonials')
    expect(paste.getAttribute('aria-label')).toBe('Paste Testimonials after Selected projects')
    paste.click()
    expect(onPaste).toHaveBeenCalledOnce()

    seams!.set([item()])
    expect(layer.querySelector('[data-pve-seam-paste]')).toBeNull()
  })

  it('keeps the paste hidden with its gap, and reachable by the keyboard', () => {
    const layer = mount()
    const onFocus = vi.fn()
    seams!.set([
      item({ onFocus, paste: { block: 'Testimonials', onPaste: () => {} }, shown: false }),
    ])
    const paste = layer.querySelector<HTMLButtonElement>('[data-pve-seam-paste]')!
    expect(paste.classList.contains('idle')).toBe(true)
    paste.focus()
    expect(onFocus).toHaveBeenCalledWith(true)
  })

  it('puts each Paste straight after its Add section, so Tab reaches the pair together', () => {
    const layer = mount()
    seams!.set([item({ key: 'a' }), item({ key: 'b', y: 300 })])
    seams!.set([
      item({ key: 'a', paste: { block: 'Testimonials', onPaste: () => {} } }),
      item({ key: 'b', paste: { block: 'Testimonials', onPaste: () => {} }, y: 300 }),
    ])
    expect(
      [...layer.querySelectorAll('button')].map((button) =>
        button.hasAttribute('data-pve-seam-paste') ? 'paste' : 'add',
      ),
    ).toEqual(['add', 'paste', 'add', 'paste'])
  })

  it('puts a name with a $ in it as it is', () => {
    const layer = mount()
    seams!.set([item({ name: 'Prices $& more', paste: { block: "Cost $'s", onPaste: () => {} } })])
    const paste = layer.querySelector('[data-pve-seam-paste]')!
    expect(paste.textContent).toBe("Paste Cost $'s")
    expect(paste.getAttribute('aria-label')).toBe("Paste Cost $'s after Prices $& more")
  })

  it('keeps Add section and its Paste inside a narrow preview', () => {
    const width = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 300 })
    try {
      const layer = mount()
      // Each button is 120 wide by default, 6 apart: 246 together, centred on 150
      seams!.set([item({ paste: { block: 'Testimonials', onPaste: () => {} }, x: 150 })])
      const add = layer.querySelector<HTMLButtonElement>('[data-pve-seam]')!
      const paste = layer.querySelector<HTMLButtonElement>('[data-pve-seam-paste]')!
      expect(parseFloat(add.style.left)).toBe(27)
      expect(parseFloat(paste.style.left) + 120).toBeLessThanOrEqual(300)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    }
  })
})

describe('placeSeam', () => {
  type Box = { bottom: number; left: number; right: number; top: number }
  // 246 wide, on a page 400 wide, 6 kept clear of each edge and each cue
  const at = (x: number, obstacles: Box[] = []): number =>
    placeSeam({ clearance: 6, height: 26, obstacles, pageWidth: 400, top: 87, width: 246, x })

  it('centres the buttons on the gap when they fit', () => {
    expect(at(200)).toBe(77)
  })

  it('keeps them inside the page near either edge', () => {
    expect(at(20)).toBe(6)
    expect(at(390)).toBe(148)
  })

  it('steps left of a cue when the right has no room', () => {
    expect(at(200, [{ bottom: 110, left: 300, right: 380, top: 90 }])).toBe(48)
  })

  it('stays inside the page when neither side of the cue has room', () => {
    expect(at(200, [{ bottom: 110, left: 20, right: 380, top: 90 }])).toBe(6)
  })
})
