// @vitest-environment jsdom
import { act, useEffect, useState, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FieldPopover } from '../src/plugin/components/FieldPopover'
import { useFieldPopover } from '../src/plugin/components/VisualEditorController/useFieldPopover'
import { FIELD_FOCUS_TIMEOUT_MS } from '../src/plugin/utils/popoverFocus'

// The popover's field can mount after the popover does (RenderFields, a server-rendered
// rich text field). One click must still leave the field focused.

const fieldDelay = { ms: 0 }
let fieldMounts = 0

/** Stands in for Payload's RenderFields: the input mounts `fieldDelay.ms` after the popover. */
const LateFields = () => {
  const [ready, setReady] = useState(fieldDelay.ms === 0)
  useEffect(() => {
    fieldMounts += 1
  }, [])
  useEffect(() => {
    if (ready) {
      return
    }
    const timer = setTimeout(() => setReady(true), fieldDelay.ms)
    return () => clearTimeout(timer)
  }, [ready])
  return ready ? <input id="field-layout__0__heading" /> : <div className="shimmer-effect" />
}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  RenderFields: () => <LateFields />,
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

type PopoverApi = ReturnType<typeof useFieldPopover>

/** The controller's popover wiring, without the rest of the controller. */
const Harness = ({ api }: { api: RefObject<null | PopoverApi> }) => {
  const popover = useFieldPopover({
    blocksMap: {},
    fieldPermissions: undefined,
    getFields: () => ({}),
    getRegion: () => undefined,
    iframeRef: { current: null },
    schemaFields: [{ name: 'heading', type: 'text' }],
  })
  api.current = popover
  const state = popover.popover
  return state ? (
    <FieldPopover
      anchor={state.anchor}
      elementRef={popover.elementRef}
      entitySchemaPrefix="collection.pages"
      key={state.key}
      label={state.label}
      onClose={popover.clearPopover}
      permissions={state.permissions}
      target={state.target}
    />
  ) : null
}

const select = { path: 'heading', regionId: 'collection:pages;id:1|field|heading|', scope: 'collection:pages;id:1' }

describe('field popover focus', () => {
  let container: HTMLDivElement
  let root: Root
  let otherInput: HTMLInputElement

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        disconnect() {}
        observe() {}
      },
    )
    otherInput = document.createElement('input')
    otherInput.id = 'title'
    document.body.appendChild(otherInput)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    otherInput.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const open = (): void =>
    act(() =>
      root.render(
        <FieldPopover
          anchor={{ x: 100, y: 100 }}
          entitySchemaPrefix="collection.pages"
          label="Headline"
          onClose={() => {}}
          permissions={true}
          target={target}
        />,
      ),
    )

  /** Lets timers run, then the React commit and the mutation records it causes. */
  const advance = async (ms: number): Promise<void> => {
    await act(async () => {
      vi.advanceTimersByTime(ms)
    })
  }

  it('focuses a field that is there when the popover opens', async () => {
    fieldDelay.ms = 0
    open()
    await advance(0)
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
  })

  it('focuses a field that mounts after the popover, once it appears', async () => {
    fieldDelay.ms = 400
    open()
    await advance(100)
    expect(document.activeElement).toBe(document.body)
    await advance(300)
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
  })

  it('leaves focus alone when the editor has focused something else in the meantime', async () => {
    fieldDelay.ms = 400
    open()
    await advance(100)
    otherInput.focus()
    await advance(300)
    expect(document.activeElement).toBe(otherInput)
  })

  it(`stops waiting after ${FIELD_FOCUS_TIMEOUT_MS} ms`, async () => {
    fieldDelay.ms = FIELD_FOCUS_TIMEOUT_MS + 500
    open()
    await advance(FIELD_FOCUS_TIMEOUT_MS + 600)
    expect(container.querySelector('#field-layout__0__heading')).not.toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it('a repeat click on the open field refocuses it at once, without rebuilding the popover', async () => {
    fieldDelay.ms = 0
    fieldMounts = 0
    const api: RefObject<null | PopoverApi> = { current: null }
    act(() => root.render(<Harness api={api} />))
    act(() => {
      api.current!.openPopover(select)
    })
    await advance(0)
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
    expect(fieldMounts).toBe(1)

    // The click in the preview takes focus away from the admin
    otherInput.focus()
    // Focus is back before React renders anything, as soon as the select message is handled
    api.current!.openPopover(select)
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
    await advance(0)
    expect(fieldMounts).toBe(1)
  })
})
