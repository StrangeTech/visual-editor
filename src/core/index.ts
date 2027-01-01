export * from './attrs'
export * from './bridge'
export * from './icons'
export * from './keys'
export * from './overlay/chips'
export * from './overlay/dnd'
export * from './overlay/index'
export * from './overlay/indicators'
export * from './overlay/outlines'
export * from './overlay/seams'
export * from './permissions'
export * from './protocol'
export * from './scanner'
export * from './validate'
export type { LinkWindow } from './editor/links'

import type { LinkWindow } from './editor/links'
import type { Names } from './editor/selection'
import type { PveChrome, PveClipboardState, PveOverlayStrings } from './protocol'
import type { ScannedRegion } from './scanner'

import { createAutoMapper } from './auto/mapper'
import { adminOriginOf, SiteBridge } from './bridge'
import { createBlockOps } from './editor/blockOps'
import { createDetailsOpener } from './editor/details'
import { createDocAccess } from './editor/docAccess'
import { createInlineText } from './editor/inlineText'
import { createPendingFields } from './editor/pendingFields'
import { createRowDrag } from './editor/rowDrag'
import { createSelection } from './editor/selection'
import { createTimers } from './editor/timers'
import { onePerPage } from './onePerPage'
import { RowChip } from './overlay/chips'
import { OverlayRenderer } from './overlay/index'
import { EmptyFieldPlaceholders } from './overlay/emptyFields'
import {
  DropIndicator,
  EmptyContainerAffordances,
  type EmptyListLabels,
  PendingOverlay,
} from './overlay/indicators'
import { RegionOutlines } from './overlay/outlines'
import { SectionSeams } from './overlay/seams'
import { DEFAULT_CHROME, DEFAULT_OVERLAY_STRINGS, LOG_PREFIX } from './protocol'
import { RegionRegistry, scanScopes, toProtocolRegions } from './scanner'
import { isValidDataPath } from './attrs'
import {
  isValidAutoValues,
  isValidClipboardState,
  isValidInlineError,
  isValidInlineField,
} from './validate'

export type VisualEditingOptions = {
  debug?: boolean
  /**
   * Whether the page is rendering draft content (e.g. Next `draftMode().isEnabled`).
   * Reported to the admin, which warns when the preview shows published-only
   * content — edits would not appear until published.
   */
  draft?: boolean
  /** Where an Alt+click follows a link. The page's own window unless a test passes a stand-in. */
  linkWindow?: LinkWindow
  /** The admin's address; unset, the page's own origin (see `SiteBridgeOptions`). */
  serverURL?: string
}

/** What each empty list says, from the admin: only strings, by valid paths. */
const listWords = (lists: unknown): EmptyListLabels => {
  const words: EmptyListLabels = {}
  if (typeof lists !== 'object' || lists === null) {
    return words
  }
  for (const [path, value] of Object.entries(lists)) {
    const entry = value as { add?: unknown; empty?: unknown } | null
    if (isValidDataPath(path) && typeof entry?.add === 'string') {
      words[path] = {
        add: entry.add,
        empty: typeof entry.empty === 'string' ? entry.empty : undefined,
      }
    }
  }
  return words
}

const isChrome = (value: unknown): value is PveChrome =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PveChrome).scale === 'number' &&
  typeof (value as PveChrome).bottomInset === 'number' &&
  typeof (value as PveChrome).actionsOnPage === 'boolean'

/**
 * Entry point for the site SDK. Stays fully inert until the admin sends a valid `hello`.
 * Returns a teardown function. One editor runs per page for each admin address: with one running
 * already, a start only waits, and takes over if that one is torn down (see `onePerPage`).
 */
export const initVisualEditing = (options: VisualEditingOptions): (() => void) => {
  let adminOrigin: string
  try {
    adminOrigin = adminOriginOf(options.serverURL, window)
  } catch {
    // A bad serverURL must not take the page down with it; the editor just never connects
    console.warn(`${LOG_PREFIX} serverURL "${options.serverURL}" is not a URL; the visual editor is off.`)
    return () => {}
  }
  return onePerPage(window, adminOrigin, () => startVisualEditing(options))
}

/** Wires bridge + scanner + overlay. Returns its teardown. */
const startVisualEditing = (options: VisualEditingOptions): (() => void) => {
  const bridge = new SiteBridge({ draft: options.draft, serverURL: options.serverURL })
  const overlay = new OverlayRenderer()

  let editMode = false
  let outlineAll = false
  let chrome: PveChrome = DEFAULT_CHROME
  let names: Names = { fields: {}, sections: {} }
  const access = createDocAccess({ isReadOnly: () => bridge.readOnly })
  // Typing on the page
  const inline = createInlineText({
    access,
    bridge,
    getNames: () => names,
    getRegions: () => registry.regions,
    onChange: () => overlay.refresh(),
  })

  const timers = createTimers()
  const details = createDetailsOpener(document)
  // Marks what the page shows of the document's values, while editing
  const autoMapper = createAutoMapper()

  const dropIndicator = new DropIndicator()
  const pending = new PendingOverlay()
  const emptyAffordances = new EmptyContainerAffordances()
  const outlines = new RegionOutlines()
  const seams = new SectionSeams()
  const placeholders = new EmptyFieldPlaceholders()
  let overlayStrings = DEFAULT_OVERLAY_STRINGS
  const syncPlaceholders = (): void => placeholders.update(names.fields, overlayStrings.emptyField)
  // Rows and fields: containers only bound drop zones
  const outlineTargets = (regions: ScannedRegion[]): Element[] => [
    ...new Set(
      regions.filter((region) => region.kind !== 'container').map((region) => region.element),
    ),
  ]

  const blockOps = createBlockOps({
    access,
    bridge,
    emptyAffordances,
    getRegions: () => registry.regions,
    isEditMode: () => editMode,
    pending,
    timers,
  })
  // A drag on the page shows in the admin's panel too
  const rowDrag = createRowDrag({ blockOps, dropIndicator, onChange: () => reportOutline() })

  const pendingFields = createPendingFields({
    access,
    getRegions: () => registry.regions,
    pending,
    refresh: () => overlay.refresh(),
  })

  // The admin's rail and dock follow the page: sections, selection and the field under edit.
  // Only the full-screen view has them; the edit view never asks.
  let outlineFrame: null | number = null
  let lastOutline = ''
  const reportOutline = (): void => {
    if (!editMode || chrome.actionsOnPage || outlineFrame !== null) {
      return
    }
    outlineFrame = requestAnimationFrame(() => {
      outlineFrame = null
      if (!editMode || chrome.actionsOnPage) {
        return
      }
      const outline = selection.outline()
      const serialised = JSON.stringify(outline)
      if (serialised !== lastOutline) {
        lastOutline = serialised
        bridge.send('outline', outline)
      }
    })
  }

  const registry = new RegionRegistry({
    onChange: (regions) => {
      blockOps.regionsChanged()
      pending.clear()
      access.indexRows(regions)
      blockOps.updateEmptyContainers(regions)
      outlines.setTargets(outlineTargets(regions))
      bridge.send('regions', { regions: toProtocolRegions(regions), scopes: scanScopes() })
    },
    onRescan: (regions) => {
      access.indexRows(regions)
      blockOps.updateEmptyContainers(regions)
      selection.resolveAfterRescan(regions)
      outlines.setTargets(outlineTargets(regions))
      pendingFields.check()
      overlay.refresh()
      reportOutline()
    },
  })

  const chip = new RowChip({
    onAction: (action) => selection.chipAction(action),
    onDragStart: (event) => selection.chipDragStart(event),
    onSelect: () => {
      const target = chip.targetElement
      const section = target
        ? registry.regions.find((region) => region.element === target && region.kind === 'row')
        : null
      if (section) {
        selection.pickSection(section.path)
      }
    },
  })

  overlay.addRefreshHook(() => {
    inline.refresh()
    // The Updating cue first: an Add section marker steps aside for it
    pending.refresh()
    selection.syncChrome()
    chip.refresh()
    emptyAffordances.refresh()
    outlines.refresh()
    reportOutline()
  })
  overlay.setPendingCheck((element) => pendingFields.isPending(element))
  overlay.setTypingCheck((element) => inline.isTypingElement(element))

  // The copied section the admin holds, for the page's paste entries
  let clipboard: null | PveClipboardState = null
  const selection = createSelection({
    access,
    blockOps,
    bridge,
    chip,
    getChrome: () => chrome,
    getClipboard: () => clipboard,
    getNames: () => names,
    inline,
    linkWindow: options.linkWindow,
    onChange: reportOutline,
    overlay,
    registry,
    rowDrag,
    seams,
  })

  const applyStrings = (strings: Partial<PveOverlayStrings> | undefined): void => {
    const resolved = { ...DEFAULT_OVERLAY_STRINGS, ...strings }
    overlayStrings = resolved
    syncPlaceholders()
    chip.setStrings(resolved)
    emptyAffordances.setStrings(resolved)
    pending.setStrings(resolved)
    seams.setStrings(resolved)
    inline.setStrings(resolved)
  }

  const applyChrome = (next: PveChrome | undefined): void => {
    chrome = isChrome(next) ? next : DEFAULT_CHROME
    overlay.setScale(chrome.scale, chrome.actionsOnPage ? 0 : chrome.bottomInset)
    lastOutline = ''
    if (editMode) {
      selection.syncChrome()
      overlay.refresh()
      reportOutline()
    }
  }

  const unit = (): number => overlay.unit

  const setEditMode = (enabled: boolean): void => {
    if (enabled === editMode) {
      return
    }
    editMode = enabled
    if (enabled) {
      // Before anything measures the page: opening them moves what follows
      details.open()
      overlay.mount()
      const layer = overlay.layerElement!
      outlines.mount(layer)
      placeholders.mount()
      syncPlaceholders()
      pending.mount(layer, unit)
      emptyAffordances.mount(layer, unit)
      seams.mount(layer, unit, () => pending.tagBoxes())
      dropIndicator.mount(layer, unit)
      chip.mount(layer, unit)
      inline.mount(layer, unit)
      autoMapper.start()
      registry.start()
      selection.attach()
      // Show what is editable: for good when "outline all" is on, else a brief flash in the edit
      // view, which turned editing on with a click. The full-screen view opens editing and outlines
      // a field only while it is hovered, selected or updating.
      if (outlineAll) {
        outlines.setPersistent(true)
      } else if (chrome.actionsOnPage) {
        outlines.flash()
      }
      lastOutline = ''
      reportOutline()
    } else {
      inline.unmount()
      selection.detach()
      rowDrag.cancel()
      timers.clear()
      blockOps.clearPending()
      pendingFields.clear()
      selection.reset()
      autoMapper.stop()
      registry.stop()
      outlines.unmount()
      placeholders.unmount()
      emptyAffordances.unmount()
      pending.unmount()
      seams.unmount()
      dropIndicator.unmount()
      chip.unmount()
      overlay.unmount()
      details.restore()
      if (outlineFrame !== null) {
        cancelAnimationFrame(outlineFrame)
        outlineFrame = null
      }
    }
  }

  const setOutlineAll = (enabled: boolean): void => {
    if (enabled === outlineAll) {
      return
    }
    outlineAll = enabled
    if (editMode) {
      outlines.setPersistent(enabled)
    }
  }

  const offMessage = bridge.onMessage((message) => {
    if (options.debug) {
      console.debug(LOG_PREFIX, message.type, message.payload)
    }
    switch (message.type) {
      case 'payload-visual-editor:auto-values':
        // From the admin, but checked all the same: it goes straight into the page's markup
        if (isValidAutoValues(message.payload)) {
          autoMapper.setValues(message.payload)
        }
        break
      case 'payload-visual-editor:chrome':
        applyChrome(message.payload)
        break
      case 'payload-visual-editor:clipboard-state':
        // One the page can't read clears its paste entries: they would name a copy no longer held
        clipboard = isValidClipboardState(message.payload) ? message.payload : null
        if (editMode) {
          selection.syncChrome()
        }
        break
      case 'payload-visual-editor:deselect':
        // The admin ends typing on the page too: a Discard, a Publish, the field changed elsewhere
        inline.end()
        selection.clearLock()
        break
      case 'payload-visual-editor:edit-field':
        if (editMode && typeof message.payload?.path === 'string') {
          selection.editField(message.payload.path)
        }
        break
      case 'payload-visual-editor:edit-mode':
        setEditMode(message.payload.enabled)
        break
      case 'payload-visual-editor:focus':
        if (editMode) {
          selection.flashPath(message.payload.path)
        }
        break
      case 'payload-visual-editor:hello':
        access.applyHello(message.payload)
        applyStrings(message.payload.strings)
        overlay.setTheme(message.payload.theme)
        setOutlineAll(message.payload.outlineAll ?? false)
        if (message.payload.editMode && editMode) {
          // New admin session while already editing: re-report to the new
          // session and recompute affordances (docs/permissions may differ)
          inline.end()
          selection.reset()
          blockOps.updateEmptyContainers(registry.regions)
          bridge.send('regions', {
            regions: toProtocolRegions(registry.regions),
            scopes: scanScopes(),
          })
          applyChrome(message.payload.chrome)
        } else {
          applyChrome(message.payload.chrome)
          setEditMode(message.payload.editMode)
        }
        break
      case 'payload-visual-editor:inline-error':
        if (editMode && isValidInlineError(message.payload)) {
          inline.error(message.payload)
        }
        break
      case 'payload-visual-editor:inline-field':
        if (editMode && isValidInlineField(message.payload)) {
          inline.answer(message.payload)
        }
        break
      case 'payload-visual-editor:names': {
        const payload = message.payload
        names = {
          fields: typeof payload?.fields === 'object' && payload.fields ? payload.fields : {},
          sections:
            typeof payload?.sections === 'object' && payload.sections ? payload.sections : {},
        }
        syncPlaceholders()
        emptyAffordances.setLabels(listWords(payload?.lists))
        if (editMode) {
          selection.syncChrome()
          overlay.refresh()
        }
        break
      }
      case 'payload-visual-editor:op-ack':
        blockOps.handleAck(message.payload)
        break
      case 'payload-visual-editor:outline-all':
        setOutlineAll(message.payload.enabled)
        break
      case 'payload-visual-editor:pending':
        if (editMode && Array.isArray(message.payload?.fields)) {
          // The field being typed shows every keystroke itself: never as updating
          pendingFields.mark(
            message.payload.fields.filter(
              (field) => !(typeof field?.path === 'string' && inline.isTyping(field.path)),
            ),
          )
        }
        break
      case 'payload-visual-editor:section-action':
        if (editMode) {
          selection.sectionAction(message.payload)
        }
        break
      case 'payload-visual-editor:select-section':
        if (editMode && typeof message.payload?.path === 'string') {
          selection.selectSection(message.payload.path)
        }
        break
      case 'payload-visual-editor:show-drop': {
        const anchor = message.payload?.anchor
        if (editMode) {
          selection.showDrop(
            typeof anchor?.rowId === 'string' &&
              (anchor.side === 'after' || anchor.side === 'before')
              ? { rowId: anchor.rowId, side: anchor.side }
              : null,
          )
        }
        break
      }
      case 'payload-visual-editor:show-gap': {
        const after = message.payload?.after
        if (editMode) {
          selection.showGap(typeof after === 'string' && isValidDataPath(after) ? after : null)
        }
        break
      }
    }
  })
  const disconnect = bridge.connect()

  return () => {
    offMessage()
    setEditMode(false)
    timers.clear()
    disconnect()
  }
}
