// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PanelLevelState } from '../src/plugin/components/EditorPanel/usePanelLevel'

import { usePanelLevel } from '../src/plugin/components/EditorPanel/usePanelLevel'

/**
 * A list kept in Page settings shows each row as a button that opens one
 * level down, as a section's lists do, and the panel hides Payload's own toggle for it. So a row of
 * a top-level array opens a row level under Page settings, and Back returns to Page settings.
 */

const form: Record<string, { rows?: { id: string }[]; value?: unknown }> = {
  layout: { rows: [{ id: 'hero' }] },
  links: { rows: [{ id: 'first' }, { id: 'second' }] },
  'links.1.url': { value: '/contact' },
}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useFormFields: (selector: (state: [typeof form]) => unknown) => selector([form]),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('a list in Page settings', () => {
  let container: HTMLDivElement
  let root: Root
  let panel: PanelLevelState

  const Host = () => {
    panel = usePanelLevel({ getFields: () => form, sectionsPath: 'layout' })
    return null
  }

  beforeEach(() => {
    // jsdom has no CSS.escape; these paths need no escaping
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => root.render(<Host />))
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('opens a row one level down from Page settings, and Back returns there', () => {
    act(() => panel.openSettings())
    act(() => panel.openRow('links.1'))
    expect(panel.stack.map((level) => level.kind)).toEqual(['page', 'settings', 'row'])
    expect(panel.level).toMatchObject({ kind: 'row', path: 'links.1' })
    act(() => panel.back())
    expect(panel.level.kind).toBe('settings')
    expect(panel.focus?.target).toEqual({ selector: '[data-pve-row-path="links.1"]' })
  })

  it('opens a field in a settings row through Page settings and its row', () => {
    act(() => panel.openPath('links.1.url'))
    expect(
      panel.stack.map((level) => ('path' in level ? `${level.kind} ${level.path}` : level.kind)),
    ).toEqual(['page', 'settings', 'row links.1'])
  })

  it('follows the row by id when the list changes under it', () => {
    act(() => panel.openSettings())
    act(() => panel.openRow('links.1'))
    form.links = { rows: [{ id: 'second' }, { id: 'first' }] }
    act(() => root.render(<Host />))
    expect(panel.level).toMatchObject({ kind: 'row', path: 'links.0' })
    form.links = { rows: [{ id: 'first' }, { id: 'second' }] }
  })
})
