import type { Block, Field } from 'payload'

import { formatLabels } from 'payload/shared'

import type { FieldSchemaLike } from './utils/fieldPaths'

import { rowWordFields } from './utils/rowTitle'

export const PANEL_ROW_LABEL_PATH = '@strangetech/visual-editor/client#PanelRowLabel'

/** A label as one string: its English form where it is translated, nothing where it is a function. */
const labelText = (label: unknown): string | undefined => {
  if (typeof label === 'string' && label) {
    return label
  }
  if (label && typeof label === 'object') {
    const record = label as Record<string, unknown>
    const text = record.en ?? Object.values(record)[0]
    return typeof text === 'string' ? text : undefined
  }
  return undefined
}

const withRowLabels = (fields: Field[]): Field[] => fields.map(withRowLabel)

const withBlockRowLabels = (block: Block): Block => ({
  ...block,
  fields: withRowLabels(block.fields),
})

/**
 * Gives a list without a row label of its own the panel's: in the editor's panel each row
 * shows its first text and opens one level down; elsewhere it reads as Payload's own ("Quote 01").
 * Walks every field, through tabs, groups, rows and the blocks of a blocks field.
 */
const withRowLabel = (field: Field): Field => {
  switch (field.type) {
    case 'array': {
      const fields = withRowLabels(field.fields)
      if (field.admin?.components?.RowLabel) {
        return { ...field, fields }
      }
      const singular = labelText(field.labels?.singular) ?? formatLabels(field.name).singular
      return {
        ...field,
        admin: {
          ...field.admin,
          components: {
            ...field.admin?.components,
            RowLabel: {
              clientProps: { singular, words: rowWordFields(field.fields as FieldSchemaLike[]) },
              path: PANEL_ROW_LABEL_PATH,
            },
          },
        },
        fields,
      }
    }
    case 'blocks':
      return { ...field, blocks: field.blocks.map(withBlockRowLabels) }
    case 'collapsible':
    case 'group':
    case 'row':
      return { ...field, fields: withRowLabels(field.fields) } as Field
    case 'tabs':
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({ ...tab, fields: withRowLabels(tab.fields) })),
      }
    default:
      return field
  }
}

export { withBlockRowLabels, withRowLabels }
