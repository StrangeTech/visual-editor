'use client'

import type { ReactNode } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'

import { Icon } from '../EditorChrome/Icon'

/** A small chevron pointing right, for anything that opens one level down. */
export const Chevron = () => (
  <svg
    aria-hidden="true"
    className="pve-icon pve-panel__chevron"
    fill="none"
    height={16}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.75}
    viewBox="0 0 24 24"
    width={16}
  >
    <path d="m9 6 6 6-6 6" />
  </svg>
)

/** Two sliders: the document's own settings. */
export const SettingsGlyph = () => (
  <svg
    aria-hidden="true"
    className="pve-icon"
    fill="none"
    height={16}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.75}
    viewBox="0 0 24 24"
    width={16}
  >
    <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
    <circle cx="15" cy="8" r="2" />
    <circle cx="9" cy="16" r="2" />
  </svg>
)

export type Crumb = { label: string; onClick: () => void }

/**
 * The head of a level below the page: the way back ("‹ Page / Selected projects", each part a
 * button, the last one level up), then the level's number, name and subtitle, and its actions.
 */
export const LevelHead = ({
  actions,
  crumbs,
  number,
  readOnly = false,
  subtitle,
  t,
  title,
}: {
  actions?: ReactNode
  crumbs: Crumb[]
  number?: string
  /** The editor can't change the page: said under the name, as the fields can't take typing. */
  readOnly?: boolean
  subtitle?: null | string
  t: PveTranslate
  title: string
}) => (
  <header className="pve-panel__head" data-pve-panel-head="">
    <nav
      aria-label={t('pluginVisualEditor:panelCrumb')}
      className="pve-panel__crumb"
      data-pve-panel-crumb=""
    >
      <Icon name="back" size={14} />
      {crumbs.map((crumb, index) => (
        <span className="pve-panel__crumb-part" key={`${index}-${crumb.label}`}>
          {index > 0 ? (
            <span aria-hidden="true" className="pve-panel__crumb-sep">
              /
            </span>
          ) : null}
          <button
            data-pve-panel-back={index === crumbs.length - 1 ? '' : undefined}
            onClick={crumb.onClick}
            type="button"
          >
            {crumb.label}
          </button>
        </span>
      ))}
    </nav>
    <div className="pve-panel__head-row">
      <div className="pve-panel__who">
        <h2 className="pve-panel__title" data-pve-panel-title="">
          {number ? <b className="pve-num">{number}</b> : null}
          <span>{title}</span>
        </h2>
        {subtitle ? <p className="pve-panel__subtitle">{subtitle}</p> : null}
        {readOnly ? <p className="pve-panel__read-only">{t('pluginVisualEditor:readOnly')}</p> : null}
      </div>
      {actions}
    </div>
  </header>
)
