// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FieldPopover } from '../src/plugin/components/FieldPopover'

/**
 * When Payload disables the form (another editor holds the lock and this one
 * chose read-only, or the document is in the trash), autosave drops every change. The popover must
 * not offer an editable field or say "Saved as a draft".
 */

const renderFieldsProps = vi.fn()

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  RenderFields: (props: { readOnly?: boolean }) => {
    renderFieldsProps(props)
    return <input id="field-layout__0__heading" readOnly={props.readOnly} />
  },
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

describe('the field popover on a form Payload has disabled', () => {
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
    renderFieldsProps.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  const show = (readOnly: boolean) =>
    act(() =>
      root.render(
        <FieldPopover
          anchor={{ x: 100, y: 150 }}
          entitySchemaPrefix="collection.pages"
          label="01 Hero / Headline"
          onClose={() => {}}
          permissions={true}
          readOnly={readOnly}
          target={target}
        />,
      ),
    )

  it('renders the field read-only and doesn’t claim the change was saved', () => {
    show(true)
    expect(renderFieldsProps).toHaveBeenLastCalledWith(expect.objectContaining({ readOnly: true }))
    expect(container.querySelector('.pve-popover__foot')!.textContent).toBe(
      'pluginVisualEditor:done',
    )
  })

  it('stays editable on a form that saves', () => {
    show(false)
    expect(renderFieldsProps).toHaveBeenLastCalledWith(expect.objectContaining({ readOnly: false }))
    // The footer no longer narrates on either form, so Done is all it holds
    expect(container.querySelector('.pve-popover__foot')!.textContent).toBe(
      'pluginVisualEditor:done',
    )
  })
})
