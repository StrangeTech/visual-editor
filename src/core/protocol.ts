export const PROTOCOL_VERSION = 1

export const MESSAGE_TYPE_PREFIX = 'payload-visual-editor'

// Keep in sync with the package version on release
export const SDK_VERSION = '1.1.0'

/** Prefix for the editor's console messages. */
export const LOG_PREFIX = '[Strange Tech Visual Editor]'

export type PveDocRef = {
  collection?: string
  global?: string
  id?: string
}

export type PveFieldPermissions = {
  update: boolean
}

export type PvePermissionSummary = {
  canPublish: boolean
  canSave: boolean
  fields: Record<string, PveFieldPermissions>
}

export type PveRegionKind = 'container' | 'field' | 'row'

export type PveRegion = {
  /** Marked by automatic markup, not by the site's own code. */
  auto?: boolean
  blockType?: string
  kind: PveRegionKind
  path: string
  regionId: string
  rowId?: string
  scope: string
}

/** Text the overlay renders on the page; the admin sends it translated in `hello`. */
export type PveOverlayStrings = {
  addBlock: string
  addBlockAbove: string
  addBlockBelow: string
  /** The marker in a gap between two sections, read out with the section above it. */
  addSectionAfter: string
  /** The edit view's tag: copy the section. */
  copySection: string
  dragToReorder: string
  duplicateBlock: string
  editBlock: string
  /** Shown faintly in a field emptied to nothing, while editing, so it can still be clicked. */
  emptyField: string
  /** Typing on the page: the counter under the field, as the kit's counter words it. */
  inlineCounter: string
  /** The counter past the limit. */
  inlineCounterOver: string
  /** The keys hint: what Enter does in a text field (ends typing), and Escape. */
  inlineDone: string
  /** The keys hint: what Enter does in a textarea. */
  inlineNewLine: string
  /** After the field's name on its tag while typing ("Headline · typing"). */
  inlineTyping: string
  /** The edit view's tag, while a copy is held. */
  pasteBelow: string
  /** A gap's paste, the copy's block put in: "Paste Testimonials". */
  pasteNamed: string
  /** The same, read out with the section above the gap: "Paste Testimonials after Hero". */
  pasteNamedAfter: string
  removeBlock: string
  /** The section tag's own button: selects the section it names. Used when the tag has no words. */
  selectSection: string
  /** The same button named by the tag's words: "02 Selected projects, select section". */
  selectSectionNamed: string
  showInLayout: string
  /** The tag on content whose change is on its way to the page. */
  updating: string
}

export const DEFAULT_OVERLAY_STRINGS: PveOverlayStrings = {
  addBlock: 'Add section',
  addBlockAbove: 'Add above',
  addBlockBelow: 'Add below',
  addSectionAfter: 'Add section after {{name}}',
  copySection: 'Copy',
  dragToReorder: 'Drag to move',
  duplicateBlock: 'Duplicate',
  editBlock: 'Edit',
  emptyField: 'Empty',
  inlineCounter: '{{length}} / {{max}}',
  inlineCounterOver: '{{length}} / {{max}}, {{over}} too many',
  inlineDone: 'done',
  inlineNewLine: 'new line',
  inlineTyping: 'typing',
  pasteBelow: 'Paste below',
  pasteNamed: 'Paste {{block}}',
  pasteNamedAfter: 'Paste {{block}} after {{name}}',
  removeBlock: 'Remove',
  selectSection: 'Select section',
  selectSectionNamed: '{{name}}, select section',
  showInLayout: 'Show in form',
  updating: 'Updating',
}

/**
 * The admin's brand roles and faces, for the overlay inside the page: the page has neither the
 * admin's custom properties nor its @font-face rules. Colours are CSS colour strings; `fonts` are
 * the admin's own font files for its body and mono families.
 */
export type PveTheme = {
  accent?: string
  dark?: string
  fontBody?: string
  fontMono?: string
  fonts?: { family: string; src: string; style?: string; weight?: string }[]
  light?: string
  onAccent?: string
}

/** How the admin shows the page, so the overlay keeps its own size and stays clear of the admin's chrome. */
export type PveChrome = {
  /**
   * The full-screen view's rail and dock hold a section's actions; without them (the edit view)
   * the section tag on the page carries them.
   */
  actionsOnPage: boolean
  /** Page space kept free under the admin's floating dock, in admin pixels. */
  bottomInset: number
  /** Admin pixels per page pixel (the preview's CSS scale). The overlay divides its sizes by it. */
  scale: number
}

export const DEFAULT_CHROME: PveChrome = { actionsOnPage: true, bottomInset: 0, scale: 1 }

/** A box in the page's viewport, in page CSS pixels. */
export type PveRect = { height: number; left: number; top: number; width: number }

export type PveOpKind = 'add' | 'duplicate' | 'move' | 'remove'

export type PveBlockOps = Record<PveOpKind, boolean>

export const ALL_BLOCK_OPS: PveBlockOps = { add: true, duplicate: true, move: true, remove: true }

export type PveSectionOps = PveBlockOps & { edit: boolean; reveal: boolean }

/** One top-level section of the edited document, where it sits in the page's viewport. */
export type PveOutlineSection = {
  blockType?: string
  /** What may be done to it: block ops plus edit and reveal. */
  ops: PveSectionOps
  path: string
  rect: PveRect
  regionId: string
  rowId?: string
}

export type PveOutlineField = {
  path: string
  rect: PveRect
  regionId: string
}

/** A section being dragged on the page, and the row it would land next to. */
export type PveOutlineDrop = { anchor: PveRowAnchor; rowId: string }

/** Every section in order, the selection and the field under edit, for the admin's rail and dock. */
export type PveOutline = {
  /** A section being dragged on the page, for the panel to draw the same drop line. */
  drop?: null | PveOutlineDrop
  /** A field being edited (its popover open) or, failing that, hovered. */
  field: (PveOutlineField & { state: 'editing' | 'hover' }) | null
  /** The gap the page shows its Add section in, by the path of the section above it. */
  gap?: null | string
  sections: PveOutlineSection[]
  /** The selected section's path, when a whole section is selected. */
  selected: null | string
  viewport: { height: number; width: number }
}

/** `copy` and `paste-below` are the admin's own: the panel's menu runs them, never the page. */
export type PveSectionAction =
  | 'add-above'
  | 'add-below'
  | 'copy'
  | 'duplicate'
  | 'edit'
  | 'move-down'
  | 'move-to'
  | 'move-up'
  | 'paste-below'
  | 'remove'
  | 'reveal'

/** A row the destination is next to, by id: the page can trail the form, so its indexes can't. */
export type PveRowAnchor = { rowId: string; side: 'after' | 'before' }

export type PveOp = {
  /** Add: next to this row. Move: to this side of this row. Wins over `rowIndex`/`moveToIndex`. */
  anchor?: PveRowAnchor
  blockType?: string
  containerPath: string
  moveFromIndex?: number
  moveToIndex?: number
  op: PveOpKind
  opId: string
  rowId?: string
  rowIndex?: number
  scope: string
  /** Move: one shown section up (-1) or down (1) from where the form holds the row now. */
  step?: -1 | 1
  /** With `step`: the rows the page draws. Rows that draw nothing are stepped over. */
  visibleRowIds?: string[]
}

/** Viewport-relative geometry of a clicked region, in iframe CSS pixels. */
export type PveRegionGeometry = {
  point?: { x: number; y: number }
  rect?: { height: number; width: number; x: number; y: number }
}

export type PveMessagePayloads = {
  /** What the edited document holds that the page may show, for automatic markup. */
  'auto-values': PveAutoValues
  breakpoint: { breakpoint: string }
  /** The admin's view of the page changed: preview scale, dock inset, where the actions live. */
  chrome: PveChrome
  /**
   * Copy or paste from the page: its tag, its gaps, or Cmd/Ctrl+C and V with a section
   * selected. The copy lives in the admin. Paste goes below the section, or with none at the end.
   * The section is named by its row id as well as its path: the page can trail the form.
   */
  clipboard:
    | { action: 'copy'; path: string; rowId: string }
    | { action: 'paste'; path: string; rowId: string }
    | { action: 'paste'; path?: undefined; rowId?: undefined }
  /** The copy the admin holds, for the page's paste entries; null when it holds none. */
  'clipboard-state': PveClipboardState | null
  /** Sent by either side when the current selection is dismissed (SDK lock cleared / admin popover closed). */
  deselect: null
  'doc-status': { isDirty: boolean; publishedStatus?: string; saving: boolean }
  /** Open another document (a header or footer global): at `path` when a field was clicked. */
  'doc-switch-request': { path?: string; scope: string }
  /** Open a field's editor from the admin (the rail's field links): the page answers with `select`. */
  'edit-field': { path: string }
  'edit-mode': { enabled: boolean }
  focus: { path: string }
  /** Undo/redo shortcut pressed on the page — the history lives in the admin. */
  history: { action: 'redo' | 'undo' }
  hello: {
    /** Ops enabled by plugin config; omitted = all enabled. */
    blockOps?: PveBlockOps
    breakpoint?: string
    chrome?: PveChrome
    docs: PveDocRef[]
    editMode: boolean
    labels: Record<string, string>
    locale?: string
    /** Outline every editable region until turned off; omitted = off. */
    outlineAll?: boolean
    permissions: PvePermissionSummary
    /** Translated overlay text; missing entries fall back to English. */
    strings?: Partial<PveOverlayStrings>
    theme?: PveTheme
  }
  'hello-ack': { draft?: boolean; sdkVersion: string }
  hover: { path: string; regionId: string; scope: string } | null
  /** Typing on the page ended: the value before it started and after, for one history step. */
  'inline-end': { after: string; before: string; path: string }
  /** A field's validation error while it is typed on the page; null when it has none. */
  'inline-error': { message: null | string; path: string }
  /**
   * The admin's answer to `inline-start`: the field to type, by the path it is written to (a
   * link's words are `<link>.label`), or a refusal, after which a double-click does what it did.
   */
  'inline-field': PveInlineField | { path: string; refused: true }
  /** Each change typed on the page: the field's whole value. */
  'inline-input': { path: string; value: string }
  /** A double-click (or Enter) on a marked field asks to type it on the page. */
  'inline-start': { path: string }
  locale: { locale: string }
  /**
   * Names the admin works out from the form: each section's title and each field's label and
   * kind, keyed by path, for the tags on the page; and what each empty list says.
   */
  names: {
    /** `max` and `required` are the field's text limit and whether it must be filled. */
    fields: Record<string, { label: string; max?: number; required?: boolean; type: string }>
    /** By the list's path: its Add ("Add quote") and, inside a section, a note ("No quotes yet"). */
    lists?: Record<string, { add: string; empty?: string }>
    sections: Record<string, string>
  }
  op: PveOp
  'op-ack': { error?: string; ok: boolean; opId: string }
  /** Sections, selection and the field under edit, for the admin's rail and dock. */
  outline: PveOutline
  /** Toolbar "Outline all": outline every editable region on the page. */
  'outline-all': { enabled: boolean }
  /**
   * Fields the editor just changed whose new value has not reached the page yet. `text` is the
   * value when it is plain text, so the page can tell when it has landed.
   */
  pending: { fields: { path: string; text?: string }[] }
  /**
   * Site → admin when the SDK starts, before any session: a soft navigation in the preview mounts
   * a new SDK and fires no iframe `load`, so the admin answers with a fresh hello. Sent with an
   * empty session id.
   */
  ready: null
  /**
   * `scopes`: every document the page draws, its regions' and any with no marked field (a header
   * with no nav items, whose logo opens it).
   */
  regions: { regions: PveRegion[]; scopes?: string[] }
  /** Chip "show in layout": reveal the region's field in the admin fields panel, isolating its ancestor rows. */
  reveal: { path: string; regionId: string; scope: string }
  /** An action on a whole section from the admin's rail or dock. `toIndex` goes with `move-to`. */
  'section-action': { action: PveSectionAction; path: string; toIndex?: number }
  /** `keyboard`: opened with Enter, so focus goes on to the section's fields. */
  select: {
    keyboard?: true
    path: string
    regionId: string
    scope: string
  } & PveRegionGeometry
  /** Select a section from the admin (the rail), scrolling it into view. */
  'select-section': { path: string }
  /**
   * A section is moving in the admin's panel: the page draws its drop line next to this row (null:
   * none), so the move shows on the page too.
   */
  'show-drop': { anchor: null | PveRowAnchor }
  /** The admin's panel points at the gap under this section (null: none): the page shows it. */
  'show-gap': { after: null | string }
}

export type PveMessageType = keyof PveMessagePayloads

/** A copied section, as the page names it: its block and the block's name. */
export type PveClipboardState = { blockType: string; label: string }

/** A plain-text field to type on the page. */
export type PveInlineField = {
  /** The editor's accessible name: "Headline, Hero". */
  label: string
  /** The text limit, when the field has one. */
  max?: number
  /** A textarea: Enter adds a line break. */
  multiline: boolean
  /** The path the typed value is written to; the page asked for it or for a link holding it. */
  path: string
  required: boolean
  value: string
}

// --- Automatic markup, admin to page ---

/**
 * A value the page may show as text. `line` is a text field, `lines` a textarea, `rich` rich text
 * as plain text, and `link` a link's label, whose `path` is the link group it labels.
 */
export type PveAutoText = { kind: 'line' | 'lines' | 'link' | 'rich'; path: string; text: string }

/** An upload and the URLs of its file: the original, the thumbnail and each image size. */
export type PveAutoImage = { path: string; urls: string[] }

/** A row of a blocks field, in the form's order. */
export type PveAutoRow = { blockType?: string; id: string; path: string }

/** Everything automatic markup reads, for the document `scope` names. */
export type PveAutoValues = {
  images: PveAutoImage[]
  rows: PveAutoRow[]
  scope: string
  texts: PveAutoText[]
}

export type PveMessage<T extends PveMessageType = PveMessageType> = {
  [K in T]: {
    payload: PveMessagePayloads[K]
    sessionId: string
    type: `${typeof MESSAGE_TYPE_PREFIX}:${K}`
    version: number
  }
}[T]

export const createPveMessage = <T extends PveMessageType>(
  type: T,
  sessionId: string,
  payload: PveMessagePayloads[T],
): PveMessage<T> =>
  ({
    payload,
    sessionId,
    type: `${MESSAGE_TYPE_PREFIX}:${type}`,
    version: PROTOCOL_VERSION,
  }) as PveMessage<T>

export const isPveMessage = (data: unknown): data is PveMessage => {
  if (typeof data !== 'object' || data === null) {
    return false
  }
  const message = data as Record<string, unknown>
  return (
    typeof message.type === 'string' &&
    message.type.startsWith(`${MESSAGE_TYPE_PREFIX}:`) &&
    typeof message.sessionId === 'string' &&
    typeof message.version === 'number' &&
    'payload' in message
  )
}

export const hasCompatibleVersion = (message: PveMessage): boolean =>
  message.version === PROTOCOL_VERSION
