// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RowChip } from '../src/core/overlay/chips'
import { ALL_BLOCK_OPS, DEFAULT_OVERLAY_STRINGS } from '../src/core/protocol'

// The section tag in the full-screen view: it names its section, selects it, and
// carries the grip that drags it.

const OPS = { ...ALL_BLOCK_OPS, edit: true, reveal: true }

describe('the section tag in the full-screen view', () => {
  let layer: HTMLElement
  let chip: RowChip
  const onDragStart = vi.fn()

  beforeEach(() => {
    document.body.innerHTML = '<section id="target"></section><div id="layer"></div>'
    layer = document.getElementById('layer')!
    chip = new RowChip({ onAction: () => {}, onDragStart })
    chip.mount(layer)
    chip.setStrings(DEFAULT_OVERLAY_STRINGS)
  })

  afterEach(() => {
    chip.unmount()
    onDragStart.mockReset()
  })

  const controls = () =>
    [...layer.querySelectorAll('[data-pve-chip-action]')].map((el) =>
      el.getAttribute('data-pve-chip-action'),
    )

  it('names its section and carries the grip when the section may move', () => {
    chip.show(document.getElementById('target')!, OPS, {
      actions: false,
      name: 'Selected projects',
      number: '02',
    })
    expect(controls()).toEqual(['select', 'drag'])
    const select = layer.querySelector('[data-pve-chip-action="select"]')!
    expect(select.getAttribute('aria-label')).toBe('02 Selected projects, select section')
    const grip = layer.querySelector<HTMLElement>('[data-pve-chip-action="drag"]')!
    expect(grip.getAttribute('aria-label')).toBe('Drag to move')
    grip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('selects its section on a click on the grip that never drags, as on the rest of the tag', () => {
    const onSelect = vi.fn()
    chip.unmount()
    chip = new RowChip({ onAction: () => {}, onDragStart, onSelect })
    chip.mount(layer)
    chip.setStrings(DEFAULT_OVERLAY_STRINGS)
    chip.show(document.getElementById('target')!, OPS, {
      actions: false,
      name: 'Selected projects',
      number: '02',
    })
    layer.querySelector<HTMLElement>('[data-pve-chip-action="drag"]')!.click()
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('has no grip for a section that may not move', () => {
    chip.show(
      document.getElementById('target')!,
      { ...OPS, move: false },
      {
        actions: false,
        name: 'Selected projects',
        number: '02',
      },
    )
    expect(controls()).toEqual(['select'])
  })

  it('is still named when it has no words', () => {
    chip.show(document.getElementById('target')!, OPS, { actions: false, name: '', number: '' })
    const select = layer.querySelector('[data-pve-chip-action="select"]')!
    expect(select.getAttribute('aria-label')).toBe('Select section')
  })

  it('names the button with its own translation, not a lower-cased word', () => {
    chip.setStrings({
      ...DEFAULT_OVERLAY_STRINGS,
      selectSection: 'Abschnitt wählen',
      selectSectionNamed: '{{name}}: Abschnitt wählen',
    })
    chip.show(document.getElementById('target')!, OPS, {
      actions: false,
      name: 'Projekte',
      number: '02',
    })
    expect(layer.querySelector('[data-pve-chip-action="select"]')!.getAttribute('aria-label')).toBe(
      '02 Projekte: Abschnitt wählen',
    )
  })
})

describe('the section tag in the edit view: copy and paste', () => {
  let layer: HTMLElement
  let chip: RowChip
  const onAction = vi.fn()

  beforeEach(() => {
    document.body.innerHTML = '<section id="target"></section><div id="layer"></div>'
    layer = document.getElementById('layer')!
    chip = new RowChip({ onAction, onDragStart: () => {} })
    chip.mount(layer)
    chip.setStrings(DEFAULT_OVERLAY_STRINGS)
  })

  afterEach(() => {
    chip.unmount()
    onAction.mockReset()
  })

  const button = (action: string) =>
    layer.querySelector<HTMLButtonElement>(`[data-pve-chip-action="${action}"]`)
  const label = { actions: true, name: 'Testimonials', number: '03' }

  it('offers Copy on a section, and Paste below only while a copy is held', () => {
    chip.show(document.getElementById('target')!, { ...OPS, copy: true, paste: false }, label)
    expect(button('copy')?.getAttribute('aria-label')).toBe('Copy')
    expect(button('paste-below')).toBeNull()

    chip.show(document.getElementById('target')!, { ...OPS, copy: true, paste: true }, label)
    expect(button('paste-below')?.getAttribute('aria-label')).toBe('Paste below')
    // Icons with a tooltip, so the tag still fits the preview
    expect(button('paste-below')?.title).toBe('Paste below')
    expect(button('copy')?.textContent).toBe('')
  })

  it('sends each as its action', () => {
    chip.show(document.getElementById('target')!, { ...OPS, copy: true, paste: true }, label)
    button('copy')!.click()
    button('paste-below')!.click()
    expect(onAction.mock.calls).toEqual([['copy'], ['paste-below']])
  })

  it('has neither on a row inside a section', () => {
    chip.show(document.getElementById('target')!, OPS, label)
    expect(button('copy')).toBeNull()
    expect(button('paste-below')).toBeNull()
  })
})
