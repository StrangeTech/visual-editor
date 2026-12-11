'use client'

import type { FocusEvent, ReactNode } from 'react'

import { useEffect, useMemo, useState } from 'react'

import type { PveRowAnchor } from '../../../core'
import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { FormFieldsLike } from '../../utils/sectionNames'

import { useFormFields } from '../../internal/payload-internals'
import { useLatestCallback } from '../../hooks/useLatestCallback'
import { lineGap } from '../../utils/sectionMove'
import { sectionTitle } from '../../utils/sectionNames'
import { Icon } from '../EditorChrome/Icon'
import { sectionNumber } from '../EditorChrome/sectionActions'
import { Chevron, SettingsGlyph } from './PanelParts'
import { useSectionMove } from './useSectionMove'

type SectionRow = { blockType: string; id: string; title: null | string }

/** "1 Dec 2026", the date the way the admin shows it. */
const shortDate = (value: unknown): null | string => {
  if (typeof value !== 'string' || !value) {
    return null
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * The panel's top level: the page's title, address and date; Page settings; the fields a failed
 * save left broken; every section, numbered and named, from the form's own rows, so the list is
 * there before the page connects and holds sections that draw nothing; Add section at the end, and
 * in the gap the pointer is on, here or on the page. A page with no sections says so; a document
 * with no blocks field can never have one, so nothing here mentions them. A section moves by a
 * drag on its entry or by keyboard, and a drag on the page shows here too; the foot says where it
 * is going.
 */
export const PageLevel = ({
  blockLabels,
  canAdd,
  canMove,
  gap,
  issues,
  onAdd,
  onAddAfter,
  onGapHover,
  onMove,
  onOpenSection,
  onOpenSettings,
  onPaste,
  onShowDrop,
  pageDrop,
  pasteLabel,
  sectionsPath,
  selected,
  settingsLabel,
  settingsSummary,
  t,
  title,
}: {
  blockLabels: Record<string, string>
  /** The editor may add a section. */
  canAdd: boolean
  /** The section at this path may move. */
  canMove: (path: string) => boolean
  /** The gap the page shows its Add section at, by the section above it in the form. */
  gap: null | string
  issues: null | ReactNode
  onAdd: () => void
  /** Add section in the gap under this section. */
  onAddAfter: (path: string) => void
  /** The pointer is on the gap under this section in the list (null: on none), for the page to show. */
  onGapHover: (path: null | string) => void
  /** Moves the section at this path to place `to` among the form's rows. */
  onMove: (path: string, to: number) => void
  onOpenSection: (path: string) => void
  onOpenSettings: () => void
  /** Paste the copied section under the section at this path, or at the end when null. */
  onPaste: (after: null | string) => void
  /** A move here: the page draws its drop line next to this row (null: none). */
  onShowDrop: (anchor: null | PveRowAnchor) => void
  /** A drag on the page, as the page reports it. Untrusted. */
  pageDrop: unknown
  /** "Paste Testimonials" while a copied section is held; null while none is. */
  pasteLabel: null | string
  sectionsPath: null | string
  /** The section selected on the page. */
  selected: null | string
  /** "Page settings", "Post settings". */
  settingsLabel: string
  /** What Page settings holds, in words ("Title, SEO, Page address"). */
  settingsSummary: string
  t: PveTranslate
  title: string
}) => {
  // One string, so the list draws again only when a section's name, kind or place changes
  const signature = useFormFields(([fields]) => {
    if (!sectionsPath) {
      return '[]'
    }
    const form = fields as FormFieldsLike
    const rows = form[sectionsPath]?.rows ?? []
    return JSON.stringify(
      rows.map((row, index): SectionRow => ({
        blockType: row.blockType ?? '',
        id: row.id,
        title: sectionTitle(form, `${sectionsPath}.${index}`),
      })),
    )
  })
  const sections = useMemo(() => JSON.parse(signature) as SectionRow[], [signature])
  const ids = useMemo(() => sections.map((section) => section.id), [sections])
  const nameOf = (section: SectionRow): string =>
    section.title ?? blockLabels[section.blockType] ?? section.blockType

  const move = useSectionMove({
    canMove: (index) => canMove(`${sectionsPath}.${index}`),
    ids,
    onMove: (from, to) => onMove(`${sectionsPath}.${from}`, to),
    onShowDrop,
    pageDrop,
  })
  const moving = move.shown
  const dropGap = moving ? lineGap(moving.from, moving.to) : null
  const movingName = moving && sections[moving.from] ? nameOf(sections[moving.from]!) : null

  // A gap hovered here shows at once; one holding keyboard focus stays when the pointer leaves;
  // the page's own gap shows when the pointer is there instead
  const [hoverGap, setHoverGap] = useState<null | string>(null)
  const [focusGap, setFocusGap] = useState<null | string>(null)
  const hover = (path: null | string): void => {
    setHoverGap(path)
    onGapHover(path ?? focusGap)
  }
  const shownGap = canAdd && !moving ? (focusGap ?? hoverGap ?? gap) : null
  // A gap's buttons hold it open while one of them has focus, Tab between them included, and close
  // it once one is used
  const gapButton = (path: string, run: () => void) => ({
    onBlur: (event: FocusEvent<HTMLButtonElement>) => {
      if (event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) {
        return
      }
      setFocusGap(null)
      onGapHover(hoverGap)
    },
    onClick: () => {
      setFocusGap(null)
      setHoverGap(null)
      onGapHover(null)
      run()
    },
    onFocus: () => {
      setFocusGap(path)
      onGapHover(path)
    },
    type: 'button' as const,
  })
  // The page stops showing the panel's gap when the list goes (a section opened, the picker)
  const leaveGap = useLatestCallback(() => onGapHover(null))
  useEffect(() => leaveGap, [leaveGap])
  const slug = useFormFields(([fields]) => fields.slug?.value)
  const published = useFormFields(([fields]) => fields.publishedAt?.value)
  const meta = [
    typeof slug === 'string' && slug ? `/${slug.replace(/^\/+/, '')}` : null,
    shortDate(published)
      ? t('pluginVisualEditor:publishedOn', { date: shortDate(published)! })
      : null,
  ].filter(Boolean)

  const dropLine = (place: 'above' | 'below') => (
    <div
      aria-hidden="true"
      className={`pve-panel__drop pve-panel__drop--${place}`}
      data-pve-panel-drop=""
    />
  )

  return (
    <div className="pve-panel__level" data-pve-panel-level="page">
      <header className="pve-panel__page-head">
        <h2 className="pve-panel__page-title">{title}</h2>
        {meta.length > 0 ? <p className="pve-panel__subtitle">{meta.join(' · ')}</p> : null}
      </header>
      <div className="pve-panel__scroll">
        {issues ? <div className="pve-panel__issues">{issues}</div> : null}
        <button
          className="pve-panel__settings"
          data-pve-panel-settings=""
          onClick={onOpenSettings}
          type="button"
        >
          <SettingsGlyph />
          <span className="pve-panel__entry-words">
            <span className="pve-panel__entry-title">{settingsLabel}</span>
            {settingsSummary ? <small>{settingsSummary}</small> : null}
          </span>
          <Chevron />
        </button>
        {sectionsPath ? (
          <>
            <div className="pve-panel__group-label">
              <span>{t('pluginVisualEditor:sectionsHeading')}</span>
              <span>{sections.length}</span>
            </div>
            <ol
              className="pve-panel__list"
              data-pve-moving={moving ? '' : undefined}
              ref={move.listRef}
            >
              {sections.map((section, index, all) => {
                const path = `${sectionsPath}.${index}`
                const kind = blockLabels[section.blockType] ?? section.blockType
                return (
                  // A row id seen twice while the form settles keeps both entries apart
                  <li
                    key={
                      all.findIndex((other) => other.id === section.id) === index
                        ? section.id
                        : `${section.id}:${index}`
                    }
                  >
                    {dropGap === index ? dropLine('above') : null}
                    <button
                      aria-current={selected === path ? 'true' : undefined}
                      className="pve-panel__entry"
                      data-pve-moving-entry={moving?.from === index ? '' : undefined}
                      data-pve-panel-entry={path}
                      onClick={() => {
                        if (!move.swallowClick()) {
                          onOpenSection(path)
                        }
                      }}
                      type="button"
                      {...move.entryHandlers(index)}
                    >
                      <b className="pve-num">{sectionNumber(index)}</b>
                      <span className="pve-panel__entry-words">
                        <span className="pve-panel__entry-title">{section.title ?? kind}</span>
                        {section.title ? <small>{kind}</small> : null}
                      </span>
                      <Chevron />
                    </button>
                    {dropGap === all.length && index === all.length - 1 ? dropLine('below') : null}
                    {canAdd && index < all.length - 1 ? (
                      <div
                        className="pve-panel__gap"
                        data-pve-panel-gap-zone={path}
                        onMouseEnter={() => hover(path)}
                        onMouseLeave={() => hover(null)}
                      >
                        {shownGap === path ? (
                          <span className={pasteLabel ? 'pve-panel__gap-pair' : undefined}>
                            <button
                              className="pve-panel__gap-add"
                              data-pve-panel-gap={path}
                              {...gapButton(path, () => onAddAfter(path))}
                            >
                              <Icon name="add" size={14} />
                              {t('pluginVisualEditor:addBlock')}
                            </button>
                            {pasteLabel ? (
                              <button
                                className="pve-panel__gap-add"
                                data-pve-panel-gap-paste={path}
                                {...gapButton(path, () => onPaste(path))}
                              >
                                <Icon name="paste" size={14} />
                                {pasteLabel}
                              </button>
                            ) : null}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ol>
            {sections.length === 0 ? (
              <div className="pve-panel__empty" data-pve-panel-empty="">
                <p>{t('pluginVisualEditor:noSectionsYet')}</p>
                {canAdd ? (
                  <button
                    className="pve-panel__empty-add"
                    data-pve-panel-add=""
                    onClick={onAdd}
                    type="button"
                  >
                    <Icon name="add" size={14} />
                    {t('pluginVisualEditor:addBlock')}
                  </button>
                ) : null}
                {canAdd && pasteLabel ? (
                  <button
                    className="pve-panel__empty-add"
                    data-pve-panel-paste=""
                    onClick={() => onPaste(null)}
                    type="button"
                  >
                    <Icon name="paste" size={14} />
                    {pasteLabel}
                  </button>
                ) : null}
              </div>
            ) : canAdd ? (
              <div className="pve-panel__adds">
                <button className="pve-panel__add" data-pve-panel-add="" onClick={onAdd} type="button">
                  <Icon name="add" size={14} />
                  {t('pluginVisualEditor:addBlock')}
                </button>
                {pasteLabel ? (
                  <button
                    className="pve-panel__add"
                    data-pve-panel-paste=""
                    onClick={() => onPaste(null)}
                    type="button"
                  >
                    <Icon name="paste" size={14} />
                    {pasteLabel}
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      {/* Always there, so a screen reader hears each change to it */}
      <p aria-live="polite" className="pve-panel__foot" data-pve-panel-foot="" role="status">
        {moving && movingName
          ? t('pluginVisualEditor:movingSection', {
              count: String(sections.length),
              name: movingName,
              position: String(moving.to + 1),
            })
          : null}
      </p>
    </div>
  )
}
