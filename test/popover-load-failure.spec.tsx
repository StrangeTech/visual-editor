// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LOG_PREFIX } from '../src/core/protocol'
import { FieldPopover } from '../src/plugin/components/FieldPopover'

// A rich text field's editor comes from the server when the form doesn't hold it. When that request
// fails, the popover must stop loading and still close: a loader for good looks like a slow one.

const server = vi.hoisted(() => ({ renderField: vi.fn() }))

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  RenderFields: () => null,
  ShimmerEffect: () => <div className="shimmer-effect" />,
  // The form holds the field's value and no editor for it
  useFormFields: (select: (context: [Record<string, unknown>]) => unknown) =>
    select([{ 'layout.0.richText': { value: null } }]),
  useModal: () => ({ oneModalIsOpen: false }),
  useServerFunctions: () => ({ _internal_renderField: server.renderField }),
  useTranslation: () => ({ t: (key: string) => key }),
  XIcon: () => null,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const target = {
  fields: [{ name: 'richText', type: 'richText' }],
  fieldSchemaPath: 'layout.content.richText',
  fieldType: 'richText',
  kind: 'field' as const,
  parentPath: 'layout.0',
  parentSchemaPath: 'layout.content',
  path: 'layout.0.richText',
}

describe('a popover whose field fails to load', () => {
  const onClose = vi.fn()
  let container: HTMLDivElement
  let logged: ReturnType<typeof vi.spyOn>
  let root: Root

  const open = (key: string) =>
    act(async () =>
      root.render(
        <FieldPopover
          anchor={{ x: 100, y: 150 }}
          entitySchemaPrefix="collection.pages"
          key={key}
          label="01 Content / Rich Text"
          onClose={onClose}
          permissions={true}
          target={target}
        />,
      ),
    )
  const shimmer = () => container.querySelector('.shimmer-effect')

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        disconnect() {}
        observe() {}
      },
    )
    onClose.mockReset()
    server.renderField.mockReset()
    logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    logged.mockRestore()
    vi.unstubAllGlobals()
  })

  it('stops loading, says why in the console, and Done still closes it', async () => {
    const error = new Error('Failed to fetch')
    let fail!: (reason: Error) => void
    server.renderField.mockReturnValue(new Promise((_, reject) => (fail = reject)))
    await open('first')
    expect(server.renderField).toHaveBeenCalledWith({
      initialValue: null,
      path: 'layout.0.richText',
      schemaPath: 'collection.pages.layout.content.richText',
    })
    expect(shimmer(), 'it loads until the server answers').not.toBeNull()

    await act(async () => fail(error))
    expect(shimmer(), 'the loader has gone').toBeNull()
    expect(logged.mock.calls).toEqual([
      [`${LOG_PREFIX} Could not render the field layout.0.richText.`, error],
    ])

    act(() => container.querySelector<HTMLButtonElement>('.pve-popover__done')!.click())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('asks the server again the next time it opens', async () => {
    server.renderField.mockRejectedValueOnce(new Error('Failed to fetch'))
    await open('first')
    server.renderField.mockResolvedValueOnce({ Field: <textarea id="field-rich-text" /> })
    await open('second')
    expect(server.renderField).toHaveBeenCalledTimes(2)
    expect(container.querySelector('#field-rich-text')).not.toBeNull()
  })
})
