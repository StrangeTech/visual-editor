import type { FieldSchemaLike } from './fieldPaths'

import { plainLine } from './sectionNames'

/** Fields whose value is a row's own words; a radio or select value is a setting, not a name. */
const WORDS = new Set(['email', 'text', 'textarea'])

/** Fields that keep their children's data at the row's own level. */
const FLAT = new Set(['collapsible', 'row'])

/**
 * The names of a list row's word fields, in schema order: what a row's title is read from.
 * Looks through rows, collapsibles and unnamed tabs, whose fields sit at the row's level.
 */
export const rowWordFields = (fields: FieldSchemaLike[] | undefined): string[] =>
  (fields ?? []).flatMap((field): string[] => {
    // Payload gives every list row a hidden `id` text field: a new row with no words of its own
    // would be named by it
    if ((field as { admin?: { hidden?: boolean } }).admin?.hidden) {
      return []
    }
    if (WORDS.has(field.type) && field.name) {
      return [field.name]
    }
    if (FLAT.has(field.type)) {
      return rowWordFields(field.fields)
    }
    if (field.type === 'tabs') {
      return (field.tabs ?? []).flatMap((tab) => (tab.name ? [] : rowWordFields(tab.fields)))
    }
    return []
  })

/** Keys a row holds that are never its words. */
const BOOKKEEPING = new Set(['blockName', 'blockType', 'id'])

/** A first text this short (a figure, a number) reads as a name only with the text after it. */
const SHORT = 12

/**
 * A row's name from its own words: its first text, on one line, or its first two ("38 · Buildings
 * completed") when the first is a figure too short to name it. With the row's word fields
 * (`rowWordFields`), only those are read, in schema order; without them, any string but bookkeeping.
 */
export const rowTitle = (data: unknown, words?: string[]): null | string => {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  const record = data as Record<string, unknown>
  const entries: [string, unknown][] =
    words && words.length > 0
      ? words.map((name) => [name, record[name]])
      : Object.entries(record).filter(([key]) => !BOOKKEEPING.has(key))
  const texts = entries
    .filter(([, value]) => typeof value === 'string' && plainLine(value))
    .map(([, value]) => plainLine(value as string))
  if (texts.length === 0) {
    return null
  }
  return texts[0]!.length <= SHORT && texts[1] ? `${texts[0]} · ${texts[1]}` : texts[0]!
}
