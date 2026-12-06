'use client'

import type { SanitizedFieldsPermissions } from 'payload'
import type { ReactNode } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { PopoverTarget } from '../../utils/popoverTarget'
import type { Crumb } from './PanelParts'

import { useFormFields } from '../../internal/payload-internals'
import { rowTitle } from '../../utils/rowTitle'
import { fallbackRowLabel } from '../PanelRowLabel/index'
import { PanelFields } from './PanelFields'
import { LevelHead } from './PanelParts'

/** The data under `path` in the form, rebuilt from its flat keys: what the row label reads. */
const rowData = (fields: Record<string, { value?: unknown } | undefined>, path: string) => {
  const prefix = `${path}.`
  const data: Record<string, unknown> = {}
  for (const [key, state] of Object.entries(fields)) {
    if (key.startsWith(prefix) && !key.slice(prefix.length).includes('.')) {
      data[key.slice(prefix.length)] = state?.value
    }
  }
  return data
}

/**
 * A row of a section's list, one level further down: "Page / Selected projects" above, the row's
 * title and where it is in its list, then its fields at panel width.
 */
export const RowLevel = ({
  issues,
  crumbs,
  entitySchemaPrefix,
  path,
  permissions,
  readOnly,
  singular,
  t,
  target,
  words,
}: {
  /** The fields a failed save left broken, kept at the top of every level until they are fixed. */
  issues?: null | ReactNode
  crumbs: Crumb[]
  /** `collection.pages` or `global.footer`: where Payload's render-field function finds a field. */
  entitySchemaPrefix: string
  path: string
  permissions: SanitizedFieldsPermissions
  readOnly: boolean
  /** The list's name for one row ("row", "quote"). */
  singular: string
  t: PveTranslate
  target: PopoverTarget
  /** The row's word fields, what its title is read from. */
  words: string[]
}) => {
  const index = Number(path.split('.').pop())
  const container = path.slice(0, path.lastIndexOf('.'))
  const title = useFormFields(([fields]) => rowTitle(rowData(fields, path), words))
  const count = useFormFields(([fields]) => fields[container]?.rows?.length ?? 0)
  const label = fallbackRowLabel(singular, index)
  // "Quote 2": the row's place in its list, as the crumb names it
  const place = `${singular.charAt(0).toUpperCase()}${singular.slice(1)} ${index + 1}`
  return (
    <div className="pve-panel__level" data-pve-panel-level="row" data-pve-panel-path={path}>
      <LevelHead readOnly={readOnly}
        crumbs={crumbs}
        subtitle={t('pluginVisualEditor:rowOf', {
          count,
          label: label.replace(/ \d+$/, ''),
          number: index + 1,
        })}
        t={t}
        title={title ?? place}
      />
      <div className="pve-panel__scroll">
        {issues ? <div className="pve-panel__issues">{issues}</div> : null}
        <PanelFields
          fields={target.fields}
          parentPath={target.parentPath}
          parentSchemaPath={target.parentSchemaPath}
          permissions={permissions}
          readOnly={readOnly}
          renderSchemaPath={`${entitySchemaPrefix}.${target.parentSchemaPath}`}
        />
      </div>
    </div>
  )
}
