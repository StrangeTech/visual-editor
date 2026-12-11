'use client'

import type { PveOutline, PveRowAnchor, PveSectionAction, PveSectionOps } from '../../../core'
import type { SanitizedFieldsPermissions } from 'payload'
import type { ReactNode } from 'react'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { FormRowsLike } from '../../utils/blockOps'
import type { DocumentWords } from '../../utils/documentWords'
import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { Crumb } from './PanelParts'
import type { PanelLevelState } from './usePanelLevel'

import { useFormFields } from '../../internal/payload-internals'
import { resolveDataPath } from '../../utils/fieldPaths'
import { rowWordFields } from '../../utils/rowTitle'
import { fieldElementId } from '../../utils/formFocus'
import { FIELD_FOCUS_TIMEOUT_MS, focusFieldWhenReady } from '../../utils/popoverFocus'
import { resolvePopoverPermissions, resolvePopoverTarget } from '../../utils/popoverTarget'
import { sectionTitle, type FormFieldsLike } from '../../utils/sectionNames'
import { focusFirstTextWhenReady } from './focusText'
import { PageLevel } from './PageLevel'
import { PageSettingsLevel } from './PageSettingsLevel'
import { PanelRowsContext } from './panelContext'
import { RowLevel } from './RowLevel'
import { SectionLevel } from './SectionLevel'
import { TypingMarker } from './TypingMarker'

export type EditorPanelProps = {
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  canEdit: boolean
  /** `collection.pages` or `global.footer`: where Payload's render-field function finds a field. */
  entitySchemaPrefix: string
  /** The document's permissions on its fields, which decide what each level may change. */
  fieldPermissions: SanitizedFieldsPermissions | undefined
  /** The gap the page shows its Add section in, by the section above it in the form. */
  gap: null | string
  /** What the panel calls the document: "Page", "Post". */
  docWords: DocumentWords
  /** Adds the first section to a page with none; null when the editor may not. */
  onAddFirst: (() => void) | null
  getFields: () => FormRowsLike
  /** The fields a failed save left broken, listed at the top of the page level. */
  issues: null | ReactNode
  /** What the page reports: its sections as drawn, what may be done to each, the selection. */
  outline: null | PveOutline
  /** A section being dragged on the page, as the page reports it. */
  pageDrop: unknown
  panel: PanelLevelState
  /** The pointer is on the panel's gap under this section (null: none), for the page to show. */
  onGapHover: (path: null | string) => void
  /** Moves the section at this path to place `to` among the form's rows. */
  onMoveSection: (path: string, to: number) => void
  /** A section moving in the list: the page draws its drop line next to this row (null: none). */
  onShowDrop: (anchor: null | PveRowAnchor) => void
  /** Selects a section on the page and opens it here. */
  onOpenSection: (path: string) => void
  /** An action from a section's head, for the section at this path in the form. */
  onSectionAction: (path: string, action: PveSectionAction) => void
  /** What may be done to the section at this path in the form; null when nothing may be. */
  opsFor: (path: string) => null | PveSectionOps
  /** Paste the copied section under the section at this path, or at the end when null. */
  onPaste: (after: null | string) => void
  /** "Paste Testimonials" while a copied section is held; null while none is. */
  pasteLabel: null | string
  schemaFields: FieldSchemaLike[]
  /** The collection or global's slug, the root of its schema paths. */
  schemaRoot: string
  sectionsPath: null | string
  /** The section selected on the page, by its path in the form. */
  selected: null | string
  /** The document's fields without its sections: Page settings, or "Post settings". */
  settingsFields: FieldSchemaLike[]
  settingsSummary: string
  t: PveTranslate
  title: string
  /** The field being typed on the page: marked by it here, when this level shows it. */
  typingPath?: null | string
}

/**
 * The editor's one panel: 380px on the left, under the bar, always open. It
 * drills in a level at a time: the page (its settings and the list of sections), then a section,
 * then a row of one of its lists. It replaces the rail, the dock and the side form.
 */
export const EditorPanel = ({
  blockLabels,
  blocksMap,
  canEdit,
  docWords,
  entitySchemaPrefix,
  fieldPermissions,
  gap,
  getFields,
  issues,
  onAddFirst,
  onGapHover,
  onMoveSection,
  onOpenSection,
  onPaste,
  onSectionAction,
  onShowDrop,
  opsFor,
  outline,
  pageDrop,
  panel,
  pasteLabel,
  schemaFields,
  schemaRoot,
  sectionsPath,
  selected,
  settingsFields,
  settingsSummary,
  t,
  title,
  typingPath = null,
}: EditorPanelProps) => {
  const ref = useRef<HTMLElement>(null)
  const { focus, level } = panel

  // A level opened by a pointer focuses its first field without the keyboard's ring, until a key is
  // pressed
  const pointerRef = useRef(false)
  const [quietFocus, setQuietFocus] = useState(false)
  useEffect(() => {
    const onPointer = (): void => {
      pointerRef.current = true
    }
    const onKey = (): void => {
      pointerRef.current = false
      setQuietFocus(false)
    }
    document.addEventListener('pointerdown', onPointer, { capture: true })
    document.addEventListener('keydown', onKey, { capture: true })
    return () => {
      document.removeEventListener('pointerdown', onPointer, { capture: true })
      document.removeEventListener('keydown', onKey, { capture: true })
    }
  }, [])

  useLayoutEffect(() => {
    const root = ref.current
    if (!focus || !root) {
      return
    }
    setQuietFocus(pointerRef.current)
    if ('selector' in focus.target) {
      root.querySelector<HTMLElement>(focus.target.selector)?.focus({ preventScroll: false })
      return
    }
    const fields = root.querySelector<HTMLElement>('[data-pve-panel-fields]')
    if (!fields) {
      return
    }
    if ('field' in focus.target) {
      return focusFieldWhenReady(fields)
    }
    if ('text' in focus.target) {
      return focusFirstTextWhenReady(fields, root)
    }
    // One field: Payload draws a level's fields as they come into view, so wait for it, then
    // bring it into view and focus it (a field with nothing to focus, an empty upload, is shown)
    const id = fieldElementId(focus.target.path)
    let stop = (): void => {}
    const find = (): boolean => {
      const field =
        fields.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`) ??
        fields.querySelector<HTMLElement>(`[id^="${CSS.escape(id)}__"]`)
      if (!field) {
        return false
      }
      field.scrollIntoView({ block: 'center' })
      stop = focusFieldWhenReady(field.closest<HTMLElement>('.field-type') ?? field)
      return true
    }
    if (find()) {
      return () => stop()
    }
    const observer = new MutationObserver(() => {
      if (find()) {
        observer.disconnect()
      }
    })
    observer.observe(fields, { childList: true, subtree: true })
    const timer = setTimeout(() => observer.disconnect(), FIELD_FOCUS_TIMEOUT_MS)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      stop()
    }
    // One request, one focus
  }, [focus?.request])

  // Payload's own "Add quote" in a list here opens the quote it adds, as Add section does
  useEffect(() => {
    const root = ref.current
    if (!root) {
      return
    }
    const onClick = (event: MouseEvent): void => {
      const button = (event.target as Element | null)?.closest?.('.array-field__add-row')
      const list = button?.closest('.array-field')
      const id = list?.id
      if (!button || !id?.startsWith('field-')) {
        return
      }
      const path = id.slice('field-'.length).replace(/__/g, '.')
      panel.openAdded(path, (getFields()[path]?.rows ?? []).map((row) => row.id))
    }
    root.addEventListener('click', onClick, { capture: true })
    return () => root.removeEventListener('click', onClick, { capture: true })
  }, [getFields, panel.openAdded])

  const rows = useMemo(() => ({ openRow: panel.openRow }), [panel.openRow])
  // Add section goes after the form's last row, drawn or not, through the same action as its head
  const rowCount = useFormFields(([fields]) =>
    sectionsPath ? (fields[sectionsPath]?.rows?.length ?? 0) : 0,
  )
  const lastPath = sectionsPath && rowCount > 0 ? `${sectionsPath}.${rowCount - 1}` : null
  const readOnly = !canEdit

  // The levels' crumbs: the page, then Page settings or the section by its title, then its rows
  const sectionPath = 'path' in level ? panel.sectionOf(level.path) : null
  const sectionName = useFormFields(([fields]) =>
    sectionPath ? sectionTitle(fields as FormFieldsLike, sectionPath) : null,
  )
  const getBlockType = (containerPath: string, rowIndex: number): string | undefined =>
    getFields()[containerPath]?.rows?.[rowIndex]?.blockType
  const kindOf = (path: string): string => {
    const index = Number(path.split('.').pop())
    const blockType = getBlockType(path.slice(0, path.lastIndexOf('.')), index) ?? ''
    return blockLabels[blockType] ?? blockType
  }
  const toPage: Crumb = { label: docWords.name, onClick: () => panel.back(1) }
  const crumbsTo = (depth: number): Crumb[] => [
    toPage,
    ...panel.stack.slice(1, depth).flatMap((above, index): Crumb[] =>
      above.kind === 'section'
        ? [{ label: sectionName ?? kindOf(above.path), onClick: () => panel.back(index + 2) }]
        : above.kind === 'row'
          ? [{ label: rowCrumb(above.path), onClick: () => panel.back(index + 2) }]
          : above.kind === 'settings'
            ? [{ label: docWords.settings, onClick: () => panel.back(index + 2) }]
            : [],
    ),
  ]
  const rowCrumb = (path: string): string => {
    const index = Number(path.split('.').pop())
    return `${singularOf(path)} ${index + 1}`
  }
  const rowFieldOf = (rowPath: string) =>
    resolveDataPath({ blocksMap, fields: schemaFields, getBlockType, path: rowPath })?.field
  const singularOf = (rowPath: string): string => {
    const labels = (rowFieldOf(rowPath) as undefined | { labels?: { singular?: unknown } })?.labels
    const singular = labels?.singular
    const words =
      typeof singular === 'string'
        ? singular
        : singular && typeof singular === 'object'
          ? String(Object.values(singular as Record<string, unknown>)[0] ?? '')
          : ''
    return words || 'row'
  }

  // What the level renders, worked out once per level: the controller renders again on every page
  // report, and a new fields array would render the whole form under it again, which is over the
  // typing latency budget
  const levelPath = 'path' in level ? level.path : null
  const sectionBlockType =
    sectionPath && getBlockType(sectionPath.slice(0, sectionPath.lastIndexOf('.')), Number(sectionPath.split('.').pop()))
  const resolved = useMemo(() => {
    if (!levelPath) {
      return null
    }
    const blockTypeOf = (containerPath: string, rowIndex: number): string | undefined =>
      getFields()[containerPath]?.rows?.[rowIndex]?.blockType
    const target = resolvePopoverTarget({
      blocksMap,
      fields: schemaFields,
      getBlockType: blockTypeOf,
      path: levelPath,
    })
    const permissions = resolvePopoverPermissions({
      fields: fieldPermissions,
      getBlockType: blockTypeOf,
      kind: 'row',
      path: levelPath,
    })
    return target ? { permissions, target } : null
    // The section's block type stands for the rows the path runs through
  }, [blocksMap, fieldPermissions, getFields, levelPath, schemaFields, sectionBlockType])

  const levelView = (): ReactNode => {
    if (level.kind === 'settings') {
      return (
        <PageSettingsLevel
          crumbs={[toPage]}
          entitySchemaPrefix={entitySchemaPrefix}
          issues={issues}
          fields={settingsFields}
          heading={docWords.settings}
          permissions={fieldPermissions ?? true}
          readOnly={readOnly}
          schemaPath={schemaRoot}
          t={t}
          title={title}
        />
      )
    }
    if (level.kind !== 'section' && level.kind !== 'row') {
      return null
    }
    if (!resolved) {
      return null
    }
    const { permissions, target } = resolved
    const depth = panel.stack.length - 1
    if (level.kind === 'section') {
      return (
        <SectionLevel
          canPaste={pasteLabel !== null}
          crumbs={crumbsTo(depth)}
          entitySchemaPrefix={entitySchemaPrefix}
          issues={issues}
          key={level.path}
          kind={kindOf(level.path)}
          onAction={(action) => onSectionAction(level.path, action)}
          ops={opsFor(level.path)}
          path={level.path}
          permissions={permissions}
          readOnly={readOnly}
          t={t}
          target={target}
        />
      )
    }
    return (
      <RowLevel
        crumbs={crumbsTo(depth)}
        entitySchemaPrefix={entitySchemaPrefix}
        issues={issues}
        key={level.path}
        path={level.path}
        permissions={permissions}
        readOnly={readOnly}
        singular={singularOf(level.path)}
        t={t}
        target={target}
        words={rowWordFields(rowFieldOf(level.path)?.fields)}
      />
    )
  }

  return (
    <aside
      aria-label={docWords.panel}
      className="pve-panel"
      data-pve-page-ready={outline ? '' : undefined}
      data-pve-page-sections={outline?.sections.map((section) => section.path).join(',')}
      data-pve-panel=""
      data-pve-quiet-focus={quietFocus ? '' : undefined}
      ref={ref}
      // Holds focus while a picker over it is open, so focus comes back here, not to the page
      tabIndex={-1}
    >
      <TypingMarker label={t('pluginVisualEditor:typingOnPage')} path={typingPath} root={ref} />
      <PanelRowsContext value={rows}>
        {level.kind === 'page' ? (
          <PageLevel
            blockLabels={blockLabels}
            canAdd={canEdit && (lastPath ? Boolean(opsFor(lastPath)?.add) : Boolean(onAddFirst))}
            canMove={(path) => canEdit && Boolean(opsFor(path)?.move)}
            gap={gap}
            issues={issues}
            onAdd={() => (lastPath ? onSectionAction(lastPath, 'add-below') : onAddFirst?.())}
            onAddAfter={(path) => onSectionAction(path, 'add-below')}
            onGapHover={onGapHover}
            onMove={onMoveSection}
            onOpenSection={onOpenSection}
            onOpenSettings={panel.openSettings}
            onPaste={onPaste}
            onShowDrop={onShowDrop}
            pageDrop={pageDrop}
            pasteLabel={pasteLabel}
            sectionsPath={sectionsPath}
            selected={selected}
            settingsLabel={docWords.settings}
            settingsSummary={settingsSummary}
            t={t}
            title={title}
          />
        ) : (
          levelView()
        )}
      </PanelRowsContext>
    </aside>
  )
}
