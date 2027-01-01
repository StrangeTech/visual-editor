import type { SiteBridge } from '../bridge'
import type { RowChip, RowChipAction } from '../overlay/chips'
import type { OverlayRenderer } from '../overlay/index'
import type { SectionSeams } from '../overlay/seams'
import type {
  PveChrome,
  PveClipboardState,
  PveMessagePayloads,
  PveOutline,
  PveRowAnchor,
  PveSectionOps,
} from '../protocol'
import type { RegionRegistry, ScannedRegion } from '../scanner'
import type { BlockOps } from './blockOps'
import type { DocAccess } from './docAccess'
import type { InlineText } from './inlineText'
import type { LinkWindow } from './links'
import type { RowDrag } from './rowDrag'

import { parseScope, PVE_ATTR } from '../attrs'
import { fieldIcon } from '../icons'
import { gapAt } from '../overlay/seams'
import { clipboardShortcut, hasTextSelection, historyShortcut, isTypingTarget } from '../keys'
import { followLink, isPageControl, linkFromTarget } from './links'
import { containerPathOf, isRowPath, rowIndexOf } from './paths'

export type Names = PveMessagePayloads['names']

export type Selection = {
  /** Adds the document listeners for hover, click-to-edit and keyboard selection. */
  attach: () => void
  chipAction: (action: RowChipAction) => void
  chipDragStart: (event: PointerEvent) => void
  /** Admin-initiated clear (`deselect`) — not echoed back. A field's edit ends on its section. */
  clearLock: () => void
  detach: () => void
  /** The admin asks to edit a field (the rail's field links). */
  editField: (path: string) => void
  /** Flash the best region for a path (reverse focus sync), scrolling it into view. */
  flashPath: (path: string) => void
  /** Sections, selection and the field under edit, for the admin's rail and dock. */
  outline: () => PveOutline
  /** The editor picks a section by its tag on the page: as a click on the section's own space. */
  pickSection: (path: string) => void
  /** Drops hover and lock without notifying the admin. */
  reset: () => void
  /** Nodes may be replaced (live-preview re-render) or removed (block op) — re-resolve by identity. */
  resolveAfterRescan: (regions: ScannedRegion[]) => void
  /** A section action from the admin's rail or dock. */
  sectionAction: (payload: PveMessagePayloads['section-action']) => void
  /** The admin selects a section (the rail). */
  selectSection: (path: string) => void
  /** A section moving in the admin's panel: the drop line next to this row (null: none). */
  showDrop: (anchor: null | PveRowAnchor) => void
  /** The admin's panel points at the gap under this section (null: none), to show it here. */
  showGap: (after: null | string) => void
  /** Re-places the section tag and the "Add section" markers (scroll, resize, names). */
  syncChrome: () => void
}

export type SelectionDeps = {
  access: DocAccess
  blockOps: Pick<BlockOps, 'moveNextTo' | 'moveRow' | 'opsForRow' | 'rowAction' | 'sendOp' | 'siblingRows'>
  bridge: Pick<SiteBridge, 'readOnly' | 'send'>
  chip: Pick<RowChip, 'hide' | 'show'>
  /** How the admin shows the page; the edit view keeps the actions on the page. */
  getChrome?: () => PveChrome
  /** The copied section the admin holds, for the tag's and the gaps' paste. */
  getClipboard?: () => null | PveClipboardState
  getNames?: () => Names
  /** Typing on the page: a double-click, or Enter on a field selected by keyboard. */
  inline?: Pick<InlineText, 'canType' | 'request'>
  /** Where an Alt+click follows a link. The page's own window unless a test passes one. */
  linkWindow?: LinkWindow
  /** The selection or hover changed: the admin's rail and dock follow. */
  onChange?: () => void
  overlay: Pick<OverlayRenderer, 'flash' | 'layerContains' | 'setHover' | 'setLocked' | 'unit'> &
    Partial<Pick<OverlayRenderer, 'setBrowsing'>>
  registry: Pick<RegionRegistry, 'regionForElement' | 'regions'>
  rowDrag: Pick<RowDrag, 'active' | 'drop' | 'showNextTo' | 'start'>
  seams?: Pick<SectionSeams, 'set'>
}

/** Where a section selected from the admin comes to rest under the page's top edge, in admin pixels. */
const SECTION_MARGIN_RAIL = 100
const SECTION_MARGIN_DOCK = 28

/** How near a gap's line the pointer shows its Add section, in admin pixels. */
const GAP_REACH = 18

const NO_OPS: PveSectionOps = {
  add: false,
  duplicate: false,
  edit: false,
  move: false,
  remove: false,
  reveal: false,
}

/** Popover anchor near an element's top-right corner, where the chip sits — clamped to the viewport. */
const anchorNear = (element: Element): { x: number; y: number } => {
  const rect = element.getBoundingClientRect()
  return {
    x: Math.max(8, Math.min(rect.right - 12, window.innerWidth - 8)),
    y: Math.max(8, Math.min(rect.top + 12, window.innerHeight - 8)),
  }
}

/** A region's counterpart in a fresh scan: same element, same identity, or — for a row — same row id. */
const relocate = (region: ScannedRegion, regions: ScannedRegion[]): null | ScannedRegion =>
  regions.find(
    (candidate) => candidate.element === region.element && candidate.kind === region.kind,
  ) ??
  regions.find((candidate) => candidate.regionId === region.regionId) ??
  (region.rowId
    ? regions.find(
        (candidate) =>
          candidate.kind === 'row' &&
          candidate.rowId === region.rowId &&
          candidate.scope === region.scope,
      )
    : undefined) ??
  null

const rectOf = (element: Element) => {
  const rect = element.getBoundingClientRect()
  return { height: rect.height, left: rect.left, top: rect.top, width: rect.width }
}

const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Pointer- and keyboard-driven selection on the page: hover highlight, one click to edit a
 * field (the admin opens it, as a popover in the full-screen view or in the side form),
 * one click on a section's own space to select it, doc-switch requests, and the admin's
 * hover/select/deselect notifications that go with them. Links and buttons never act in edit
 * mode; Alt+click lets a click through to the page, and holding Alt hides the editor's marks.
 * Double-click on a plain-text field types it on the page; elsewhere it does no more than
 * one click. Arrow keys step the lock through editable regions in document order; Enter types the
 * locked one when it is plain text, and otherwise edits it; Alt+arrows move the locked row.
 *
 * The full-screen view holds a section's actions in the admin's rail or dock, so there a click
 * on a field locks the field itself (it is being edited) and a section is always a top-level
 * row. The edit view has no rail or dock: as upstream, a click locks the row and its tag carries
 * the actions.
 */
export const createSelection = ({
  access,
  blockOps,
  bridge,
  chip,
  getChrome = () => ({ actionsOnPage: true, bottomInset: 0, scale: 1 }),
  getClipboard = () => null,
  getNames = () => ({ fields: {}, sections: {} }),
  inline,
  linkWindow = window,
  onChange = () => {},
  overlay,
  registry,
  rowDrag,
  seams,
}: SelectionDeps): Selection => {
  // Alt held: the page reads as it would without the editor, and clicks go through to it
  let altHeld = false
  let pointerTarget: EventTarget | null = null
  let hovered: null | ScannedRegion = null
  let locked: null | ScannedRegion = null
  let chipRegion: null | ScannedRegion = null
  // Switch regions highlight locally but are not admin hovers — dedupe on what
  // the admin actually saw last
  let lastHoverSent: null | string = null
  // The gaps between sections: where the pointer is, the gap it is on, the marker holding
  // keyboard focus, the gap the admin's panel points at, and the one shown. Each gap is named by the
  // section above it.
  let pointer: null | { x: number; y: number } = null
  let focusGap: null | string = null
  let adminGap: null | string = null
  let shownGap: null | string = null
  // A section moving in the admin's panel: the row the drop line sits next to
  let adminDrop: null | PveRowAnchor = null

  const actionsOnPage = (): boolean => getChrome().actionsOnPage

  /** The row whose chip should show for a hovered region: itself, or the nearest marked row ancestor. */
  const rowRegionFor = (region: ScannedRegion): null | ScannedRegion => {
    if (region.kind === 'row') {
      return region
    }
    const rowElement = region.element.closest(`[${PVE_ATTR.field}][${PVE_ATTR.row}]`)
    if (!rowElement) {
      return null
    }
    return (
      registry.regions.find(
        (candidate) => candidate.kind === 'row' && candidate.element === rowElement,
      ) ?? null
    )
  }

  /** Top-level rows of the edited document, in page order: the page's sections. Once per scan. */
  let sectionsCache: { regions: ScannedRegion[]; sections: ScannedRegion[] } | null = null
  const sections = (): ScannedRegion[] => {
    if (sectionsCache?.regions === registry.regions) {
      return sectionsCache.sections.filter((section) => section.element.isConnected)
    }
    sectionsCache = { regions: registry.regions, sections: scanSections() }
    return sectionsCache.sections
  }
  const scanSections = (): ScannedRegion[] =>
    registry.regions.filter((region) => {
      if (
        region.kind !== 'row' ||
        !region.element.isConnected ||
        !access.matchesDoc(region.scope)
      ) {
        return false
      }
      for (
        let parent = region.element.parentElement?.closest(`[${PVE_ATTR.row}]`);
        parent;
        parent = parent.parentElement?.closest(`[${PVE_ATTR.row}]`) ?? null
      ) {
        const outer = registry.regions.find(
          (candidate) => candidate.kind === 'row' && candidate.element === parent,
        )
        if (outer && outer.scope === region.scope) {
          return false
        }
      }
      return true
    })

  /** The section a region sits in: its outermost marked row. */
  /**
   * Copy or paste about a section, named by its row id as well as its path: the page's
   * indexes can trail the form. Null for a section with no row id, which nothing can be done to.
   */
  const clipboardRequest = (
    action: 'copy' | 'paste',
    section: ScannedRegion,
  ): null | PveMessagePayloads['clipboard'] => {
    if (!section.rowId) {
      return null
    }
    const { path, rowId } = section
    return { action, path, rowId }
  }
  const sendClipboard = (request: null | PveMessagePayloads['clipboard']): void => {
    if (request) {
      bridge.send('clipboard', request)
    }
  }

  const sectionFor = (region: ScannedRegion): null | ScannedRegion => {
    const all = sections()
    return (
      all.find(
        (section) => section.element === region.element || section.element.contains(region.element),
      ) ?? null
    )
  }

  /**
   * A section's number: its place in the form, as the admin's panel counts it, so a section that
   * draws nothing still takes its number and the two never disagree.
   */
  const sectionNumber = (section: ScannedRegion): string =>
    sections().includes(section) ? String(rowIndexOf(section.path) + 1).padStart(2, '0') : ''

  const sectionName = (section: ScannedRegion): string =>
    getNames().sections[section.path] ?? access.regionLabel(section)

  const fieldLabel = (region: ScannedRegion): string =>
    region.kind === 'row'
      ? access.regionLabel(region)
      : (getNames().fields[region.path]?.label ?? access.regionLabel(region))

  const overlayTarget = (region: ScannedRegion) =>
    region.kind === 'row'
      ? { element: region.element, kind: 'section' as const, label: access.regionLabel(region) }
      : {
          element: region.element,
          icon: fieldIcon(getNames().fields[region.path]?.type),
          kind: 'field' as const,
          label: fieldLabel(region),
        }

  const sectionOps = (section: ScannedRegion): PveSectionOps => {
    if (bridge.readOnly) {
      return NO_OPS
    }
    const editable = access.isEditable(section)
    return { ...(blockOps.opsForRow(section) ?? NO_OPS), edit: editable, reveal: editable }
  }

  /** The section the full-screen view shows as selected: a locked row's section, never a locked field's. */
  const selectedSection = (): null | ScannedRegion =>
    locked && locked.kind === 'row' && locked.element.isConnected ? sectionFor(locked) : null

  type Gap = {
    above: ScannedRegion
    containerPath: string
    key: string
    left: number
    right: number
    scope: string
    x: number
    y: number
  }

  /** Every gap between two sections the editor may add between, top to bottom. */
  const gaps = (): Gap[] => {
    // The edit view's section tag carries Add above and Add below instead
    if (actionsOnPage() || bridge.readOnly) {
      return []
    }
    const byContainer = new Map<string, ScannedRegion[]>()
    for (const section of sections()) {
      if (!section.rowId || !isRowPath(section.path)) {
        continue
      }
      const key = `${section.scope}|${containerPathOf(section.path)}`
      byContainer.set(key, [...(byContainer.get(key) ?? []), section])
    }
    const all: Gap[] = []
    for (const rows of byContainer.values()) {
      if (!blockOps.opsForRow(rows[0]!)?.add) {
        continue
      }
      const rects = rows.map((row) => row.element.getBoundingClientRect())
      for (let i = 0; i < rows.length - 1; i++) {
        const above = rects[i]!
        const below = rects[i + 1]!
        const left = Math.min(above.left, below.left)
        const right = Math.max(above.right, below.right)
        all.push({
          above: rows[i]!,
          containerPath: containerPathOf(rows[i]!.path),
          key: rows[i]!.path,
          left,
          right,
          scope: rows[i]!.scope,
          x: (left + right) / 2,
          y: (above.bottom + below.top) / 2,
        })
      }
    }
    return all
  }

  /**
   * One Add section per gap: every gap keeps a marker the keyboard can reach, and the
   * page shows only the one holding focus, else the one under the pointer, else the one the admin's
   * panel points at. Added next to the section above by its row id: the page's indexes can trail
   * the form.
   */
  const syncSeams = (): void => {
    if (!seams) {
      return
    }
    const all = gaps()
    const keys = new Set(all.map((gap) => gap.key))
    const pointerGap = rowDrag.active ? null : gapAt(all, pointer, GAP_REACH * overlay.unit)
    if (focusGap && !keys.has(focusGap)) {
      focusGap = null
    }
    const shown = focusGap ?? pointerGap ?? (adminGap && keys.has(adminGap) ? adminGap : null)
    const held = getClipboard()
    seams.set(
      all.map((gap) => ({
        key: gap.key,
        name: sectionName(gap.above),
        // The copy lives in the admin; the page asks for it below the section above the gap
        paste: held
          ? {
              block: held.label,
              onPaste: () => sendClipboard(clipboardRequest('paste', gap.above)),
            }
          : undefined,
        onAdd: () =>
          blockOps.sendOp({
            anchor: { rowId: gap.above.rowId!, side: 'after' },
            containerPath: gap.containerPath,
            op: 'add',
            rowIndex: rowIndexOf(gap.above.path) + 1,
            scope: gap.scope,
          }),
        onFocus: (focused) => {
          focusGap = focused ? gap.key : focusGap === gap.key ? null : focusGap
          syncSeams()
        },
        shown: gap.key === shown,
        x: gap.x,
        y: gap.y,
      })),
    )
    if (shown !== shownGap) {
      shownGap = shown
      onChange()
    }
  }

  /**
   * The drop line for a move the admin's panel is making, next to a section by its row id.
   * `reveal` scrolls the page to it when it is out of view: only when it moves, so the editor can
   * still scroll the page while holding it.
   */
  const placeDrop = (reveal: boolean): void => {
    if (rowDrag.active) {
      return
    }
    const anchor = adminDrop
    const row = anchor ? sections().find((section) => section.rowId === anchor.rowId) : undefined
    const y = rowDrag.showNextTo(anchor && row ? { row, side: anchor.side } : null)
    if (reveal && y !== null && (y < 0 || y > window.innerHeight)) {
      window.scrollTo({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        top: Math.max(0, window.scrollY + y - window.innerHeight / 2),
      })
    }
  }

  // The tag pins to the selected section; otherwise it follows the hover. Switch regions never get
  // one. Edit and show-in-layout ride on row editability alone, independent of block-op config.
  const syncChip = (): void => {
    let chipRow: null | ScannedRegion
    if (actionsOnPage()) {
      const active = locked ?? hovered
      const switching = active ? access.isSwitchRegion(active) : false
      chipRow = active && !switching ? rowRegionFor(active) : null
    } else {
      const hoveredSection =
        hovered?.kind === 'row' && !access.isSwitchRegion(hovered) ? sectionFor(hovered) : null
      chipRow = selectedSection() ?? hoveredSection
    }
    const ops = chipRow && !bridge.readOnly ? blockOps.opsForRow(chipRow) : null
    const editable = chipRow !== null && !bridge.readOnly && access.isEditable(chipRow)
    if (chipRow && (ops || editable)) {
      chipRegion = chipRow
      const isSection = sections().includes(chipRow)
      chip.show(
        chipRow.element,
        {
          ...(ops ?? { add: false, duplicate: false, move: false, remove: false }),
          // A whole section copies and takes a paste below it; the panel has them otherwise
          copy: isSection && actionsOnPage(),
          edit: editable,
          paste: isSection && actionsOnPage() && Boolean(ops?.add) && getClipboard() !== null,
          reveal: editable,
        },
        {
          actions: actionsOnPage(),
          name: isSection ? sectionName(chipRow) : access.regionLabel(chipRow),
          number: isSection
            ? sectionNumber(chipRow)
            : String(rowIndexOf(chipRow.path) + 1).padStart(2, '0'),
        },
      )
    } else {
      chipRegion = null
      chip.hide()
    }
    syncSeams()
  }

  const setHovered = (region: null | ScannedRegion): void => {
    if (hovered?.regionId === region?.regionId && hovered?.element === region?.element) {
      return
    }
    const changedIdentity = hovered?.regionId !== region?.regionId
    hovered = region
    const switching = region ? access.isSwitchRegion(region) : false
    overlay.setHover(
      region
        ? switching
          ? { element: region.element, label: access.scopeLabel(region.scope) }
          : overlayTarget(region)
        : null,
    )
    syncChip()

    if (changedIdentity) {
      const visible = region && !switching ? region : null
      if ((visible?.regionId ?? null) !== lastHoverSent) {
        lastHoverSent = visible?.regionId ?? null
        bridge.send(
          'hover',
          visible ? { path: visible.path, regionId: visible.regionId, scope: visible.scope } : null,
        )
      }
      onChange()
    }
  }

  /**
   * Click-to-lock: a persistent "selected" highlight that keeps the row's chip
   * reachable. Clearing the lock or moving it to a different region notifies
   * the admin (`deselect` — closes the popover) unless the change was
   * admin-initiated in the first place.
   */
  const setLocked = (
    region: null | ScannedRegion,
    opts: { notify: boolean } = { notify: true },
  ): void => {
    if (locked?.regionId === region?.regionId && locked?.element === region?.element) {
      return
    }
    const hadLock = locked !== null
    const changedIdentity = locked?.regionId !== region?.regionId
    locked = region
    overlay.setLocked(region ? overlayTarget(region) : null)
    syncChip()
    if (opts.notify && hadLock && changedIdentity) {
      bridge.send('deselect', null)
    }
    onChange()
  }

  /** Ask the admin to edit the region, then lock it: the message goes first, so the field opens at once. */
  const sendSelect = (
    region: ScannedRegion,
    point?: { x: number; y: number },
    keyboard?: true,
  ): void => {
    const target = actionsOnPage()
      ? // Rows stand in for their leaves: the tag stays on the section with its actions
        (rowRegionFor(region) ?? region)
      : region.kind === 'row'
        ? (sectionFor(region) ?? region)
        : region
    // A different selection closes whatever the admin had open, before the new one opens
    if (locked && locked.regionId !== target.regionId) {
      bridge.send('deselect', null)
    }
    const rect = region.element.getBoundingClientRect()
    bridge.send('select', {
      ...(keyboard ? { keyboard } : {}),
      path: region.path,
      point,
      rect: { height: rect.height, width: rect.width, x: rect.left, y: rect.top },
      regionId: region.regionId,
      scope: region.scope,
    })
    setLocked(target, { notify: false })
  }

  /**
   * The editor picks a row on the page by its own space, or a section by its tag. The edit view locks
   * it for its tag. The full-screen view, where the row is always a section, also tells the admin
   * every time, so the panel opens the section even when the page already had it selected: a
   * selection the page only reports again while it redraws never comes as a `select`.
   */
  const pick = (region: ScannedRegion, point?: { x: number; y: number }): void => {
    if (actionsOnPage()) {
      setLocked(region)
      return
    }
    sendSelect(region, point)
  }

  /** The scope of another document the target sits in, when the editor may open it. */
  const foreignScopeAt = (target: EventTarget | null): null | string => {
    if (!(target instanceof Element) || bridge.readOnly) {
      return null
    }
    const scope = target.closest(`[${PVE_ATTR.scope}]`)?.getAttribute(PVE_ATTR.scope)
    return scope && !access.matchesDoc(scope) && parseScope(scope) ? scope : null
  }

  const regionFromEventTarget = (target: EventTarget | null): null | ScannedRegion => {
    if (!(target instanceof Element)) {
      return null
    }
    // Nearest actionable marked ancestor: a denied leaf inside an allowed row
    // still selects the row; a region of another document is a doc-switch target.
    for (
      let element = target.closest(`[${PVE_ATTR.field}]`);
      element;
      element = element.parentElement?.closest(`[${PVE_ATTR.field}]`) ?? null
    ) {
      const region = registry.regionForElement(element)
      if (
        region &&
        (access.isEditable(region) || access.isViewOnly(region) || access.isSwitchRegion(region))
      ) {
        // The full-screen view selects whole sections: a nested row's own space stands for its section
        if (region.kind === 'row' && !actionsOnPage() && !access.isSwitchRegion(region)) {
          return sectionFor(region) ?? region
        }
        return region
      }
    }
    return null
  }

  const setAlt = (held: boolean): void => {
    if (altHeld === held) {
      return
    }
    altHeld = held
    overlay.setBrowsing?.(held)
  }

  /** The hover for whatever is under the pointer: none while Alt is held or over the overlay's UI. */
  const syncHover = (target: EventTarget | null): void => {
    if (rowDrag.active) {
      return
    }
    if (altHeld) {
      setHovered(null)
      return
    }
    // Pointer over the overlay's own UI (chip, add buttons): keep the current hover
    if (overlay.layerContains(target)) {
      return
    }
    setHovered(regionFromEventTarget(target))
  }

  // Pointer moves come faster than frames: the gap under the pointer is worked out once a frame
  let seamFrame: null | number = null
  const syncSeamsNextFrame = (): void => {
    if (seamFrame !== null) {
      return
    }
    seamFrame = requestAnimationFrame(() => {
      seamFrame = null
      syncSeams()
    })
  }

  const onPointerMove = (event: PointerEvent): void => {
    pointerTarget = event.target
    pointer = { x: event.clientX, y: event.clientY }
    setAlt(event.altKey)
    syncHover(event.target)
    syncSeamsNextFrame()
  }

  const onPointerLeave = (): void => {
    pointerTarget = null
    pointer = null
    if (!rowDrag.active) {
      setHovered(null)
    }
    syncSeams()
  }

  /**
   * Alt+click goes through to the page. A link is followed here rather than by the browser,
   * because Chromium downloads the target of a plain Alt+click.
   */
  const passThrough = (event: MouseEvent): void => {
    const link = linkFromTarget(event.target)
    if (link && followLink(link, linkWindow)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  // One click edits a field: the admin opens it. A click on a section's own space selects the
  // section. The second click of a double-click does nothing more, so a double-click stays free
  // for typing on the page.
  const onClick = (event: MouseEvent): void => {
    if (overlay.layerContains(event.target)) {
      return
    }
    if (event.altKey) {
      passThrough(event)
      return
    }
    const region = regionFromEventTarget(event.target)
    if (!region) {
      // Links and buttons outside marked regions don't act in edit mode either
      if (isPageControl(event.target)) {
        event.preventDefault()
        event.stopPropagation()
      }
      // Space inside another document's region (a header's logo, which comes from code) opens
      // that document; unmarked page space clears the current selection
      const foreign = foreignScopeAt(event.target)
      if (foreign && event.detail <= 1) {
        event.preventDefault()
        event.stopPropagation()
        bridge.send('doc-switch-request', { scope: foreign })
        return
      }
      setLocked(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.detail > 1) {
      return
    }
    if (access.isSwitchRegion(region)) {
      bridge.send('doc-switch-request', { path: region.path, scope: region.scope })
    } else if (region.kind === 'row') {
      pick(region, { x: event.clientX, y: event.clientY })
    } else {
      sendSelect(region, { x: event.clientX, y: event.clientY })
    }
  }

  // Kept from reaching the page, so its own double-click handlers stay quiet in edit mode. On a
  // plain-text field it types the field on the page
  const onDblClick = (event: MouseEvent): void => {
    if (event.altKey || overlay.layerContains(event.target)) {
      return
    }
    const region = regionFromEventTarget(event.target)
    if (!region) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (inline?.canType(region)) {
      inline.request(region, { x: event.clientX, y: event.clientY })
    }
  }

  // The second mousedown of a double-click would select a word — suppress it on marked regions
  const onMouseDown = (event: MouseEvent): void => {
    if (
      event.detail > 1 &&
      !event.altKey &&
      !overlay.layerContains(event.target) &&
      regionFromEventTarget(event.target)
    ) {
      event.preventDefault()
    }
  }

  /** Editable leaves and rows in document order — what arrow keys step through. */
  const navigableRegions = (): ScannedRegion[] =>
    registry.regions.filter(
      (region) =>
        region.kind !== 'container' && region.element.isConnected && access.isEditable(region),
    )

  /** Scrolls an element into the page's view unless it's already there. */
  const reveal = (element: Element, block: 'center' | 'nearest' | 'start'): void => {
    const rect = element.getBoundingClientRect()
    const viewport = window.innerHeight - getChrome().bottomInset * overlay.unit
    if (rect.top >= 0 && rect.top < viewport * 0.6) {
      return
    }
    if (rect.top >= 0 && rect.bottom <= viewport) {
      return
    }
    if (block === 'start') {
      // A section's top under the top edge: room for its tag, and with the rail open for the
      // entry above it too (admin pixels, so the same at any preview scale)
      const margin = getChrome().bottomInset > 0 ? SECTION_MARGIN_DOCK : SECTION_MARGIN_RAIL
      window.scrollTo({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        top: Math.max(0, window.scrollY + rect.top - margin * overlay.unit),
      })
    } else if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block })
    }
  }

  const lockAndReveal = (region: ScannedRegion): void => {
    setLocked(region)
    const rect = region.element.getBoundingClientRect()
    if (
      (rect.top < 0 || rect.bottom > window.innerHeight) &&
      typeof region.element.scrollIntoView === 'function'
    ) {
      region.element.scrollIntoView({ block: 'nearest' })
    }
  }

  const stepLock = (direction: -1 | 1): void => {
    const regions = navigableRegions()
    if (regions.length === 0) {
      return
    }
    const current = locked
      ? regions.findIndex((region) => region.regionId === locked?.regionId)
      : -1
    const next =
      current === -1
        ? direction === 1
          ? 0
          : regions.length - 1
        : Math.max(0, Math.min(regions.length - 1, current + direction))
    lockAndReveal(regions[next]!)
  }

  // Keys only act on the editing canvas — never while the page's own controls have focus
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Alt') {
      setAlt(true)
      syncHover(pointerTarget)
      return
    }
    if (event.key === 'Escape' && locked) {
      setLocked(null)
      return
    }
    if (event.defaultPrevented || isTypingTarget(event)) {
      return
    }
    // Copy and paste live in the admin too: Cmd/Ctrl+C with a section selected, unless words
    // are selected, and Cmd/Ctrl+V below the selected section or, with none, at the end. A selected
    // field counts as its section, as it does in the admin's panel. A held key pastes once
    const clipboardAction = clipboardShortcut(event)
    if (clipboardAction) {
      const section = locked?.element.isConnected ? sectionFor(locked) : null
      if (clipboardAction === 'copy') {
        if (section && !hasTextSelection(document)) {
          event.preventDefault()
          if (!event.repeat) {
            sendClipboard(clipboardRequest('copy', section))
          }
        }
        return
      }
      event.preventDefault()
      if (!event.repeat) {
        sendClipboard(section ? clipboardRequest('paste', section) : { action: 'paste' })
      }
      return
    }
    // Undo/redo live in the admin; the shortcut works from the page too
    const history = historyShortcut(event)
    if (history && !bridge.readOnly) {
      event.preventDefault()
      bridge.send('history', { action: history })
      return
    }
    if (event.ctrlKey || event.metaKey) {
      return
    }
    if (event.altKey && !event.shiftKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const row = locked ? rowRegionFor(locked) : null
      if (row) {
        event.preventDefault()
        blockOps.moveRow(row, event.key === 'ArrowDown' ? 1 : -1)
      }
      return
    }
    if (event.altKey || event.shiftKey) {
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      stepLock(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (event.key === 'Enter' && locked) {
      event.preventDefault()
      if (inline?.canType(locked)) {
        const target = locked
        // Refused (a field the page couldn't yet tell isn't text): opened, as any other
        inline.request(target, null, () => sendSelect(target, anchorNear(target.element)))
      } else {
        sendSelect(locked, anchorNear(locked.element), true)
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === 'Alt') {
      setAlt(false)
      syncHover(pointerTarget)
    }
  }

  // Alt released in another window never reaches this one
  const onBlur = (): void => {
    if (altHeld) {
      setAlt(false)
      syncHover(pointerTarget)
    }
  }

  // The deepest element under a pointer that hasn't moved since editing started: the browser keeps
  // :hover current whether or not anything listened for the move
  const resyncHover = (): void => {
    const resting = Array.from(document.querySelectorAll(':hover')).pop() ?? null
    if (resting) {
      pointerTarget = resting
      syncHover(resting)
    }
  }

  const findSection = (path: string): null | ScannedRegion =>
    sections().find(
      (section) => (section.element.getAttribute(PVE_ATTR.field) ?? section.path) === path,
    ) ?? null

  return {
    attach: () => {
      document.addEventListener('pointermove', onPointerMove, { passive: true })
      document.documentElement.addEventListener('pointerleave', onPointerLeave)
      document.addEventListener('mousedown', onMouseDown, { capture: true })
      document.addEventListener('click', onClick, { capture: true })
      document.addEventListener('dblclick', onDblClick, { capture: true })
      document.addEventListener('keydown', onKeyDown)
      document.addEventListener('keyup', onKeyUp)
      window.addEventListener('blur', onBlur)
      resyncHover()
    },
    chipAction: (action) => {
      const row = chipRegion
      if (!row) {
        return
      }
      if (action === 'edit') {
        sendSelect(row, anchorNear(row.element))
        return
      }
      if (action === 'show-in-layout') {
        setLocked(row)
        bridge.send('reveal', { path: row.path, regionId: row.regionId, scope: row.scope })
        return
      }
      if (action === 'copy' || action === 'paste-below') {
        sendClipboard(clipboardRequest(action === 'copy' ? 'copy' : 'paste', row))
        return
      }
      blockOps.rowAction(row, action)
    },
    chipDragStart: (event) => {
      if (chipRegion) {
        rowDrag.start(chipRegion, event)
      }
    },
    clearLock: () => {
      if (actionsOnPage()) {
        setLocked(null, { notify: false })
        return
      }
      // The popover closed. A field's edit ends on its section, so its actions come back; a
      // section edited as a whole stays selected
      if (locked && locked.kind !== 'row') {
        setLocked(sectionFor(locked), { notify: false })
      }
    },
    detach: () => {
      document.removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
      document.removeEventListener('mousedown', onMouseDown, { capture: true })
      document.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('dblclick', onDblClick, { capture: true })
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      setAlt(false)
      pointerTarget = null
      pointer = null
      if (seamFrame !== null) {
        cancelAnimationFrame(seamFrame)
        seamFrame = null
      }
      focusGap = null
      adminGap = null
      adminDrop = null
    },
    editField: (path) => {
      const candidates = registry.regions.filter(
        (region) =>
          region.element.isConnected &&
          access.matchesDoc(region.scope) &&
          access.isEditable(region),
      )
      const region =
        candidates.find((candidate) => candidate.kind === 'field' && candidate.path === path) ??
        candidates.find((candidate) => candidate.path === path) ??
        candidates.find(
          (candidate) => candidate.kind === 'field' && candidate.path.startsWith(`${path}.`),
        )
      if (!region) {
        return
      }
      reveal(region.element, 'center')
      const rect = region.element.getBoundingClientRect()
      sendSelect(region.path === path ? region : { ...region, path }, {
        x: rect.left + Math.min(40, rect.width / 2),
        y: rect.top + Math.min(20, rect.height / 2),
      })
    },
    flashPath: (path) => {
      const kindOrder = { container: 2, field: 0, row: 1 } as const
      const candidates = registry.regions
        .filter((region) => region.path === path && region.element.isConnected)
        .sort(
          (a, b) =>
            Number(access.matchesDoc(b.scope)) - Number(access.matchesDoc(a.scope)) ||
            kindOrder[a.kind] - kindOrder[b.kind],
        )
      const target = candidates[0]
      if (!target) {
        return
      }
      const rect = target.element.getBoundingClientRect()
      const outOfView = rect.bottom < 0 || rect.top > window.innerHeight
      if (outOfView && typeof target.element.scrollIntoView === 'function') {
        target.element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      overlay.flash(target.element)
    },
    outline: () => {
      const selected = selectedSection()
      const field =
        locked && locked.kind === 'field' && locked.element.isConnected
          ? { region: locked, state: 'editing' as const }
          : hovered &&
              hovered.kind === 'field' &&
              hovered.element.isConnected &&
              access.matchesDoc(hovered.scope)
            ? { region: hovered, state: 'hover' as const }
            : null
      return {
        drop: rowDrag.drop,
        field: field
          ? {
              path: field.region.path,
              rect: rectOf(field.region.element),
              regionId: field.region.regionId,
              state: field.state,
            }
          : null,
        sections: sections().map((section) => ({
          blockType: section.blockType,
          ops: sectionOps(section),
          path: section.path,
          rect: rectOf(section.element),
          regionId: section.regionId,
          rowId: section.rowId,
        })),
        gap: shownGap,
        selected: selected?.path ?? null,
        viewport: { height: window.innerHeight, width: window.innerWidth },
      }
    },
    pickSection: (path) => {
      const section = findSection(path)
      if (!section) {
        return
      }
      pick(section)
      reveal(section.element, 'start')
    },
    reset: () => {
      setLocked(null, { notify: false })
      setHovered(null)
    },
    resolveAfterRescan: (regions) => {
      if (locked) {
        // The same region under a new path (its row moved) is still the selection
        const relocated = relocate(locked, regions)
        // Gone from the page isn't dismissed by the editor: an emptied heading stops drawing while
        // its popover is still being typed in. The admin closes the popover itself if its row
        // leaves the form.
        setLocked(relocated ?? null, { notify: false })
      }
      if (hovered && !hovered.element.isConnected) {
        setHovered(regions.find((region) => region.regionId === hovered?.regionId) ?? null)
      }
      // Names, numbers and gaps follow the page's new order
      syncChip()
    },
    sectionAction: ({ action, path, toIndex }) => {
      const section = findSection(path)
      if (!section || bridge.readOnly) {
        return
      }
      const ops = sectionOps(section)
      switch (action) {
        case 'edit':
          if (ops.edit) {
            sendSelect(section, anchorNear(section.element))
          }
          break
        case 'reveal':
          if (ops.reveal) {
            setLocked(section, { notify: false })
            bridge.send('reveal', {
              path: section.path,
              regionId: section.regionId,
              scope: section.scope,
            })
          }
          break
        case 'add-above':
        case 'add-below':
        case 'duplicate':
        case 'remove':
          blockOps.rowAction(section, action)
          break
        case 'move-down':
        case 'move-up':
          blockOps.moveRow(section, action === 'move-up' ? -1 : 1)
          break
        case 'move-to': {
          // `toIndex` is the stored index of the shown section to land next to (the rail's drop)
          if (!ops.move || typeof toIndex !== 'number' || !Number.isInteger(toIndex)) {
            return
          }
          const target = blockOps
            .siblingRows(section)
            .find((row) => rowIndexOf(row.element.getAttribute(PVE_ATTR.field) ?? row.path) === toIndex)
          if (target) {
            blockOps.moveNextTo(section, target)
          }
          break
        }
      }
    },
    selectSection: (path) => {
      const section = findSection(path)
      if (!section) {
        return
      }
      setLocked(section)
      reveal(section.element, 'start')
    },
    showDrop: (anchor) => {
      const moved = anchor?.rowId !== adminDrop?.rowId || anchor?.side !== adminDrop?.side
      adminDrop = anchor
      placeDrop(moved)
    },
    showGap: (after) => {
      adminGap = after
      // A gap pointed at from the panel comes into view, so its Add section can be seen
      const gap = after ? gaps().find((candidate) => candidate.key === after) : undefined
      if (gap && (gap.y < 0 || gap.y > window.innerHeight)) {
        window.scrollTo({
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          top: Math.max(0, window.scrollY + gap.y - window.innerHeight / 2),
        })
      }
      syncSeams()
    },
    syncChrome: () => {
      syncChip()
      placeDrop(false)
    },
  }
}
