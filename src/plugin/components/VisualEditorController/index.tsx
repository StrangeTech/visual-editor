'use client'

import type {
  PveMessagePayloads,
  PveOutline,
  PveRegion,
  PveScopeRef,
  PveSectionAction,
  PveSectionOps,
} from '../../../core'

import { canUpdatePath, parseScope, serializeScope } from '../../../core'
import { formatAdminURL } from 'payload/shared'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { BlockOpsOptions } from '../../index'
import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { ValidationIssue } from '../../utils/validationIssues'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { usePveTranslation } from '../../hooks/usePveTranslation'
import { visualEditorRuntime } from '../../index'
import {
  Button,
  toast,
  useConfig,
  useDocumentDrawerContext,
  useDocumentInfo,
  useDocumentTitle,
  useForm,
  useLivePreviewContext,
  useLocale,
} from '../../internal/payload-internals'
import { normalizeBlockOps } from '../../utils/blockOps'
import { readEditorTheme } from '../../utils/editorTheme'
import {
  collectRowExpansions,
  collectRowIsolation,
  focusFormField,
  formHasPath,
} from '../../utils/formFocus'
import { docSwitchTarget } from '../../utils/docSwitch'
import { documentWords } from '../../utils/documentWords'
import { formSectionOp, formSectionOps } from '../../utils/formSectionOps'
import { pageToFormPath } from '../../utils/pageFormPath'
import { moveAnchor } from '../../utils/sectionMove'
import { buildDocRef, buildPermissionSummary, collectBlockLabels } from '../../utils/helloPayload'
import { jumpToIssue as runIssueJump } from '../../utils/issueJump'
import { labelOf } from '../../utils/sectionNames'
import { pageSettingsFields, sectionsFieldPath } from '../../utils/pageSettingsFields'
import { throwIfTestCrash } from '../../utils/testCrash'
import { buildViewPath } from '../../utils/viewPath'
import { CollectionDocDrawer, GlobalDocDrawer } from '../DocSwitchDrawer/index'
import { ValidationList } from '../EditorChrome/ValidationList'
import {
  BackLink,
  FrameLabel,
  HistoryButtons,
  MoreLink,
  MoreMenu,
  PageTitle,
} from '../EditorChrome/TopBar'
import { EditorPanel } from '../EditorPanel/index'
import { FrameState } from '../EditorPanel/FrameState'
import { usePageLoad } from '../EditorPanel/usePageLoad'
import { usePanelLevel } from '../EditorPanel/usePanelLevel'
import { DraftWarning } from '../DraftWarning/index'
import { FieldPopover } from '../FieldPopover/index'
import { LocaleSwitcher } from '../LocaleSwitcher/index'
import { usePveDocDrawer, usePveShell } from '../VisualEditorScreen/shellContext'
import { ControllerBoundary } from './ControllerBoundary'
import { FormWatcher } from './FormWatcher'
import { useAdminBridgeSession } from './useAdminBridgeSession'
import { useAutoValues } from './useAutoValues'
import { useBlockOpHandler } from './useBlockOpHandler'
import { useBlockOpHistory } from './useBlockOpHistory'
import { useEditLock } from './useEditLock'
import { useEditorChrome } from './useEditorChrome'
import { useFieldPopover } from './useFieldPopover'
import { useFrameLayout } from './useFrameLayout'
import { useHistoryShortcuts } from './useHistoryShortcuts'
import { useInlineText } from './useInlineText'
import { useRegionWarnings } from './useRegionWarnings'
import { useReverseFocusSync } from './useReverseFocusSync'
import { useSectionClipboard } from './useSectionClipboard'
import { ValidationWatcher } from './ValidationWatcher'

// Document controls are a tight flex row: a wrapped label turns a button into a
// two- or three-line block. Inline style, since this component ships no stylesheet.
const ButtonLabel = ({ children }: { children: string }) => (
  <span style={{ whiteSpace: 'nowrap' }}>{children}</span>
)

/**
 * A collection's plural label as words ("Pages"): a string as it is, a translated label in its
 * first language. A label given as a function has no words until it runs with Payload's i18n, so it
 * reads as the fallback, the collection's slug.
 */
const pluralLabel = (
  docConfig: ReturnType<typeof useDocumentInfo>['docConfig'],
  fallback: string,
): string => {
  const plural = docConfig && 'labels' in docConfig ? docConfig.labels?.plural : undefined
  if (typeof plural === 'string') return plural
  return (plural && Object.values(plural)[0]) || fallback
}

/** A label as words, in its first language where it is translated; `fallback` for anything else. */
const labelWords = (label: unknown, fallback: string): string => {
  if (typeof label === 'string' && label) {
    return label
  }
  const first = label && typeof label === 'object' ? Object.values(label)[0] : undefined
  return typeof first === 'string' ? first : fallback
}

/** The page's tags use the names; the panel reads its own from the form. */
const IGNORE_NAMES = (): void => {}

/** How long a section just added waits to be drawn on the page before it isn't selected there. */
const ADDED_SELECTION_MS = 10_000

/** Issues are numbered by the form's own order, as the panel numbers sections, never the page's. */
const NO_PAGE_ORDER: string[] = []

/** What Page settings holds, in words: its fields' and tabs' labels ("Title, SEO, Published At"). */
const settingsWords = (fields: FieldSchemaLike[]): string[] =>
  fields.flatMap((field) => {
    const hidden = (field as { admin?: { hidden?: boolean } }).admin?.hidden
    if (hidden || field.type === 'ui') {
      return []
    }
    if (field.type === 'tabs') {
      return (field.tabs ?? []).map((tab) => labelOf(tab as FieldSchemaLike))
    }
    if ((field.type === 'row' || field.type === 'collapsible') && field.fields && !field.name) {
      return field.type === 'collapsible' ? [labelOf(field)] : settingsWords(field.fields)
    }
    // Payload's own bookkeeping (`_status`) isn't the editor's to set
    return field.name && !field.name.startsWith('_') ? [labelOf(field)] : []
  })

export type VisualEditorControllerProps = {
  /** Automatic markup for this collection; off for globals. */
  auto?: boolean
  blockOps?: BlockOpsOptions | false
  debug?: boolean
}

/**
 * Admin-side controller, mounted inside the document <Form> via
 * edit.beforeDocumentControls, behind an error boundary: a crash renders nothing and
 * leaves Payload's form working. Owns the "Edit on page" toggle and the admin
 * half of the editor channel: per-iframe-load handshake, edit-mode relay,
 * click-to-edit (`select` → expand/scroll/focus the form field), reverse
 * focus sync, and block ops (`op` → form row operations + `op-ack`).
 */
export const VisualEditorController = (props: VisualEditorControllerProps) => (
  <ControllerBoundary>
    <Controller {...props} />
  </ControllerBoundary>
)

const Controller = ({ auto = false, blockOps, debug }: VisualEditorControllerProps) => {
  throwIfTestCrash()
  const { breakpoint, breakpoints, iframeRef, isLivePreviewing, loadedURL, setIsLivePreviewing } =
    useLivePreviewContext()
  const { title } = useDocumentTitle()
  const {
    collectionSlug,
    docConfig,
    docPermissions,
    globalSlug,
    hasPublishPermission,
    hasSavePermission,
    id,
  } = useDocumentInfo()
  const { disabled: formDisabled, dispatchFields, getFields } = useForm()
  // Payload disables the form when another editor holds the lock (and this one chose read-only) or
  // the document is trashed; its saves then do nothing, so nothing here may change it
  const canEdit = Boolean(hasSavePermission) && !formDisabled
  const { config } = useConfig()
  // Global blocks referenced by slug from `blockReferences`
  const blocksMap = (config.blocksMap ?? {}) as BlocksMapLike
  const locale = useLocale()
  const { i18n, t } = usePveTranslation()
  const shell = usePveShell()
  // Drawer-hosted documents render this controller too (the slot renders in
  // drawers) — there it must stay inert, it has no iframe to talk to
  const inPveDocDrawer = usePveDocDrawer()
  const { drawerSlug } = useDocumentDrawerContext()
  const inDrawer = inPveDocDrawer || Boolean(drawerSlug)

  // Payload draws the preview iframe without a title, so screen readers had no name for it (axe
  // frame-title, serious). Set on each load, as Payload can draw the iframe again, and on a change
  // of language; a title of Payload's own is kept
  const frameTitle = useRef<null | string>(null)
  useEffect(() => {
    const iframe = iframeRef.current
    if (!inDrawer && iframe && (!iframe.title || iframe.title === frameTitle.current)) {
      frameTitle.current = t('pluginVisualEditor:previewFrame')
      iframe.title = frameTitle.current
    }
  }, [iframeRef, inDrawer, isLivePreviewing, loadedURL, t])

  const [editMode, setEditMode] = useState(Boolean(shell))
  const [outlineAll, setOutlineAll] = useState(false)
  const [docSwitch, setDocSwitch] = useState<
    null | (PveScopeRef & { focusPath?: string; request: number })
  >(null)
  const docSwitchSeqRef = useRef(0)
  const regionPathsRef = useRef<Set<string>>(new Set())
  const regionsRef = useRef<Map<string, PveRegion>>(new Map())
  // Every document the page draws, those with no marked field included
  const pageScopesRef = useRef<string[]>([])
  const [regions, setRegions] = useState<PveRegion[]>([])
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const selectSeqRef = useRef(0)
  // The page drops its selection for a moment while it redraws (an autosave's refresh), and picks it
  // up again: only a selection the editor cleared (the page's deselect) counts as a new one after
  const lastSelected = useRef<null | string>(null)
  // What the page had reported when it cleared its selection: it still names the old section
  const outlineBeforeDeselect = useRef<null | PveOutline>(null)
  const chromeForHello = useRef<() => PveMessagePayloads['hello']['chrome']>(() => undefined)

  const inShell = Boolean(shell) && !inDrawer
  // Payload's lock held for the whole editing session, not only until the next autosave
  useEditLock({
    active: !inDrawer && (Boolean(shell) || isLivePreviewing),
    inShell,
    onTookOver: shell?.reloadAfterTakeOver,
    tookOver: inShell && Boolean(shell?.tookOver),
  })
  const frame = useFrameLayout({
    enabled: isLivePreviewing && !inDrawer,
    iframeRef,
    loadedURL,
    shell: inShell,
  })

  // The dedicated view has no reason to exist without the preview iframe —
  // force it on (the shell hides the stock toggler)
  useEffect(() => {
    if (shell && !inDrawer && !isLivePreviewing) {
      setIsLivePreviewing(true)
    }
  }, [shell, inDrawer, isLivePreviewing, setIsLivePreviewing])

  // Without drafts, the published document is what gets edited — nothing to warn about
  const hasDrafts = Boolean(docConfig?.versions && docConfig.versions.drafts)
  const schemaFields = (docConfig?.fields ?? []) as unknown as FieldSchemaLike[]

  const enabledOps = useMemo(() => normalizeBlockOps(blockOps), [blockOps])
  const jumpLinkField = visualEditorRuntime(config.admin)?.jumpLinkField ?? null
  const blockLabels = useMemo(
    () => collectBlockLabels(schemaFields, blocksMap),
    [schemaFields, blocksMap],
  )
  // The document's list of sections, which the panel lists from the form's own rows
  const sectionsPath = useMemo(() => sectionsFieldPath(schemaFields), [schemaFields])
  const panel = usePanelLevel({ getFields, sectionsPath })
  const docWords = documentWords({
    hasSections: sectionsPath !== null,
    i18n,
    label: docConfig && 'labels' in docConfig ? docConfig.labels?.singular : docConfig?.label,
    slug: globalSlug ?? collectionSlug ?? '',
    t,
  })

  const greetedCanEdit = useRef<boolean | null>(null)
  const buildHello = (): PveMessagePayloads['hello'] => {
    greetedCanEdit.current = canEdit
    return helloPayload()
  }
  const helloPayload = (): PveMessagePayloads['hello'] => ({
    blockOps: enabledOps,
    breakpoint,
    docs: [buildDocRef({ collectionSlug, globalSlug, id })],
    editMode,
    chrome: chromeForHello.current(),
    labels: collectBlockLabels(schemaFields, blocksMap),
    locale: locale?.code,
    outlineAll,
    permissions: buildPermissionSummary({
      canPublish: Boolean(hasPublishPermission),
      canSave: canEdit,
      docPermissions,
    }),
    strings: {
      addBlock: t('pluginVisualEditor:addBlock'),
      addBlockAbove: t('pluginVisualEditor:addBlockAbove'),
      addBlockBelow: t('pluginVisualEditor:addBlockBelow'),
      // The page puts the section's name in
      addSectionAfter: t('pluginVisualEditor:addSectionAfter', { name: '{{name}}' }),
      copySection: t('pluginVisualEditor:copySection'),
      dragToReorder: t('pluginVisualEditor:dragToReorder'),
      duplicateBlock: t('pluginVisualEditor:duplicateBlock'),
      editBlock: t('pluginVisualEditor:editBlock'),
      emptyField: t('pluginVisualEditor:emptyField'),
      // Typing on the page; the page puts the numbers in
      inlineCounter: t('pluginVisualEditor:inlineCounter', {
        length: '{{length}}',
        max: '{{max}}',
      }),
      inlineCounterOver: t('pluginVisualEditor:inlineCounterOver', {
        length: '{{length}}',
        max: '{{max}}',
        over: '{{over}}',
      }),
      inlineDone: t('pluginVisualEditor:inlineDone'),
      inlineNewLine: t('pluginVisualEditor:inlineNewLine'),
      inlineTyping: t('pluginVisualEditor:inlineTyping'),
      pasteBelow: t('pluginVisualEditor:pasteBelow'),
      // The page puts the copied block's name in, and the section's above a gap
      pasteNamed: t('pluginVisualEditor:pasteNamed', { block: '{{block}}' }),
      pasteNamedAfter: t('pluginVisualEditor:pasteNamedAfter', {
        block: '{{block}}',
        name: '{{name}}',
      }),
      removeBlock: t('pluginVisualEditor:removeBlock'),
      selectSection: t('pluginVisualEditor:selectSection'),
      // The page puts the tag's words in
      selectSectionNamed: t('pluginVisualEditor:selectSectionNamed', { name: '{{name}}' }),
      showInLayout: t('pluginVisualEditor:showInLayout'),
      updating: t('pluginVisualEditor:updating'),
    },
    theme: readEditorTheme(),
  })

  const warnAboutRegions = useRegionWarnings({ blocksMap, config })
  const history = useBlockOpHistory({ blocksMap, schemaFields })
  // After Add or Paste, the new row opens in the panel, its first text field focused
  const openAdded = (containerPath: string, idsBefore: string[]): void => {
    if (inShell) {
      panel.openAdded(containerPath, idsBefore, (path, rowId) => {
        if (containerPath === sectionsPath) {
          selectAdded(path, rowId)
        }
      })
    }
  }
  const { dialogs, handleOp } = useBlockOpHandler({
    blocksMap,
    canSave: canEdit,
    documentName: docWords.name,
    enabledOps,
    history,
    inPanel: inShell,
    jumpLinkField,
    onAdded: openAdded,
    sectionsPath,
    schemaFields,
    sendAck: (ack) => send('op-ack', ack),
  })

  const {
    clearPopover,
    elementRef: popoverElementRef,
    openPopover,
    popover,
  } = useFieldPopover({
    blocksMap,
    fieldPermissions: docPermissions?.fields,
    getFields,
    getRegion: (regionId) => regionsRef.current.get(regionId),
    iframeRef,
    onRowGone: () => closePopover(),
    schemaFields,
  })

  // A field in the form: in the full-screen view, opened in the panel (its section, or Page
  // settings) with focus in it; in the edit view, Payload's own form scrolls to it.
  const focusPanelField = useLatestCallback((path: string): void => {
    if (inShell) {
      panel.openPath(path)
      panel.requestFocus({ path })
      return
    }
    const seq = ++selectSeqRef.current
    void focusFormField({ path, shouldContinue: () => selectSeqRef.current === seq })
  })

  const handleSelect = useLatestCallback((payload: PveMessagePayloads['select']): void => {
    const { path } = payload
    // Only fields the form has: a path naming a row or field that doesn't exist opens nothing
    if (!formHasPath(getFields(), path)) {
      return
    }
    if (inShell) {
      // The editor has moved on: a section just added is no longer selected once drawn, and focus
      // still on its way to a field in the panel is called off
      addedSection.current = null
      panel.dropFocus()
      // A click on a section's own space opens it in the panel, every time, and focus stays on the
      // page for its shortcuts; Enter there goes on to the section's first field. One field opens
      // its popover
      if (panel.sectionOf(path) === path) {
        clearPopover()
        // A row the form no longer has opens nothing until the page has rescanned
        const formPath = toFormPath(path)
        if (formPath) {
          if (payload.keyboard) {
            panel.openSection(formPath)
          } else {
            showSection(formPath, true)
          }
        }
        return
      }
      if (!openPopover(payload)) {
        focusPanelField(path)
      }
      return
    }
    for (const expansion of collectRowExpansions(getFields(), path)) {
      dispatchFields({
        path: expansion.path,
        type: 'SET_ROW_COLLAPSED',
        updatedRows: expansion.updatedRows,
      })
    }
    focusPanelField(path)
  })

  // Chip "show in layout": open the fields panel scoped to the
  // region — its row expanded, every sibling row along the path collapsed.
  const handleReveal = useLatestCallback((payload: PveMessagePayloads['reveal']): void => {
    const { path } = payload
    if (!formHasPath(getFields(), path)) {
      return
    }
    clearPopover()
    for (const isolation of collectRowIsolation(getFields(), path)) {
      dispatchFields({
        path: isolation.path,
        type: 'SET_ROW_COLLAPSED',
        updatedRows: isolation.updatedRows,
      })
    }
    focusPanelField(path)
  })

  // The scope string comes from the untrusted iframe: the admin's config decides what may open
  const handleDocSwitch = useLatestCallback((scope: string, path?: string): void => {
    const target = docSwitchTarget({
      collections: visualEditorRuntime(config.admin)?.collections ?? [],
      globals: config.globals.map((global) => global.slug),
      path,
      regionScopes: [
        ...[...regionsRef.current.values()].map((region) => region.scope),
        ...pageScopesRef.current,
      ],
      scope,
    })
    if (target) {
      setDocSwitch({ ...target, request: ++docSwitchSeqRef.current })
    }
  })

  // Typing on the page: the popover closes and the panel shows the field being typed
  const inline = useInlineText({
    blockLabels,
    blocksMap,
    canEdit,
    editMode,
    focusPage: () => iframeRef.current?.focus(),
    getPermissions: () =>
      buildPermissionSummary({
        canPublish: Boolean(hasPublishPermission),
        canSave: canEdit,
        docPermissions,
      }),
    history,
    onStart: (path) => {
      clearPopover()
      if (inShell) {
        panel.openPath(path)
      }
    },
    schemaFields,
    send: (type, payload) => send(type, payload),
    t,
  })

  const { connected, previewIsPublished, regreet, send } = useAdminBridgeSession({
    buildHello,
    debug,
    enabled: isLivePreviewing && !inDrawer,
    iframeRef,
    loadedURL,
    onMessage: (message) => {
      switch (message.type) {
        case 'payload-visual-editor:clipboard':
          // From the page's tag, its gaps, or Cmd/Ctrl+C and V there
          if (editMode) {
            clipboard.fromPage(message.payload)
          }
          break
        case 'payload-visual-editor:deselect':
          // The SDK cleared its selection (Escape / click-away / region gone)
          clearPopover()
          lastSelected.current = null
          outlineBeforeDeselect.current = editorChrome.latestOutline()
          break
        case 'payload-visual-editor:doc-switch-request':
          handleDocSwitch(message.payload.scope, message.payload.path)
          break
        case 'payload-visual-editor:history':
          if (editMode && canEdit) {
            runHistoryStep(message.payload.action === 'undo' ? history.undo : history.redo)
          }
          break
        case 'payload-visual-editor:inline-end':
          inline.end(message.payload)
          break
        case 'payload-visual-editor:inline-input':
          inline.input(message.payload)
          break
        case 'payload-visual-editor:inline-start':
          inline.start(message.payload)
          break
        case 'payload-visual-editor:op':
          handleOp(message.payload)
          break
        case 'payload-visual-editor:outline':
          editorChrome.onOutline(message.payload)
          break
        case 'payload-visual-editor:regions':
          regionPathsRef.current = new Set(message.payload.regions.map((region) => region.path))
          regionsRef.current = new Map(
            message.payload.regions.map((region) => [region.regionId, region]),
          )
          pageScopesRef.current = message.payload.scopes ?? []
          setRegions(message.payload.regions)
          warnAboutRegions(message.payload.regions)
          break
        case 'payload-visual-editor:reveal':
          handleReveal(message.payload)
          break
        case 'payload-visual-editor:select':
          handleSelect(message.payload)
          break
      }
    },
    onSessionStart: () => {
      regionPathsRef.current = new Set()
      regionsRef.current = new Map()
      pageScopesRef.current = []
      setRegions([])
      clearPopover()
      inline.reset()
    },
  })

  // What the page may do is never kept from an earlier hello: when the form becomes read-only
  // (another editor holds the page and this one chose "View read-only") or editable again, the
  // page is greeted again with the current permissions. Compared with what the last hello
  // actually said, so the form finishing its own start-up (it is disabled while it initialises)
  // never costs a second handshake
  useEffect(() => {
    if (greetedCanEdit.current !== null && greetedCanEdit.current !== canEdit) {
      regreet()
    }
  }, [canEdit, regreet])

  // What the document holds, for the page's automatic markup; collections only
  useAutoValues({
    apiURL: `${config.serverURL ?? ''}${config.routes.api}`,
    blocksMap,
    connected,
    enabled: auto && !globalSlug && isLivePreviewing && !inDrawer,
    fields: schemaFields,
    scope: collectionSlug && id != null ? serializeScope({ collection: collectionSlug, id }) : null,
    send,
  })

  // The page while it loads, and if it never connects
  const pageLoad = usePageLoad({
    connected,
    enabled: inShell && isLivePreviewing,
    iframeRef,
    loadedURL,
  })

  const editorChrome = useEditorChrome({
    box: frame.box,
    connected,
    inShell,
    send,
  })
  chromeForHello.current = editorChrome.currentChrome

  // The form and the page can disagree on a section's place for a moment (the page redraws after
  // the form changes), so the two sides name a section to each other by its row id
  const sectionRowId = (formPath: string): string | undefined => {
    const index = Number(formPath.split('.').pop())
    return sectionsPath ? getFields()[sectionsPath]?.rows?.[index]?.id : undefined
  }
  const pageSection = (formPath: string) => {
    const rowId = sectionRowId(formPath)
    const sections = editorChrome.outline?.sections ?? []
    return (rowId ? sections.find((section) => section.rowId === rowId) : undefined) ?? null
  }
  const toFormPath = (pagePath: string): null | string =>
    pageToFormPath({
      pagePath,
      rows: sectionsPath ? getFields()[sectionsPath]?.rows : undefined,
      sections: editorChrome.outline?.sections,
      sectionsPath,
    })

  // A section the page doesn't draw (an image section whose image was deleted) has no tag or region
  // there, so its actions come from the form and go straight to the block-op handler: the same
  // checks, history and undo as an op the page sends
  const formOpSeq = useRef(0)
  const undrawnSectionOps = (): null | PveSectionOps => {
    // Until the page reports its sections, nothing is known to be undrawn
    if (!sectionsPath || !editorChrome.outline) {
      return null
    }
    const permissions = buildPermissionSummary({
      canPublish: Boolean(hasPublishPermission),
      canSave: canEdit,
      docPermissions,
    })
    return formSectionOps({
      blockOps: enabledOps,
      canUpdate: canUpdatePath(sectionsPath, permissions),
      rowCount: getFields()[sectionsPath]?.rows?.length ?? 0,
    })
  }
  const undrawnSectionAction = (formPath: string, action: PveSectionAction): void => {
    const rowId = sectionRowId(formPath)
    if (!sectionsPath || !rowId || !undrawnSectionOps()) {
      return
    }
    const op = formSectionOp({
      action,
      containerPath: sectionsPath,
      rowId,
      rowIndex: Number(formPath.split('.').pop()),
      scope: serializeScope(
        globalSlug ? { global: globalSlug } : { collection: collectionSlug ?? '', id },
      ),
    })
    if (op) {
      handleOp({ ...op, opId: `pve-panel-${++formOpSeq.current}` })
    }
  }

  // A section moved in the panel's list: through the page when it draws the section and the
  // one it lands next to, so the page shows it updating; otherwise straight to the form, as for a
  // section the page doesn't draw. Either way it lands next to that row, by its id.
  const moveSection = (formPath: string, to: number): void => {
    const rows = sectionsPath ? (getFields()[sectionsPath]?.rows ?? []) : []
    const from = Number(formPath.split('.').pop())
    const anchor = moveAnchor(
      rows.map((row) => row.id),
      from,
      to,
    )
    if (!sectionsPath || !anchor) {
      return
    }
    const moving = pageSection(formPath)
    const landing = pageSection(`${sectionsPath}.${to}`)
    if (moving && landing) {
      editorChrome.sectionAction(moving.path, 'move-to', Number(landing.path.split('.').pop()))
      return
    }
    if (!(moving?.ops ?? undrawnSectionOps())?.move) {
      return
    }
    handleOp({
      anchor,
      containerPath: sectionsPath,
      moveFromIndex: from,
      moveToIndex: to,
      op: 'move',
      opId: `pve-panel-${++formOpSeq.current}`,
      rowId: rows[from]!.id,
      scope: serializeScope(
        globalSlug ? { global: globalSlug } : { collection: collectionSlug ?? '', id },
      ),
    })
  }

  // A page with no sections: Add section puts the first in, through the same handler as the page's
  const addFirstSection = (): (() => void) | null => {
    if (!sectionsPath || !canEdit || !enabledOps.add) {
      return null
    }
    const permissions = buildPermissionSummary({
      canPublish: Boolean(hasPublishPermission),
      canSave: canEdit,
      docPermissions,
    })
    if (!canUpdatePath(sectionsPath, permissions)) {
      return null
    }
    return () =>
      handleOp({
        containerPath: sectionsPath,
        op: 'add',
        opId: `pve-panel-${++formOpSeq.current}`,
        rowIndex: 0,
        scope: serializeScope(
          globalSlug ? { global: globalSlug } : { collection: collectionSlug ?? '', id },
        ),
      })
  }

  // A section the page picked opens in the panel. One the panel already shows, or a row of it,
  // stays as it is.
  const showSection = (formPath: string, focusStays: boolean): void => {
    const level = panel.level
    if (!('path' in level) || panel.sectionOf(level.path) !== formPath) {
      if (focusStays) {
        panel.showSection(formPath)
      } else {
        panel.openSection(formPath)
      }
    }
  }

  // A section just added is selected on the page once the page draws it, which brings it into
  // view. A field's popover that is open keeps the page's selection. Until the page reports the new
  // selection, the page's old one doesn't open in the panel.
  const addedSection = useRef<null | { at: number; rowId: string; sent: boolean }>(null)
  const selectAdded = (formPath: string, rowId: string): void => {
    if (popover) {
      return
    }
    lastSelected.current = formPath
    addedSection.current = { at: Date.now(), rowId, sent: false }
    selectAddedWhenDrawn()
  }
  const selectAddedWhenDrawn = (): void => {
    const added = addedSection.current
    if (!added) {
      return
    }
    const sections = editorChrome.outline?.sections ?? []
    const section = sections.find((candidate) => candidate.rowId === added.rowId)
    const selected = sections.find((candidate) => candidate.path === editorChrome.outline?.selected)
    if (
      Date.now() - added.at > ADDED_SELECTION_MS ||
      (added.sent && selected?.rowId === added.rowId)
    ) {
      addedSection.current = null
    } else if (section && !added.sent) {
      added.sent = true
      editorChrome.selectSection(section.path)
    }
  }
  useEffect(selectAddedWhenDrawn, [editorChrome.outline])

  // The section selected on the page, by its place in the form. A new one opens in the panel:
  // the end of a field's edit selects its section, and so do the page's arrow keys. Focus on the
  // page stays there, for the next key. A click on a section's own space comes as its own `select`
  // (handleSelect), so a section clicked again opens even though the selection never changed. That
  // click clears the old selection first, and the page reports the new one last: until it does, the
  // old section doesn't open again.
  const selectedSection = editorChrome.outline?.selected
    ? toFormPath(editorChrome.outline.selected)
    : null
  useEffect(() => {
    const previous = lastSelected.current
    if (
      !inShell ||
      !selectedSection ||
      selectedSection === previous ||
      addedSection.current ||
      editorChrome.outline === outlineBeforeDeselect.current
    ) {
      return
    }
    lastSelected.current = selectedSection
    showSection(selectedSection, document.activeElement === iframeRef.current)
  }, [editorChrome.outline, inShell, panel, selectedSection])

  const settings = useMemo(() => pageSettingsFields(schemaFields), [schemaFields])
  const settingsSummary = useMemo(
    () => settingsWords(settings).filter(Boolean).join(', '),
    [settings],
  )

  const isOwnScope = (scope: string): boolean => {
    const parsed = parseScope(scope)
    if (!parsed) {
      return false
    }
    return 'global' in parsed
      ? parsed.global === globalSlug
      : parsed.collection === collectionSlug && String(parsed.id) === String(id)
  }

  // A broken field from the list: open it as a click on the page would (utils/issueJump)
  const jumpToIssue = useLatestCallback((issue: ValidationIssue): void => {
    for (const expansion of collectRowExpansions(getFields(), issue.path)) {
      dispatchFields({
        path: expansion.path,
        type: 'SET_ROW_COLLAPSED',
        updatedRows: expansion.updatedRows,
      })
    }
    runIssueJump({
      editField: (path) => send('edit-field', { path }),
      focusPanelField,
      issue,
      openPopover,
      regions: [...regionsRef.current.values()].filter((region) => isOwnScope(region.scope)),
      selectSection: editorChrome.selectSection,
    })
  })

  const runHistoryStep = (step: () => boolean): void => {
    if (!step()) {
      toast.error(t('pluginVisualEditor:historyStepFailed'))
    }
  }

  useHistoryShortcuts({
    enabled: editMode && canEdit,
    onRedo: () => runHistoryStep(history.redo),
    onUndo: () => runHistoryStep(history.undo),
  })

  // Copy and paste a section. The shortcuts act on the section the panel shows, or failing
  // that the one selected on the page
  const clipboard = useSectionClipboard({
    addEnabled: enabledOps.add,
    blockLabels,
    blocksMap,
    canEdit,
    canUpdateSections: () =>
      Boolean(sectionsPath) &&
      canUpdatePath(
        sectionsPath!,
        buildPermissionSummary({
          canPublish: Boolean(hasPublishPermission),
          canSave: canEdit,
          docPermissions,
        }),
      ),
    connected,
    // Live Preview turned off in the edit view leaves `editMode` as it was, with no editor in sight
    enabled: editMode && isLivePreviewing && !inDrawer,
    from: {
      scope: serializeScope(
        globalSlug ? { global: globalSlug } : { collection: collectionSlug ?? '', id },
      ),
      title,
    },
    history,
    jumpLinkField,
    onPasted: openAdded,
    schemaFields,
    sectionsPath,
    selectedSection: () => {
      const level = panel.level
      return (inShell && 'path' in level ? panel.sectionOf(level.path) : null) ?? selectedSection
    },
    send,
    t,
  })

  useReverseFocusSync({
    enabled: editMode && connected,
    isRegionPath: (path) => regionPathsRef.current.has(path),
    onFocus: (path) => send('focus', { path }),
  })

  const clearDocSwitch = useCallback(() => setDocSwitch(null), [])

  const runtime = visualEditorRuntime(config.admin)
  const viewHref = useMemo(() => {
    if (shell || !runtime?.view) {
      return null
    }
    const adminRoute = config.routes.admin
    if (globalSlug) {
      return formatAdminURL({ adminRoute, path: buildViewPath(runtime.view.path, { globalSlug }) })
    }
    if (collectionSlug && id != null) {
      return formatAdminURL({
        adminRoute,
        path: buildViewPath(runtime.view.path, { collectionSlug, id }),
      })
    }
    return null
  }, [shell, runtime?.view, config.routes.admin, collectionSlug, globalSlug, id])

  const openViewLink = viewHref ? (
    <Button
      buttonStyle="secondary"
      el="link"
      size="small"
      to={viewHref}
      tooltip={t('pluginVisualEditor:openVisualEditorTooltip')}
    >
      <ButtonLabel>{t('pluginVisualEditor:openVisualEditor')}</ButtonLabel>
    </Button>
  ) : null

  if (inDrawer) {
    return null
  }

  if (!isLivePreviewing && !shell) {
    // No preview, no channel — but the dedicated view is still one click away
    return openViewLink
  }

  const toggleEditMode = (): void => {
    const enabled = !editMode
    setEditMode(enabled)
    if (!enabled) {
      clearPopover()
    }
    send('edit-mode', { enabled })
  }

  const toggleOutlineAll = (): void => {
    const enabled = !outlineAll
    setOutlineAll(enabled)
    send('outline-all', { enabled })
  }

  const closePopover = (): void => {
    clearPopover()
    // Clear the page-side selection highlight too
    send('deselect', null)
  }

  const popoverOpen = Boolean(popover && shell)
  // Where Payload's render-field function finds this document's fields
  const entitySchemaPrefix = globalSlug ? `global.${globalSlug}` : `collection.${collectionSlug}`

  const formWatcher = (
    <FormWatcher
      blockLabels={blockLabels}
      blocksMap={blocksMap}
      enabled={editMode && connected}
      onNames={IGNORE_NAMES}
      regions={regions}
      schemaFields={schemaFields}
      sectionsPath={sectionsPath}
      send={send}
    />
  )

  const validationWatcher = inShell ? (
    <ValidationWatcher
      blockLabels={blockLabels}
      blocksMap={blocksMap}
      enabled={inShell}
      onIssues={setIssues}
      schemaFields={schemaFields}
      // Numbered as the panel numbers sections: by their place in the form
      sectionOrder={NO_PAGE_ORDER}
    />
  ) : null
  const issueList =
    inShell && issues.length > 0 ? (
      <ValidationList issues={issues} onJump={jumpToIssue} t={t} />
    ) : null

  const fieldPopover = popoverOpen ? (
    <FieldPopover
      anchor={popover!.anchor}
      elementRef={popoverElementRef}
      entitySchemaPrefix={entitySchemaPrefix}
      key={popover!.key}
      label={popover!.label}
      onClose={closePopover}
      permissions={popover!.permissions}
      readOnly={!canEdit}
      target={popover!.target}
    />
  ) : null

  const drawers = (
    <>
      {docSwitch && 'global' in docSwitch ? (
        // Keyed by the global alone: another field of the open global is revealed in the same
        // drawer, keeping what the editor has typed there (the drawer's focusPath effect)
        <GlobalDocDrawer
          backLabel={docWords.name}
          focusPath={docSwitch.focusPath}
          focusRequest={docSwitch.request}
          globalSlug={docSwitch.global}
          inPanel={inShell}
          key={docSwitch.global}
          title={labelWords(
            config.globals.find((global) => global.slug === docSwitch.global)?.label,
            docSwitch.global,
          )}
          onClose={clearDocSwitch}
        />
      ) : docSwitch ? (
        <CollectionDocDrawer
          collectionSlug={docSwitch.collection}
          id={String(docSwitch.id)}
          key={`${docSwitch.collection}-${docSwitch.id}`}
          onClose={clearDocSwitch}
        />
      ) : null}
      {dialogs}
    </>
  )

  if (shell) {
    const breakpointConfig = breakpoints?.find((candidate) => candidate.name === breakpoint)
    const frameText =
      breakpointConfig &&
      typeof breakpointConfig.width === 'number' &&
      typeof breakpointConfig.height === 'number'
        ? `${breakpointConfig.label} · ${breakpointConfig.width} × ${breakpointConfig.height}`
        : ''
    // "Pages" goes back to the list the page came from; a global has no list, so it keeps Exit
    const back = collectionSlug
      ? {
          href: formatAdminURL({
            adminRoute: config.routes.admin,
            path: `/collections/${collectionSlug}`,
          }),
          label: pluralLabel(docConfig, collectionSlug),
        }
      : { href: shell.exitUrl, label: t('pluginVisualEditor:exit') }
    const hasVersions = Boolean(docConfig?.versions)
    const showLocale = shell.toolbar.locale && Boolean(config.localization)
    return (
      <>
        {shell.toolbar.exit ? <BackLink href={back.href} label={back.label} /> : null}
        <span aria-hidden="true" className="pve-bar__sep" />
        <PageTitle title={title} />
        {previewIsPublished && hasDrafts ? <DraftWarning /> : null}
        <HistoryButtons
          canRedo={canEdit && history.canRedo}
          canUndo={canEdit && history.canUndo}
          onRedo={() => runHistoryStep(history.redo)}
          onUndo={() => runHistoryStep(history.undo)}
          t={t}
        />
        <span aria-hidden="true" className="pve-bar__sep pve-bar__sep--end" />
        {shell.toolbar.exit || hasVersions || showLocale ? (
          <MoreMenu t={t}>
            {shell.toolbar.exit ? (
              <MoreLink
                href={shell.exitUrl}
                icon="standard-view"
                label={t('pluginVisualEditor:openStandardEditView')}
              />
            ) : null}
            {hasVersions ? (
              <MoreLink
                href={`${shell.exitUrl}/versions`}
                icon="versions"
                label={t('pluginVisualEditor:versions')}
              />
            ) : null}
            {showLocale ? (
              <div className="pve-more-menu__locale">
                <LocaleSwitcher />
              </div>
            ) : null}
          </MoreMenu>
        ) : null}
        {formWatcher}
        {validationWatcher}
        {fieldPopover}
        {drawers}
        {/* Fixed to the viewport, so they sit over the view whatever holds the controller */}
        <div className="pve-chrome">
          <EditorPanel
            blockLabels={blockLabels}
            blocksMap={blocksMap}
            canEdit={canEdit}
            docWords={docWords}
            entitySchemaPrefix={entitySchemaPrefix}
            fieldPermissions={docPermissions?.fields}
            gap={editorChrome.outline?.gap ? toFormPath(editorChrome.outline.gap) : null}
            getFields={getFields}
            issues={issueList}
            onAddFirst={addFirstSection()}
            onGapHover={(path) =>
              editorChrome.showGap(path ? (pageSection(path)?.path ?? null) : null)
            }
            onMoveSection={moveSection}
            onShowDrop={editorChrome.showDrop}
            onOpenSection={(path) => {
              // Only a section the page has reported, matched by row id: until the page rescans
              // after a move or an add, the same form path can name another section there
              const section = pageSection(path)
              if (section) {
                editorChrome.selectSection(section.path)
              }
              panel.openSection(path)
            }}
            onPaste={clipboard.paste}
            onSectionAction={(path, action) => {
              // The admin's own: the copy lives here, not on the page
              if (action === 'copy' || action === 'paste-below') {
                if (action === 'copy') {
                  clipboard.copy(path)
                } else {
                  clipboard.paste(path)
                }
                return
              }
              const section = pageSection(path)
              if (section) {
                editorChrome.sectionAction(section.path, action)
              } else {
                undrawnSectionAction(path, action)
              }
            }}
            opsFor={(path) => pageSection(path)?.ops ?? undrawnSectionOps()}
            outline={editorChrome.outline}
            pageDrop={editorChrome.outline?.drop ?? null}
            panel={panel}
            pasteLabel={
              clipboard.heldLabel
                ? t('pluginVisualEditor:pasteNamed', { block: clipboard.heldLabel })
                : null
            }
            schemaFields={schemaFields}
            schemaRoot={globalSlug ?? collectionSlug ?? ''}
            sectionsPath={sectionsPath}
            selected={selectedSection}
            settingsFields={settings}
            settingsSummary={settingsSummary}
            t={t}
            title={title}
            typingPath={inline.typingPath}
          />
          <FrameLabel box={frame.box} text={frameText} />
          <FrameState
            box={frame.box}
            editViewURL={shell.exitUrl}
            onRetry={pageLoad.retry}
            state={pageLoad.state}
            t={t}
          />
        </div>
      </>
    )
  }

  return (
    <>
      <Button
        buttonStyle={editMode ? 'primary' : 'secondary'}
        disabled={!connected}
        onClick={toggleEditMode}
        size="small"
        tooltip={t(
          connected ? 'pluginVisualEditor:editModeTooltip' : 'pluginVisualEditor:waitingForPage',
        )}
      >
        <ButtonLabel>
          {t(editMode ? 'pluginVisualEditor:editingOnPage' : 'pluginVisualEditor:editOnPage')}
        </ButtonLabel>
      </Button>
      {editMode && canEdit ? (
        <>
          <Button
            buttonStyle="secondary"
            disabled={!history.canUndo}
            onClick={() => runHistoryStep(history.undo)}
            size="small"
          >
            {t('pluginVisualEditor:undo')}
          </Button>
          <Button
            buttonStyle="secondary"
            disabled={!history.canRedo}
            onClick={() => runHistoryStep(history.redo)}
            size="small"
          >
            {t('pluginVisualEditor:redo')}
          </Button>
        </>
      ) : null}
      {editMode ? (
        <Button
          buttonStyle={outlineAll ? 'primary' : 'secondary'}
          disabled={!connected}
          onClick={toggleOutlineAll}
          size="small"
          tooltip={t('pluginVisualEditor:outlineAllTooltip')}
        >
          <ButtonLabel>{t('pluginVisualEditor:outlineAll')}</ButtonLabel>
        </Button>
      ) : null}
      {previewIsPublished && hasDrafts ? <DraftWarning /> : null}
      {openViewLink}
      {formWatcher}
      {drawers}
    </>
  )
}
