/**
 * Shapes of the messages the preview frame sends the admin. The bridge already checks origin,
 * source and session; this checks the payload, so a broken or forged one is dropped before any
 * handler reads it. Only types the admin listens for are accepted.
 */

type Check = (value: unknown) => boolean

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const isInteger = (value: unknown): value is number => Number.isInteger(value)
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value)
const oneOf =
  (...allowed: unknown[]): Check =>
  (value) =>
    allowed.includes(value)
const arrayOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check)
const shape =
  (fields: Record<string, Check>): Check =>
  (value) =>
    isObject(value) && Object.entries(fields).every(([key, check]) => check(value[key]))

/** Far past any real field: typed text over this is refused whole. */
const INLINE_TEXT_MAX = 100_000

const isDataPath = (value: unknown): boolean =>
  isString(value) && /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(value)
const isText =
  (max: number): Check =>
  (value) =>
    isString(value) && value.length <= max

const isRowId = (value: unknown): boolean => isString(value) && value !== '' && value.length <= 200

const regionRef = shape({ path: isString, regionId: isString, scope: isString })
const rect = shape({ height: isNumber, left: isNumber, top: isNumber, width: isNumber })

const region = shape({
  auto: optional(oneOf(true, false)),
  blockType: optional(isString),
  kind: oneOf('container', 'field', 'row'),
  path: isString,
  regionId: isString,
  rowId: optional(isString),
  scope: isString,
})

const sectionOps = shape({
  add: oneOf(true, false),
  duplicate: oneOf(true, false),
  edit: oneOf(true, false),
  move: oneOf(true, false),
  remove: oneOf(true, false),
  reveal: oneOf(true, false),
})

const outlineSection = shape({
  blockType: optional(isString),
  ops: sectionOps,
  path: isString,
  rect,
  regionId: isString,
  rowId: optional(isString),
})

const rowAnchor = shape({ rowId: isString, side: oneOf('after', 'before') })

const outlineField = shape({
  path: isString,
  rect,
  regionId: isString,
  state: oneOf('editing', 'hover'),
})

const INBOUND: Record<string, Check> = {
  clipboard: (value) =>
    shape({ action: oneOf('copy', 'paste'), path: isDataPath, rowId: isRowId })(value) ||
    shape({ action: oneOf('paste'), path: oneOf(undefined), rowId: oneOf(undefined) })(value),
  deselect: () => true,
  'doc-switch-request': shape({ path: optional(isString), scope: isString }),
  'hello-ack': shape({ draft: optional(oneOf(true, false)), sdkVersion: isString }),
  history: shape({ action: oneOf('undo', 'redo') }),
  hover: (value) => value === null || regionRef(value),
  'inline-end': shape({
    after: isText(INLINE_TEXT_MAX),
    before: isText(INLINE_TEXT_MAX),
    path: isDataPath,
  }),
  'inline-input': shape({ path: isDataPath, value: isText(INLINE_TEXT_MAX) }),
  'inline-start': shape({ path: isDataPath }),
  op: shape({
    anchor: optional(rowAnchor),
    blockType: optional(isString),
    containerPath: isString,
    moveFromIndex: optional(isInteger),
    moveToIndex: optional(isInteger),
    op: oneOf('add', 'duplicate', 'move', 'remove'),
    opId: isString,
    rowId: optional(isString),
    rowIndex: optional(isInteger),
    scope: isString,
    step: optional(oneOf(-1, 1)),
    visibleRowIds: optional(arrayOf(isString)),
  }),
  outline: shape({
    drop: optional((value) => value === null || shape({ anchor: rowAnchor, rowId: isString })(value)),
    field: (value) => value === null || outlineField(value),
    gap: optional((value) => value === null || isString(value)),
    sections: arrayOf(outlineSection),
    selected: (value) => value === null || isString(value),
    viewport: shape({ height: isNumber, width: isNumber }),
  }),
  ready: () => true,
  regions: shape({ regions: arrayOf(region), scopes: optional(arrayOf(isString)) }),
  reveal: regionRef,
  select: (value) =>
    regionRef(value) &&
    optional(oneOf(true))((value as Record<string, unknown>).keyboard) &&
    optional(shape({ x: isNumber, y: isNumber }))((value as Record<string, unknown>).point) &&
    optional(shape({ height: isNumber, width: isNumber, x: isNumber, y: isNumber }))(
      (value as Record<string, unknown>).rect,
    ),
}

// --- Automatic markup: what the page takes from the admin ---

/** Far past any real page: a payload over these is refused whole rather than read in part. */
const AUTO_LIMITS = { images: 2000, rows: 1000, text: 100_000, texts: 5000, urls: 64 }

const atMost =
  (max: number, check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.length <= max && value.every(check)

const autoValues = shape({
  images: atMost(
    AUTO_LIMITS.images,
    shape({ path: isDataPath, urls: atMost(AUTO_LIMITS.urls, isString) }),
  ),
  rows: atMost(
    AUTO_LIMITS.rows,
    shape({ blockType: optional(isString), id: (v) => isString(v) && v !== '', path: isDataPath }),
  ),
  // A document: `collection:<slug>;id:<id>`, as edit.scope writes it
  scope: (value) => isString(value) && /^collection:[^;]+;id:.+$/.test(value),
  texts: atMost(
    AUTO_LIMITS.texts,
    shape({
      kind: oneOf('line', 'lines', 'link', 'rich'),
      path: isDataPath,
      text: (v) => isString(v) && v.length <= AUTO_LIMITS.text,
    }),
  ),
})

/** Whether an `auto-values` payload from the admin has the shape automatic markup reads. */
export const isValidAutoValues = (payload: unknown): boolean => autoValues(payload)

/** Whether a payload from the preview frame has the shape the admin reads for its type. */
export const isValidInboundPayload = (type: string, payload: unknown): boolean => {
  const check = Object.prototype.hasOwnProperty.call(INBOUND, type) ? INBOUND[type] : undefined
  return check ? check(payload) : false
}

// --- Typing on the page: what the page takes from the admin ---

const inlineField = shape({
  label: isText(1000),
  max: optional((value) => isInteger(value) && (value as number) > 0),
  multiline: oneOf(true, false),
  path: isDataPath,
  required: oneOf(true, false),
  value: isText(INLINE_TEXT_MAX),
})
const inlineRefusal = shape({ path: isDataPath, refused: oneOf(true) })

/** Whether an `inline-field` answer from the admin has a shape the page reads. */
export const isValidInlineField = (payload: unknown): boolean =>
  inlineField(payload) || inlineRefusal(payload)

const inlineError = shape({
  message: (value) => value === null || isText(10_000)(value),
  path: isDataPath,
})

/** Whether an `inline-error` from the admin has a shape the page reads. */
export const isValidInlineError = (payload: unknown): boolean => inlineError(payload)

// --- Copy and paste: what the page takes from the admin ---

const clipboardState = shape({
  blockType: (value) => isString(value) && value !== '' && value.length <= 1000,
  label: isText(1000),
})

/** Whether a `clipboard-state` from the admin has a shape the page reads. */
export const isValidClipboardState = (payload: unknown): boolean =>
  payload === null || clipboardState(payload)
