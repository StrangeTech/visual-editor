import type { BlocksMapLike, FieldSchemaLike } from './fieldPaths'

import { resolveDataPath } from './fieldPaths'

type LabelLike = unknown

/** A label as words: a string as it is, a translated label in its first language. */
const words = (label: LabelLike): string => {
  if (typeof label === 'string') {
    return label
  }
  const first = label && typeof label === 'object' ? Object.values(label)[0] : undefined
  return typeof first === 'string' ? first : ''
}

/**
 * What each empty list on the page says: its Add button in the list's own words ("Add
 * quote"), and a note ("No quotes yet"). The document's own list of sections gets the button only:
 * the panel already says the page has none.
 */
export const listLabels = ({
  blocksMap,
  containers,
  getBlockType,
  schema,
  sectionsPath,
  t,
}: {
  blocksMap?: BlocksMapLike
  /** Form paths of the lists the page marks. */
  containers: string[]
  getBlockType: (containerPath: string, rowIndex: number) => string | undefined
  schema: FieldSchemaLike[]
  sectionsPath: null | string
  t: (key: 'fields:addLabel' | 'pluginVisualEditor:noRowsYet', vars?: Record<string, number | string>) => string
}): Record<string, { add: string; empty?: string }> => {
  const labels: Record<string, { add: string; empty?: string }> = {}
  for (const path of new Set(containers)) {
    const field = resolveDataPath({ blocksMap, fields: schema, getBlockType, path })?.field as
      | (FieldSchemaLike & { labels?: { plural?: LabelLike; singular?: LabelLike } })
      | undefined
    if (!field || (field.type !== 'array' && field.type !== 'blocks')) {
      continue
    }
    const singular = words(field.labels?.singular)
    const plural = words(field.labels?.plural)
    if (!singular) {
      continue
    }
    const add = t('fields:addLabel', { label: singular })
    labels[path] =
      path === sectionsPath || !plural ? { add } : { add, empty: t('pluginVisualEditor:noRowsYet', { label: plural }) }
  }
  return labels
}
