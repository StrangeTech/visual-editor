// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FieldPopover } from '../src/plugin/components/FieldPopover'
import { placeNub, placePopover } from '../src/plugin/utils/popoverPosition'

// The popover as designed: a footer with Done, and a nub pointing at the field. The footer's
// narration was cut ("Updates the page as you type", "Saved as a draft"), so Done is all it holds.

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  RenderFields: () => <input id="field-layout__0__heading" />,
  ShimmerEffect: () => null,
  useFormFields: () => undefined,
  useModal: () => ({ oneModalIsOpen: false }),
  useServerFunctions: () => ({}),
  useTranslation: () => ({ t: (key: string) => key }),
  XIcon: () => null,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const target = {
  fields: [],
  fieldSchemaPath: 'layout.hero.heading',
  fieldType: 'text',
  kind: 'field' as const,
  parentPath: 'layout.0',
  parentSchemaPath: 'layout.hero',
  path: 'layout.0.heading',
}

const size = { height: 300, width: 440 }
const viewport = { height: 900, width: 1440 }

describe('placeNub', () => {
  it('points up from the top edge, at the click, when the popover opens under the field', () => {
    const anchor = { field: { bottom: 460, top: 270 }, nubX: 544, x: 508, y: 360 }
    const placement = placePopover({ anchor, size, viewport })
    expect(placement.top).toBeGreaterThan(460)
    expect(placeNub({ anchor, placement, size })).toEqual({ side: 'top', x: 544 - 508 - 6 })
  })

  it('points down from the bottom edge when the popover opens over the field', () => {
    const anchor = { field: { bottom: 840, top: 700 }, nubX: 544, x: 508, y: 760 }
    const placement = placePopover({ anchor, size, viewport })
    expect(placement.top + size.height).toBeLessThan(700)
    expect(placeNub({ anchor, placement, size })).toMatchObject({ side: 'bottom' })
  })

  it('has no nub when the popover had to cover the field', () => {
    const anchor = { field: { bottom: 880, top: 20 }, nubX: 544, x: 508, y: 300 }
    const placement = placePopover({ anchor, size, viewport })
    expect(placeNub({ anchor, placement, size })).toBeNull()
  })

  it('keeps the nub clear of the corners when the popover was pushed along', () => {
    const anchor = { field: { bottom: 460, top: 270 }, nubX: 1435, x: 1400, y: 360 }
    const placement = placePopover({ anchor, size, viewport })
    const nub = placeNub({ anchor, placement, size })!
    expect(nub.x).toBeLessThanOrEqual(size.width - 12 - 14)
    expect(nub.x).toBeGreaterThanOrEqual(14)
  })
})

describe('field popover footer and nub', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        disconnect() {}
        observe() {}
      },
    )
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('has the footer, and Done closes the popover', () => {
    const onClose = vi.fn()
    act(() =>
      root.render(
        <FieldPopover
          anchor={{ field: { bottom: 200, top: 100 }, nubX: 140, x: 100, y: 150 }}
          entitySchemaPrefix="collection.pages"
          label="01 Hero / Headline"
          onClose={onClose}
          permissions={true}
          target={target}
        />,
      ),
    )
    const foot = container.querySelector('.pve-popover__foot')
    expect(foot?.textContent, 'the footer holds Done and nothing else').toBe('pluginVisualEditor:done')
    const done = foot?.querySelector<HTMLButtonElement>('button.pve-popover__done')
    expect(done?.textContent).toBe('pluginVisualEditor:done')
    act(() => done!.click())
    expect(onClose).toHaveBeenCalledTimes(1)

    const nub = container.querySelector<HTMLElement>('.pve-popover__nub')
    expect(nub?.dataset.side).toBe('top')
    // The field stays the one thing focused on open: Done is not a field
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
  })
})
