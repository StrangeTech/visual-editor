/**
 * A section copied on one page and pasted into the draft of the same page or another.
 *
 * Kept in localStorage rather than the system clipboard, under a key of its own and per user, as
 * Payload keeps its row clipboard (`@payloadcms/ui` `elements/ClipboardAction`, Payload issue
 * #11513 for why not the Clipboard API). The serialisable form state, the nested id regeneration and
 * the schema comparison are adapted from that code:
 *
 * Copyright (c) 2018-2025 Payload CMS, Inc. <info@payloadcms.com>, MIT License.
 */

import type { FormState } from 'payload'

import type { BlockSchemaLike, BlocksMapLike, FieldSchemaLike } from './fieldPaths'

import { blocksOf } from './fieldPaths'

/** How long a copy can be pasted. */
export const CLIPBOARD_TTL_MS = 24 * 60 * 60 * 1000

const FORMAT_VERSION = 1

/** One key per signed-in user, so another user on the same browser never sees the copy. */
export const clipboardKey = (userId: number | string): string =>
  `strangetech-ve-clipboard:v${FORMAT_VERSION}:${userId}`

export type ClipboardStorage = Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>

export type SectionCopy = {
  blockType: string
  /** Epoch milliseconds. */
  copiedAt: number
  /** The block's fields when it was copied (`blockFingerprint`): paste refuses a changed block. */
  fingerprint: string
  /** The document it came from: its scope (`collection:pages;id:1`) and title. */
  from: { scope: string; title: string }
  /** The block's name, for the paste entries: "Paste Testimonials". */
  label: string
  /** The row's form state relative to the row, without components or validators. */
  state: FormState
  userId: string
  v: typeof FORMAT_VERSION
}

export type SectionCopyRead = { copy: SectionCopy } | { reason: 'expired' | 'malformed' | 'none' }

/** False when the storage is full or blocked. */
export const writeSectionCopy = (storage: ClipboardStorage, copy: SectionCopy): boolean => {
  try {
    storage.setItem(clipboardKey(copy.userId), JSON.stringify(copy))
    return true
  } catch {
    return false
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A field's state as plain JSON, without rendered components, validators, or the path each was last
 * rendered at (which would stop the server rendering them again at the paste's path). Null when it
 * isn't a field state: a list's `rows` must be rows with ids.
 */
const plainFieldState = (field: unknown): FormState[string] | null => {
  if (!isObject(field)) {
    return null
  }
  const { customComponents: _, lastRenderedPath: __, validate: ___, ...rest } = field
  if (rest.rows !== undefined) {
    if (!Array.isArray(rest.rows) || !rest.rows.every((row) => isObject(row) && typeof row.id === 'string')) {
      return null
    }
    rest.rows = rest.rows.map(({ customComponents: _c, lastRenderedPath: _l, ...plain }) => plain)
  }
  return JSON.parse(JSON.stringify(rest)) as FormState[string]
}

/** Every field state made plain, or null when one isn't a field state. */
const plainState = (state: Record<string, unknown>): FormState | null => {
  const plain: FormState = {}
  for (const [key, field] of Object.entries(state)) {
    const clean = plainFieldState(field)
    if (!clean) {
      return null
    }
    plain[key] = clean
  }
  return plain
}

const isSectionCopy = (value: unknown, userId: string): value is SectionCopy =>
  isObject(value) &&
  value.v === FORMAT_VERSION &&
  value.userId === userId &&
  typeof value.blockType === 'string' &&
  value.blockType !== '' &&
  typeof value.copiedAt === 'number' &&
  Number.isFinite(value.copiedAt) &&
  typeof value.fingerprint === 'string' &&
  typeof value.label === 'string' &&
  isObject(value.from) &&
  typeof value.from.scope === 'string' &&
  typeof value.from.title === 'string' &&
  isObject(value.state)

/**
 * The user's copy, unless there is none, it is over 24 hours old (and is removed), or malformed: a
 * copy dated after `now` would never expire. Its state is cleaned again, as anything on the admin's
 * origin can write it.
 */
export const readSectionCopy = (
  storage: ClipboardStorage,
  userId: string,
  now: number,
): SectionCopyRead => {
  const key = clipboardKey(userId)
  let raw: null | string
  try {
    raw = storage.getItem(key)
  } catch {
    return { reason: 'none' }
  }
  if (raw === null) {
    return { reason: 'none' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { reason: 'malformed' }
  }
  const state = isSectionCopy(parsed, userId) ? plainState(parsed.state) : null
  if (!isSectionCopy(parsed, userId) || !state || parsed.copiedAt > now) {
    return { reason: 'malformed' }
  }
  if (now - parsed.copiedAt >= CLIPBOARD_TTL_MS) {
    try {
      storage.removeItem(key)
    } catch {
      // A blocked storage keeps it; it is still refused
    }
    return { reason: 'expired' }
  }
  return { copy: { ...parsed, state } }
}

/** A row's form state relative to the row, as plain JSON: the shape `addFieldRow` takes as its `subFieldState`. */
export const copyRowState = (
  fields: FormState,
  containerPath: string,
  rowIndex: number,
): null | { blockType?: string; state: FormState } => {
  const row = fields[containerPath]?.rows?.[rowIndex]
  if (!row) {
    return null
  }
  const prefix = `${containerPath}.${rowIndex}.`
  const state = plainState(
    Object.fromEntries(
      Object.entries(fields)
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, field]) => [key.slice(prefix.length), field]),
    ),
  )
  return state ? { blockType: row.blockType, state } : null
}

/** A new row id in the 24 hex digits of Payload's own (ObjectId: seconds, then random). */
export const objectId = (): string => {
  const seconds = Math.floor(Date.now() / 1000)
    .toString(16)
    .padStart(8, '0')
    .slice(-8)
  const random = new Uint8Array(8)
  crypto.getRandomValues(random)
  return seconds + Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * The copy's state with a new id for the row and every row nested in it, in both places Payload
 * keeps one: the row's `id` field and its list's `rows`. Pasting the same copy twice, or on the page
 * it came from, would otherwise save two rows with one id. The copy itself is left as it was.
 */
export const regenerateRowIds = (state: FormState, newId: () => string = objectId): FormState => {
  const next: FormState = structuredClone(state)
  for (const key of Object.keys(next)) {
    const segments = key.split('.')
    const isRowId =
      key === 'id' || (segments.at(-1) === 'id' && /^\d+$/.test(segments.at(-2) ?? ''))
    if (!isRowId || typeof next[key]!.value !== 'string') {
      continue
    }
    const id = newId()
    next[key] = { ...next[key], initialValue: id, value: id }
    if (key === 'id') {
      continue
    }
    const list = next[segments.slice(0, -2).join('.')]
    const row = list?.rows?.[Number(segments.at(-2))]
    if (row) {
      row.id = id
    }
  }
  return next
}

const blockRefs = (field: FieldSchemaLike): (BlockSchemaLike | string)[] | undefined =>
  field.blockReferences ?? field.blocks

/** Each field's type and name, nested fields and tabs in order, and the blocks a list may hold. */
const shapeOf = (fields: FieldSchemaLike[]): string =>
  fields
    .map((field) => {
      const nested = field.fields ? `(${shapeOf(field.fields)})` : ''
      const tabs = field.tabs
        ? `{${field.tabs.map((tab) => `${tab.name ?? ''}(${shapeOf(tab.fields)})`).join(',')}}`
        : ''
      const refs = blockRefs(field)
      const blocks = refs
        ? `[${refs
            .map((ref) => (typeof ref === 'string' ? ref : ref.slug))
            .sort()
            .join('|')}]`
        : ''
      return `${field.type}:${field.name ?? ''}${nested}${tabs}${blocks}`
    })
    .join(',')

/**
 * A short hash of a block's fields (FNV-1a over `shapeOf`). Equal fingerprints mean a pasted state
 * fits the block as it is now, the check Payload's `isClipboardDataValid` makes against the schema.
 */
export const blockFingerprint = (block: BlockSchemaLike): string => {
  const text = `${block.slug}:${shapeOf(block.fields)}`
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** The block a list allows by this slug, inline or by reference; undefined when it allows none. */
export const allowedBlock = (
  container: FieldSchemaLike,
  blocksMap: BlocksMapLike,
  slug: string,
): BlockSchemaLike | undefined => blocksOf(container, blocksMap).find((block) => block.slug === slug)

export type PasteRefusal =
  'add-disabled' | 'changed' | 'full' | 'no-access' | 'not-allowed-here' | 'read-only'

/** The first reason the copy can't be pasted into `container`, or null when it can. */
export const pasteRefusal = ({
  addEnabled,
  blocksMap,
  canEdit,
  canUpdate,
  container,
  copy,
  rowCount,
}: {
  addEnabled: boolean
  blocksMap: BlocksMapLike
  /** The form can be saved: not read-only, not locked by another editor. */
  canEdit: boolean
  /** The user may update the sections field. */
  canUpdate: boolean
  container: FieldSchemaLike & { maxRows?: number }
  copy: SectionCopy
  rowCount: number
}): null | PasteRefusal => {
  if (!canEdit) {
    return 'read-only'
  }
  if (!canUpdate) {
    return 'no-access'
  }
  if (!addEnabled) {
    return 'add-disabled'
  }
  const block = allowedBlock(container, blocksMap, copy.blockType)
  if (!block) {
    return 'not-allowed-here'
  }
  if (blockFingerprint(block) !== copy.fingerprint) {
    return 'changed'
  }
  if (typeof container.maxRows === 'number' && rowCount >= container.maxRows) {
    return 'full'
  }
  return null
}

/**
 * `name`, or `name-2`, `name-3`… the first one no section in `taken` uses. A number on the end is
 * counted on from only when the name without it is taken too: `services-2` goes to `services-3`,
 * but `top-10` to `top-10-2`.
 */
export const uniqueJumpLink = (name: string, taken: string[]): string => {
  const used = new Set(taken)
  if (!used.has(name)) {
    return name
  }
  const numbered = /^(.+)-\d+$/.exec(name)
  const base = numbered && used.has(numbered[1]!) ? numbered[1]! : name
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`
    if (!used.has(candidate)) {
      return candidate
    }
  }
}

/** The jump link names the sections in `containerPath` use, at the site's row-relative field. */
export const jumpLinksOf = (
  fields: FormState,
  containerPath: string,
  jumpLinkField: string,
): string[] =>
  (fields[containerPath]?.rows ?? []).flatMap((_, index) => {
    const value = fields[`${containerPath}.${index}.${jumpLinkField}`]?.value
    return typeof value === 'string' && value ? [value] : []
  })

/** `name` on the page `containerPath` holds: unchanged, or numbered when another section uses it. */
export const freeJumpLink = (
  fields: FormState,
  containerPath: string,
  jumpLinkField: string,
  name: string,
): string => uniqueJumpLink(name, jumpLinksOf(fields, containerPath, jumpLinkField))
