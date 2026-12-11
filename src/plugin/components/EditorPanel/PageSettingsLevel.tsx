'use client'

import type { SanitizedFieldsPermissions } from 'payload'
import type { ReactNode } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { FieldSchemaLike } from '../../utils/fieldPaths'
import type { Crumb } from './PanelParts'

import { PanelFields } from './PanelFields'
import { LevelHead } from './PanelParts'

/**
 * Page settings ("Post settings" on a post), a level of its own: the document's fields without its
 * sections (its title, address, date and search fields), at panel width.
 */
export const PageSettingsLevel = ({
  issues,
  crumbs,
  entitySchemaPrefix,
  fields,
  heading,
  permissions,
  readOnly,
  schemaPath,
  t,
  title,
}: {
  /** The fields a failed save left broken, kept at the top of every level until they are fixed. */
  issues?: null | ReactNode
  crumbs: Crumb[]
  /** `collection.pages` or `global.footer`: where Payload's render-field function finds a field. */
  entitySchemaPrefix: string
  fields: FieldSchemaLike[]
  /** The level's name: "Page settings", "Post settings". */
  heading: string
  permissions: SanitizedFieldsPermissions
  readOnly: boolean
  /** The collection or global's slug: the root of every schema path in its form. */
  schemaPath: string
  t: PveTranslate
  title: string
}) => (
  <div className="pve-panel__level" data-pve-panel-level="settings">
    <LevelHead readOnly={readOnly}
      crumbs={crumbs}
      subtitle={title}
      t={t}
      title={heading}
    />
    <div className="pve-panel__scroll">
      {issues ? <div className="pve-panel__issues">{issues}</div> : null}
      <PanelFields
        fields={fields}
        parentPath=""
        parentSchemaPath={schemaPath}
        permissions={permissions}
        readOnly={readOnly}
        renderSchemaPath={entitySchemaPrefix}
      />
    </div>
  </div>
)
