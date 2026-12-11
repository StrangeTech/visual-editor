// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { PageSettingsLevel } from '../src/plugin/components/EditorPanel/PageSettingsLevel'
import { SectionLevel } from '../src/plugin/components/EditorPanel/SectionLevel'

/**
 * Payload's client rich-text field draws nothing; its editor comes from the
 * server, in form state. The popover renders a rich-text field whose editor isn't there through the
 * render-field server function. The panel's levels do the same, in a section and in Page settings,
 * and every other field still goes through Payload's RenderFields at its own index.
 */

const formState: Record<
  string,
  { customComponents?: { Field?: unknown }; rows?: unknown[]; value?: unknown }
> = {}

/** What each RenderFields call was given: the fields it draws, by index, null where it skips one. */
const rendered: (null | string)[][] = []
const renderField = vi.fn(async ({ path }: { path: string; schemaPath: string }) => ({
  Field: <div data-server-field={path} />,
}))

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  Popup: () => null,
  RenderFields: ({ fields }: { fields: ({ name?: string } | null)[] }) => {
    rendered.push(fields.map((field) => field?.name ?? null))
    return (
      <>
        {fields.map((field, index) =>
          field ? <input data-index={index} id={`field-${field.name}`} key={field.name} /> : null,
        )}
      </>
    )
  },
  ShimmerEffect: () => null,
  useFormFields: (selector: (state: [typeof formState]) => unknown) => selector([formState]),
  useServerFunctions: () => ({ _internal_renderField: renderField }),
  useTranslation: () => ({ t: (key: string) => key }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = ((key: string) => key) as never

const heading: FieldSchemaLike = { name: 'heading', type: 'text' }
const body: FieldSchemaLike = { name: 'body', type: 'richText' }
const caption: FieldSchemaLike = { name: 'caption', type: 'text' }

describe('a rich-text field in the panel', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    for (const key of Object.keys(formState)) delete formState[key]
    rendered.length = 0
    renderField.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const settle = () => act(async () => {})

  it('in a section, comes from the server when its editor is not in form state', async () => {
    formState['layout.0.body'] = { value: null }
    act(() =>
      root.render(
        <SectionLevel
          crumbs={[]}
          kind="Content"
          onAction={() => {}}
          ops={null}
          path="layout.0"
          permissions={true}
          readOnly={false}
          t={t}
          target={{
            blockType: 'content',
            fields: [heading, body, caption],
            fieldSchemaPath: 'layout',
            fieldType: 'blocks',
            kind: 'row',
            parentPath: 'layout.0',
            parentSchemaPath: 'layout.content',
            path: 'layout.0',
          }}
          entitySchemaPrefix="collection.pages"
        />,
      ),
    )
    await settle()
    expect(renderField).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'layout.0.body',
        schemaPath: 'collection.pages.layout.content.body',
      }),
    )
    expect(container.querySelector('[data-server-field="layout.0.body"]')).not.toBeNull()
    // The other fields keep their places: index 0 before the editor, index 2 after it
    const order = [...container.querySelectorAll('[data-index], [data-server-field]')].map(
      (el) => el.getAttribute('data-index') ?? 'server',
    )
    expect(order).toEqual(['0', 'server', '2'])
    expect(rendered).toContainEqual(['heading', null, null])
    expect(rendered).toContainEqual([null, null, 'caption'])
  })

  const renderSection = (fields: FieldSchemaLike[]) =>
    act(() =>
      root.render(
        <SectionLevel
          crumbs={[]}
          kind="Content"
          onAction={() => {}}
          ops={null}
          path="layout.0"
          permissions={true}
          readOnly={false}
          t={t}
          target={{
            blockType: 'content',
            fields,
            fieldSchemaPath: 'layout',
            fieldType: 'blocks',
            kind: 'row',
            parentPath: 'layout.0',
            parentSchemaPath: 'layout.content',
            path: 'layout.0',
          }}
          entitySchemaPrefix="collection.pages"
        />,
      ),
    )

  // One inside a group, row or tab is reached too, at Payload's own paths
  it('inside a named group, comes from the server, and the group\'s other fields stay', async () => {
    formState['layout.0.more.body'] = { value: null }
    renderSection([heading, { fields: [caption, body], label: 'More', name: 'more', type: 'group' } as FieldSchemaLike])
    await settle()
    expect(renderField).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'layout.0.more.body',
        schemaPath: 'collection.pages.layout.content.more.body',
      }),
    )
    expect(container.querySelector('[data-server-field="layout.0.more.body"]')).not.toBeNull()
    expect(container.querySelector('.pve-server-wrapper')?.textContent).toContain('More')
    expect(rendered).toContainEqual(['heading', null])
    expect(rendered).toContainEqual(['caption', null])
  })

  it('inside an unnamed row, comes from the server at the row\'s index path', async () => {
    formState['layout.0.body'] = { value: null }
    renderSection([heading, { fields: [caption, body], type: 'row' }])
    await settle()
    expect(renderField).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'layout.0.body',
        schemaPath: 'collection.pages.layout.content._index-1.body',
      }),
    )
    expect(rendered).toContainEqual(['caption', null])
  })

  it('inside an unnamed tab, comes from the server at the tab\'s index path', async () => {
    formState['layout.0.body'] = { value: null }
    renderSection([{ tabs: [{ fields: [heading] }, { fields: [body] }], type: 'tabs' }])
    await settle()
    expect(renderField).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'layout.0.body',
        schemaPath: 'collection.pages.layout.content._index-0-1.body',
      }),
    )
    expect(rendered).toContainEqual(['heading'])
  })

  it('inside a group whose editor is in form state, leaves the group to Payload', async () => {
    formState['layout.0.more.body'] = { customComponents: { Field: 'editor' }, value: null }
    renderSection([heading, { fields: [body], name: 'more', type: 'group' }])
    await settle()
    expect(renderField).not.toHaveBeenCalled()
    expect(container.querySelector('.pve-server-wrapper')).toBeNull()
  })

  it('in Page settings, comes from the server when its editor is not in form state', async () => {
    formState.body = { value: null }
    act(() =>
      root.render(
        <PageSettingsLevel
          crumbs={[]}
          entitySchemaPrefix="collection.pages"
          fields={[heading, body]}
          heading="Page settings"
          permissions={true}
          readOnly={false}
          schemaPath="pages"
          t={t}
          title="Home"
        />,
      ),
    )
    await settle()
    expect(renderField).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'body', schemaPath: 'collection.pages.body' }),
    )
    expect(container.querySelector('[data-server-field="body"]')).not.toBeNull()
  })
})
