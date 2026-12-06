import type { FieldSchemaLike, TabSchemaLike } from './fieldPaths'

/** Fields whose own `fields` belong to the document's level: wrappers and groups, never a list's rows. */
const NESTS = new Set(['collapsible', 'group', 'row'])

/**
 * Page settings: the document's fields without its sections. Drops the blocks field the panel lists
 * as sections (`sectionsFieldPath`), however deep in rows, collapsibles, groups and tabs, and any
 * wrapper, group or tab left with nothing in it. Any other blocks field at the document's level
 * stays, so it can still be edited in the full-screen view. An array or blocks field is kept whole:
 * blocks inside its rows belong to the row. Returns new objects and leaves `fields` as it was.
 */
export const pageSettingsFields = (fields: FieldSchemaLike[]): FieldSchemaLike[] =>
  withoutSections(fields, sectionsFieldPath(fields), '')

const withoutSections = (
  fields: FieldSchemaLike[],
  sections: null | string,
  parent: string,
): FieldSchemaLike[] => {
  const join = (name: string | undefined): string =>
    name ? (parent ? `${parent}.${name}` : name) : parent
  const kept: FieldSchemaLike[] = []
  for (const field of fields) {
    if (field.type === 'blocks' && field.name && join(field.name) === sections) {
      continue
    }
    if (field.type === 'tabs' && field.tabs) {
      const tabs = field.tabs
        .map(
          (tab): TabSchemaLike => ({
            ...tab,
            fields: withoutSections(tab.fields, sections, join(tab.name)),
          }),
        )
        .filter((tab) => tab.fields.length > 0)
      if (tabs.length > 0) {
        kept.push({ ...field, tabs })
      }
      continue
    }
    if (NESTS.has(field.type) && field.fields) {
      const inner = withoutSections(
        field.fields,
        sections,
        field.type === 'group' ? join(field.name) : parent,
      )
      if (inner.length > 0) {
        kept.push({ ...field, fields: inner })
      }
      continue
    }
    kept.push(field)
  }
  return kept
}

/**
 * The data path of the document's sections: its first blocks field at the document's own level
 * (`layout`, or `content.layout` inside a named tab or group). Null when it has none.
 */
export const sectionsFieldPath = (fields: FieldSchemaLike[], parent = ''): null | string => {
  const join = (name: string | undefined): string =>
    name ? (parent ? `${parent}.${name}` : name) : parent
  for (const field of fields) {
    if (field.type === 'blocks' && field.name) {
      return join(field.name)
    }
    if (field.type === 'tabs' && field.tabs) {
      for (const tab of field.tabs) {
        const found = sectionsFieldPath(tab.fields, join(tab.name))
        if (found) {
          return found
        }
      }
    }
    if (NESTS.has(field.type) && field.fields) {
      const found = sectionsFieldPath(
        field.fields,
        field.type === 'group' ? join(field.name) : parent,
      )
      if (found) {
        return found
      }
    }
  }
  return null
}
