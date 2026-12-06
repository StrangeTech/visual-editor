import type { BlocksMapLike, FieldSchemaLike } from './fieldPaths'

import { resolveDataPath } from './fieldPaths'

export type FormFieldsLike = Record<
  string,
  undefined | { rows?: { blockType?: string; id: string }[]; value?: unknown }
>

type LabelledField = FieldSchemaLike & {
  label?: false | Record<string, string> | string
  maxLength?: number
  required?: boolean
}

/**
 * The fields that read as a section's name, in order of preference: a short caption or label
 * names a section ("Selected projects", "In their words"), then its heading or title.
 */
const TITLE_PATHS = ['caption', 'head.label', 'heading', 'head.heading', 'title', 'label', 'name']

const TITLE_MAX = 60

/** A text value as one plain line: no colour asterisks, no line breaks. */
export const plainLine = (value: string): string =>
  value.replace(/\*/g, '').replace(/\s+/g, ' ').trim()

const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

/** A section's name from its own content: the first caption, label, heading or title it has. */
export const sectionTitle = (fields: FormFieldsLike, rowPath: string): null | string => {
  for (const path of TITLE_PATHS) {
    const value = fields[`${rowPath}.${path}`]?.value
    if (typeof value === 'string' && plainLine(value)) {
      return truncate(plainLine(value), TITLE_MAX)
    }
  }
  return null
}

const humanise = (name: string): string => {
  const spaced = name.replace(/[_-]+/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase()
}

/** A field's label as the form shows it, in English where it is translated. */
export const labelOf = (field: LabelledField): string => {
  if (typeof field.label === 'string' && field.label) {
    return field.label
  }
  if (field.label && typeof field.label === 'object') {
    return field.label.en ?? Object.values(field.label)[0] ?? humanise(field.name ?? '')
  }
  return humanise(field.name ?? '')
}

/** What a field is, for its tag's icon: text, a list, an image or a link. */
export const kindOf = (field: LabelledField): string => {
  if (field.type === 'upload') {
    return 'upload'
  }
  if (field.type === 'array' || field.type === 'blocks') {
    return 'array'
  }
  if (
    field.type === 'group' &&
    (field.name === 'link' ||
      (field.fields ?? []).some((child) => child.name === 'url' || child.name === 'reference'))
  ) {
    return 'link'
  }
  return field.type
}

export type FieldInfo = { kind: string; label: string; maxLength?: number; required?: boolean }

export type ResolveFieldArgs = {
  blocksMap: BlocksMapLike
  fields: FormFieldsLike
  path: string
  schema: FieldSchemaLike[]
}

const blockTypeGetter =
  (fields: FormFieldsLike) =>
  (containerPath: string, rowIndex: number): string | undefined =>
    fields[containerPath]?.rows?.[rowIndex]?.blockType

/** A data path's field: its label, kind and text limit. A row path names its array or blocks field. */
export const fieldInfo = ({
  blocksMap,
  fields,
  path,
  schema,
}: ResolveFieldArgs): FieldInfo | null => {
  const resolved = resolveDataPath({
    blocksMap,
    fields: schema,
    getBlockType: blockTypeGetter(fields),
    path,
  })
  if (!resolved || resolved.rowIndex !== undefined) {
    return null
  }
  const field = resolved.field as LabelledField
  return {
    kind: kindOf(field),
    label: labelOf(field),
    maxLength: field.maxLength,
    ...(field.required ? { required: true } : {}),
  }
}

export type SectionField = { count?: number; label: string; path: string }

/**
 * "In this section": the section's own fields that show on the page, in the page's order, each
 * once. A field inside a group (the heading's label, a link) is listed under its own name; a
 * list says how many items it holds.
 */
export const sectionFields = ({
  blocksMap,
  fields,
  regionPaths,
  rowPath,
  schema,
}: {
  blocksMap: BlocksMapLike
  fields: FormFieldsLike
  regionPaths: string[]
  rowPath: string
  schema: FieldSchemaLike[]
}): SectionField[] => {
  const result: SectionField[] = []
  const seen = new Set<string>()
  const prefix = `${rowPath}.`
  for (const regionPath of regionPaths) {
    if (!regionPath.startsWith(prefix)) {
      continue
    }
    const segments = regionPath.slice(prefix.length).split('.')
    // The field directly under the section; inside an unlisted group, the group's own field
    let path = `${rowPath}.${segments[0]}`
    let info = fieldInfo({ blocksMap, fields, path, schema })
    const top = resolveDataPath({
      blocksMap,
      fields: schema,
      getBlockType: blockTypeGetter(fields),
      path,
    })
    if (
      top?.field.type === 'group' &&
      info?.kind !== 'link' &&
      segments.length > 1 &&
      !/^\d+$/.test(segments[1]!)
    ) {
      path = `${path}.${segments[1]}`
      info = fieldInfo({ blocksMap, fields, path, schema })
    }
    if (!info || seen.has(path)) {
      continue
    }
    seen.add(path)
    const rows = fields[path]?.rows
    result.push({
      count: info.kind === 'array' && rows ? rows.length : undefined,
      label: info.label,
      path,
    })
  }
  return result
}
