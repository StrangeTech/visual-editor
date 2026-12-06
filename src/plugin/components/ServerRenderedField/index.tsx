'use client'

import type { ClientField, SanitizedFieldsPermissions } from 'payload'
import type { ReactNode } from 'react'

import { useEffect, useRef, useState } from 'react'

import type { FieldSchemaLike } from '../../utils/fieldPaths'

import { getFieldPaths } from 'payload/shared'

import { LOG_PREFIX } from '../../../core/protocol'
import {
  FieldPathContext,
  RenderFields,
  ShimmerEffect,
  useFormFields,
  useServerFunctions,
} from '../../internal/payload-internals'

/**
 * Fallback for fields whose editing UI only exists as a server-rendered custom
 * component that is not (yet) in form state — the stock client RichTextField
 * renders null. Fetches the component via the `render-field` server function
 * (the Lexical RenderLexical pattern); without a value override it binds to the
 * surrounding Form through FieldPathContext. Shared by the popover and the panel,
 * through `FieldsWithServerFallback`. A failed request shows nothing rather than
 * a loader for good.
 */
export const ServerRenderedField = ({ path, schemaPath }: { path: string; schemaPath: string }) => {
  const { _internal_renderField } = useServerFunctions()
  const initialValue = useFormFields(([fields]) => fields?.[path]?.value)
  const [node, setNode] = useState<ReactNode>(undefined)
  const requested = useRef(false)

  useEffect(() => {
    if (requested.current) {
      return
    }
    requested.current = true
    void _internal_renderField({ initialValue, path, schemaPath })
      .then((result) => {
        setNode(result?.Field ?? null)
      })
      .catch((error: unknown) => {
        console.error(`${LOG_PREFIX} Could not render the field ${path}.`, error)
        setNode(null)
      })
  }, [_internal_renderField, initialValue, path, schemaPath])

  if (node === undefined) {
    return <ShimmerEffect height="8rem" />
  }
  return <FieldPathContext value={path}>{node}</FieldPathContext>
}

/** A rich-text field whose editor isn't in form state: Payload's client field would draw nothing. */
export const needsServerRender = (field: FieldSchemaLike, customField: unknown): boolean =>
  field.type === 'richText' && customField === undefined

const withoutName = ({ name, ...rest }: FieldSchemaLike & { label?: unknown }) =>
  name ? { name, ...rest } : rest

/** Where a field sits: its form path, its schema path, and its index path for unnamed fields. */
type Place = { indexPath: string; path: string; schemaPath: string }

/**
 * A field's place under its parent, as Payload's RenderFields and its schema map work it out:
 * unnamed rows, collapsibles and tabs add `_index-` segments to the schema path, not the form path.
 */
const placeOf = (field: FieldSchemaLike, index: number, parent: Place): Place => {
  const { indexPath, path, schemaPath } = getFieldPaths({
    // A field without a name must not carry the key at all: getFieldPaths checks `'name' in field`
    field: withoutName(field) as never,
    index,
    parentIndexPath: parent.indexPath,
    parentPath: parent.path,
    parentSchemaPath: parent.schemaPath,
  })
  return { indexPath, path, schemaPath }
}

/** A wrapper's lists of fields with each one's parent place: a group's or row's one, a tab each. */
const childrenOf = (
  field: FieldSchemaLike & { label?: unknown },
  place: Place,
): { fields: FieldSchemaLike[]; label?: unknown; parent: Place }[] => {
  switch (field.type) {
    case 'collapsible':
    case 'row':
      return [{ fields: field.fields ?? [], parent: place }]
    case 'group':
      // A named group holds its own data, so its fields' index paths start again
      return [
        {
          fields: field.fields ?? [],
          parent: field.name ? { ...place, indexPath: '' } : place,
        },
      ]
    case 'tabs':
      return (field.tabs ?? []).map((tab, index) => {
        const tabField = withoutName({ ...tab, type: 'tab' } as FieldSchemaLike)
        const tabPlace = placeOf(tabField as FieldSchemaLike, index, place)
        return {
          fields: tab.fields,
          label: (tab as { label?: unknown }).label,
          parent: tab.name ? { ...tabPlace, indexPath: '' } : tabPlace,
        }
      })
    default:
      return []
  }
}

type FormStateLike = Record<string, { customComponents?: { Field?: unknown } } | undefined> | undefined

/** A rich-text field without its editor here, or a group, row, collapsible or tab holding one. */
const holdsMissingEditor = (field: FieldSchemaLike, place: Place, state: FormStateLike): boolean =>
  field.type === 'richText'
    ? Boolean(field.name) && needsServerRender(field, state?.[place.path]?.customComponents?.Field)
    : childrenOf(field, place).some(({ fields, parent }) =>
        fields.some((child, index) =>
          holdsMissingEditor(child, placeOf(child, index, parent), state),
        ),
      )

/** A label as one string: its English form where it is translated, nothing where it is a function. */
const labelText = (label: unknown): string | undefined => {
  if (typeof label === 'string' && label) {
    return label
  }
  if (label && typeof label === 'object') {
    const text = (label as Record<string, unknown>).en ?? Object.values(label)[0]
    return typeof text === 'string' ? text : undefined
  }
  return undefined
}

/** A named group's permissions for its own fields, as Payload's GroupField passes them on. */
const permissionsWithin = (
  field: FieldSchemaLike,
  permissions: SanitizedFieldsPermissions,
): SanitizedFieldsPermissions => {
  if (!field.name || permissions === true) {
    return permissions
  }
  const own = (permissions as Record<string, unknown> | undefined)?.[field.name]
  return own === true ? true : ((own as { fields?: SanitizedFieldsPermissions } | undefined)?.fields ?? {})
}

export type FieldsWithServerFallbackProps = {
  fields: FieldSchemaLike[]
  /** The fields' index path under an unnamed parent; empty at a level's top. */
  parentIndexPath?: string
  parentPath: string
  parentSchemaPath: string
  permissions: SanitizedFieldsPermissions
  readOnly: boolean
  /**
   * The fields' parent as Payload's render-field function names it: `collection.pages` for the
   * document's own fields, `collection.pages.layout.hero` for a section's.
   */
  renderSchemaPath: string
}

/**
 * The fields of a popover or a panel level through Payload's RenderFields, except a rich-text
 * field whose editor isn't in form state, which comes from the server in its place. One inside a
 * group, row, collapsible or tabs takes its wrapper with it: the wrapper's fields are drawn here
 * the same way, under its label. Each run of other fields keeps its indexes (the rest of the list
 * is passed as null, which RenderFields skips), so unnamed rows and collapsibles keep their paths.
 * Decided once, on mount: flipping strategies mid-edit would remount the editor.
 */
export const FieldsWithServerFallback = ({
  fields,
  parentIndexPath = '',
  parentPath,
  parentSchemaPath,
  permissions,
  readOnly,
  renderSchemaPath,
}: FieldsWithServerFallbackProps) => {
  const parent: Place = { indexPath: parentIndexPath, path: parentPath, schemaPath: parentSchemaPath }
  const renderParent: Place = { ...parent, schemaPath: renderSchemaPath }
  const missing = useFormFields(([state]) =>
    fields
      .flatMap((field, index) =>
        holdsMissingEditor(field, placeOf(field, index, parent), state as FormStateLike)
          ? [index]
          : [],
      )
      .join(','),
  )
  const [serverRendered] = useState(
    () => new Set((missing ?? '').split(',').filter(Boolean).map(Number)),
  )

  const run = (from: number, to: number): ReactNode => (
    <RenderFields
      fields={
        (from === 0 && to === fields.length
          ? fields
          : fields.map((field, index) => (index >= from && index < to ? field : null))) as unknown as ClientField[]
      }
      forceRender
      key={`fields-${from}`}
      parentIndexPath={parentIndexPath}
      parentPath={parentPath}
      parentSchemaPath={parentSchemaPath}
      permissions={permissions}
      readOnly={readOnly}
    />
  )

  /** A field drawn here rather than by RenderFields: a rich-text editor, or a wrapper round one. */
  const drawn = (field: FieldSchemaLike, index: number): ReactNode => {
    const place = placeOf(field, index, parent)
    const renderPlace = placeOf(field, index, renderParent)
    if (field.type === 'richText') {
      return (
        <ServerRenderedField key={place.path} path={place.path} schemaPath={renderPlace.schemaPath} />
      )
    }
    const renderChildren = childrenOf(field, renderPlace)
    const label = labelText((field as { label?: unknown }).label)
    return (
      <div
        className={`field-type pve-server-wrapper pve-server-wrapper--${field.type}`}
        data-pve-server-wrapper={place.schemaPath}
        key={place.schemaPath}
      >
        {label ? <div className="pve-server-wrapper__label">{label}</div> : null}
        {childrenOf(field, place).map((child, tab) => {
          const tabLabel = labelText(child.label)
          return (
            <div className="pve-server-wrapper__fields" key={tab}>
              {tabLabel ? <div className="pve-server-wrapper__label">{tabLabel}</div> : null}
              <FieldsWithServerFallback
                fields={child.fields}
                parentIndexPath={child.parent.indexPath}
                parentPath={child.parent.path}
                parentSchemaPath={child.parent.schemaPath}
                permissions={permissionsWithin(field, permissions)}
                readOnly={readOnly}
                renderSchemaPath={renderChildren[tab]!.parent.schemaPath}
              />
            </div>
          )
        })}
      </div>
    )
  }

  if (serverRendered.size === 0) {
    return run(0, fields.length)
  }
  const parts: ReactNode[] = []
  let start = 0
  fields.forEach((field, index) => {
    if (!serverRendered.has(index)) {
      return
    }
    if (start < index) {
      parts.push(run(start, index))
    }
    parts.push(drawn(field, index))
    start = index + 1
  })
  if (start < fields.length) {
    parts.push(run(start, fields.length))
  }
  return <>{parts}</>
}
