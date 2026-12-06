'use client'

import type { PveSectionAction, PveSectionOps } from '../../../core'
import type { SanitizedFieldsPermissions } from 'payload'
import type { ReactNode } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { PopoverTarget } from '../../utils/popoverTarget'
import type { Crumb } from './PanelParts'

import { Popup, useFormFields } from '../../internal/payload-internals'
import { hasFieldsToEdit } from '../../utils/fieldsToEdit'
import { sectionTitle, type FormFieldsLike } from '../../utils/sectionNames'
import { Icon } from '../EditorChrome/Icon'
import { PanelFields } from './PanelFields'
import { LevelHead } from './PanelParts'

/**
 * A section, one level down: its number, its block's name and its own title, its actions (Move up,
 * Move down, Duplicate, Remove, and More with Add section above and below, Copy and Paste below),
 * then its fields at panel width. Lists inside it show each row by title; a row opens one
 * level further. An editor who can't change the page gets the fields read only and no actions. A
 * block with no fields says so.
 */
export const SectionLevel = ({
  canPaste = false,
  issues,
  crumbs,
  entitySchemaPrefix,
  kind,
  onAction,
  ops,
  path,
  permissions,
  readOnly,
  t,
  target,
}: {
  /** A copied section is held. */
  canPaste?: boolean
  /** The fields a failed save left broken, kept at the top of every level until they are fixed. */
  issues?: null | ReactNode
  crumbs: Crumb[]
  /** `collection.pages` or `global.footer`: where Payload's render-field function finds a field. */
  entitySchemaPrefix: string
  /** The block's own name ("Link list"). */
  kind: string
  onAction: (action: PveSectionAction) => void
  /** What the page allows on this section; null when the page doesn't draw it. */
  ops: null | PveSectionOps
  path: string
  permissions: SanitizedFieldsPermissions
  readOnly: boolean
  t: PveTranslate
  target: PopoverTarget
}) => {
  const title = useFormFields(([fields]) => sectionTitle(fields as FormFieldsLike, path))
  const index = Number(path.split('.').pop())
  const count = useFormFields(
    ([fields]) => (fields as FormFieldsLike)[path.slice(0, path.lastIndexOf('.'))]?.rows?.length ?? 0,
  )
  const number = String(index + 1).padStart(2, '0')
  const shown = !readOnly && ops !== null && Object.values(ops).some(Boolean)

  const action = (
    name: PveSectionAction,
    label: string,
    icon: 'down' | 'duplicate' | 'remove' | 'up',
    disabled: boolean,
  ) => (
    <button
      aria-label={label}
      className="pve-panel__action"
      disabled={disabled}
      onClick={() => onAction(name)}
      title={label}
      type="button"
    >
      <Icon name={icon} size={16} />
    </button>
  )

  const actions = shown ? (
    <div
      aria-label={t('pluginVisualEditor:sectionActions')}
      className="pve-panel__actions"
      data-pve-panel-actions=""
      role="group"
    >
      {action('move-up', t('pluginVisualEditor:moveUp'), 'up', !ops.move || index === 0)}
      {action(
        'move-down',
        t('pluginVisualEditor:moveDown'),
        'down',
        !ops.move || index >= count - 1,
      )}
      {action('duplicate', t('pluginVisualEditor:duplicateBlock'), 'duplicate', !ops.duplicate)}
      {action('remove', t('pluginVisualEditor:removeBlock'), 'remove', !ops.remove)}
      <Popup
        button={
          <>
            <Icon name="more" size={16} />
            <span className="pve-visually-hidden">{t('pluginVisualEditor:more')}</span>
          </>
        }
        buttonClassName="pve-panel__action"
        className="pve-panel__more"
        horizontalAlign="right"
        noBackground
        render={({ close }) => (
          <div className="pve-more-menu pve-panel-more">
            {(['add-above', 'add-below'] as const).map((key) => (
              <button
                className="pve-more-menu__item"
                disabled={!ops.add}
                key={key}
                onClick={() => {
                  close()
                  onAction(key)
                }}
                type="button"
              >
                <Icon name={key} size={16} />
                {t(
                  key === 'add-above'
                    ? 'pluginVisualEditor:addSectionAbove'
                    : 'pluginVisualEditor:addSectionBelow',
                )}
              </button>
            ))}
            <button
              className="pve-more-menu__item"
              onClick={() => {
                close()
                onAction('copy')
              }}
              type="button"
            >
              <Icon name="copy" size={16} />
              {t('pluginVisualEditor:copySection')}
            </button>
            <button
              className="pve-more-menu__item"
              disabled={!ops.add || !canPaste}
              onClick={() => {
                close()
                onAction('paste-below')
              }}
              type="button"
            >
              <Icon name="paste" size={16} />
              {t('pluginVisualEditor:pasteBelow')}
            </button>
          </div>
        )}
        size="fit-content"
      />
    </div>
  ) : null

  return (
    <div className="pve-panel__level" data-pve-panel-level="section" data-pve-panel-path={path}>
      <LevelHead readOnly={readOnly}
        actions={actions}
        crumbs={crumbs}
        number={number}
        subtitle={title}
        t={t}
        title={kind}
      />
      <div className="pve-panel__scroll">
        {issues ? <div className="pve-panel__issues">{issues}</div> : null}
        {hasFieldsToEdit(target.fields, permissions) ? (
          <PanelFields
            fields={target.fields}
            parentPath={target.parentPath}
            parentSchemaPath={target.parentSchemaPath}
            permissions={permissions}
            readOnly={readOnly}
            renderSchemaPath={`${entitySchemaPrefix}.${target.parentSchemaPath}`}
          />
        ) : (
          // A block with no fields of its own (a spacer) still has its actions above
          <p className="pve-panel__empty" data-pve-panel-nothing="">
            {t('pluginVisualEditor:nothingToEdit')}
          </p>
        )}
      </div>
    </div>
  )
}
