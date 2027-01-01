/*
 * Automatic markup: what a document holds that its page may show, and the keys the page's
 * DOM is compared with (normalised text, URL paths). No DOM globals, so the admin, `check` and the
 * page all use it.
 *
 * The text and URL helpers are ported from payload-canvas
 * (packages/payload-canvas/src/react/canvas/inline/candidates.ts at 9e48fc7), MIT,
 * Copyright (c) 2026 Eugene Lominos; see LICENSE. The walk over Payload fields is ours.
 */
import type { PveAutoRow, PveAutoText } from '../protocol'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Runs of whitespace (non-breaking spaces and line breaks too) become one space; the ends are trimmed. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The text with no whitespace at all. Rich text is compared this way: paragraphs have no separator in the DOM. */
export function compactText(text: string): string {
  return text.replace(/\s+/g, '')
}

/**
 * Whether `words` are part of one of `richTexts` (each Lexical flattened to plain text), on word
 * boundaries. Such words may be the rich text's own, shown inside it, even when the rich text as a
 * whole doesn't match the page (it draws blocks its plain text leaves out).
 */
export function partOfRichText(words: string, richTexts: string[]): boolean {
  const needle = ` ${normalizeText(words)} `
  return (
    needle.trim() !== '' && richTexts.some((rich) => ` ${normalizeText(rich)} `.includes(needle))
  )
}

/**
 * The plain text of Lexical JSON (Payload's rich text), or null when it is not Lexical JSON.
 * Paragraphs, list items and line breaks become line breaks.
 */
export function lexicalText(value: unknown): null | string {
  const root = isObject(value) && isObject(value.root) ? value.root : null
  if (!root || !Array.isArray(root.children)) return null
  const walk = (node: unknown): string => {
    if (!isObject(node)) return ''
    if (typeof node.text === 'string') return node.text
    if (node.type === 'linebreak') return '\n'
    if (node.type === 'tab') return '\t'
    if (!Array.isArray(node.children)) return ''
    return node.children.map(walk).join(node.type === 'root' || node.type === 'list' ? '\n' : '')
  }
  return walk(root)
}

/** Lexical nodes with neither text nor children that draw no words. */
const WORDLESS_NODES = new Set(['horizontalrule', 'linebreak', 'tab'])

/**
 * The words of Lexical JSON that holds something drawing words of its own (a block, an inline block,
 * an upload's caption), which `lexicalText` leaves out: for each paragraph, heading or list with
 * words, its text without whitespace, cut where such a node stands in it. Null when it holds none.
 */
export function lexicalParts(value: unknown): null | string[][] {
  const root = isObject(value) && isObject(value.root) ? value.root : null
  if (!root || !Array.isArray(root.children)) return null
  let holds = false
  const parts = root.children.map((child: unknown) => {
    const cuts = ['']
    const walk = (node: unknown): void => {
      if (!isObject(node)) return
      if (typeof node.text === 'string') cuts[cuts.length - 1] += compactText(node.text)
      else if (Array.isArray(node.children)) node.children.forEach(walk)
      else if (!WORDLESS_NODES.has(String(node.type))) {
        holds = true
        cuts.push('')
      }
    }
    walk(child)
    return cuts
  })
  return holds ? parts.filter((cuts) => cuts.some(Boolean)) : null
}

/**
 * The key of an image URL: its decoded path. `next/image` URLs (`/_next/image?url=…`) give the
 * path of the image they wrap. The host is left out, so absolute and relative URLs of one file match.
 */
export function urlKey(raw: string, base: string): null | string {
  const value = raw.trim()
  if (!value || value.startsWith('data:') || value.startsWith('blob:')) return null
  try {
    let url = new URL(value, base)
    if (url.pathname.endsWith('/_next/image')) {
      const inner = url.searchParams.get('url')
      if (!inner) return null
      url = new URL(inner, base)
    }
    return decodeURIComponent(url.pathname)
  } catch {
    return null
  }
}

/** URLs in a `srcset` value ("a.jpg 480w, b.jpg 2x"). */
export function srcsetUrls(srcset: string): string[] {
  return srcset
    .split(/,\s+/)
    .map((part) => part.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean)
}

/** Every URL of a loaded media document: the file, the thumbnail and each image size. */
export function mediaUrls(doc: unknown): string[] {
  if (!isObject(doc)) return []
  const urls: string[] = []
  const add = (value: unknown) => {
    if (typeof value === 'string' && value) urls.push(value)
  }
  add(doc.url)
  add(doc.thumbnailURL)
  if (isObject(doc.sizes))
    for (const size of Object.values(doc.sizes)) if (isObject(size)) add(size.url)
  return urls
}

/**
 * An upload value's media document when it is loaded, else the id to read it by. A polymorphic
 * upload (`relationTo` a list) holds `{ relationTo, value }`, the value an id or a document. The
 * admin's resolver and `check` both read uploads through this.
 */
export function uploadRef(
  value: unknown,
): { doc: Record<string, unknown> } | { id: number | string } | null {
  if (typeof value === 'number' || (typeof value === 'string' && value)) return { id: value }
  if (!isObject(value)) return null
  if (typeof value.url === 'string') return { doc: value }
  return 'value' in value ? uploadRef(value.value) : null
}

/** The file URLs of an upload whose media document is loaded; none for an id alone. */
export function uploadUrls(value: unknown): string[] {
  const ref = uploadRef(value)
  return ref && 'doc' in ref ? mediaUrls(ref.doc) : []
}

// --- The walk over a document's fields (ours) ---

/** The parts of a Payload field config the walk reads; server and client configs both fit. */
export type AutoFieldLike = {
  admin?: { condition?: unknown; disabled?: boolean; hidden?: boolean }
  blockReferences?: (AutoBlockLike | string)[]
  blocks?: AutoBlockLike[]
  fields?: AutoFieldLike[]
  hasMany?: boolean
  hidden?: boolean
  name?: string
  relationTo?: string | string[]
  tabs?: { fields: AutoFieldLike[]; name?: string }[]
  type: string
}

export type AutoBlockLike = { fields: AutoFieldLike[]; slug: string }

/** An upload as the document holds it: an id, `{ relationTo, value }`, or the loaded media document. */
export type AutoUpload = { path: string; relationTo: string; value: unknown }

/** A document's values for automatic markup, before uploads are read for their URLs. */
export type AutoDocValues = { rows: PveAutoRow[]; texts: PveAutoText[]; uploads: AutoUpload[] }

const named = (fields: AutoFieldLike[]): AutoFieldLike[] =>
  fields.flatMap((field) =>
    field.name ? [field] : field.type !== 'tabs' && field.fields ? named(field.fields) : [],
  )

/**
 * The link field of Payload's website template and of sites built like it: a group holding `type`,
 * `reference` and `url` (as `isLinkShaped` reads it). Its label stands for the whole link.
 */
export const isLinkGroup = (field: AutoFieldLike): boolean => {
  if (field.type !== 'group' || !field.fields) return false
  const names = new Set(named(field.fields).map((f) => f.name))
  return names.has('type') && names.has('reference') && names.has('url')
}

const hiddenField = (field: AutoFieldLike): boolean =>
  field.hidden === true || field.admin?.hidden === true || field.admin?.disabled === true

/**
 * Whether a field's `admin.condition` lets the admin show it, given the document, the field's
 * sibling data and, inside a block, the block's data. Client configs carry no condition, so there
 * it is always true. A condition that throws fails the caller, as it does in `markupContract`.
 */
export const passesCondition = (
  field: { admin?: { condition?: unknown } },
  data: unknown,
  siblingData: unknown,
  blockData: unknown,
): boolean => {
  const condition = field.admin?.condition
  return typeof condition === 'function'
    ? Boolean(condition(data, siblingData, { blockData, path: [], user: null }))
    : true
}

const blocksOf = (
  field: AutoFieldLike,
  blocksMap: Record<string, AutoBlockLike | undefined> | undefined,
): AutoBlockLike[] =>
  [...(field.blockReferences ?? []), ...(field.blocks ?? [])].flatMap((ref) => {
    const block = typeof ref === 'string' ? blocksMap?.[ref] : ref
    return block ? [block] : []
  })

/**
 * What a document holds that its page may show: text, textarea and rich text values (rich text
 * as plain text), each link's label for its link group, each upload, and each top-level blocks
 * field's rows. Hidden and disabled fields are left out, and so are blocks inside blocks
 * (out of scope for automatic markup). So is a field whose `admin.condition` is false: the admin doesn't show it, so the page
 * showing its value is a coincidence. `data` is the document as Payload stores it, or as the
 * admin's form holds it.
 */
export function autoValuesFromData({
  blocksMap,
  data,
  fields,
}: {
  blocksMap?: Record<string, AutoBlockLike | undefined>
  data: unknown
  fields: AutoFieldLike[]
}): AutoDocValues {
  const out: AutoDocValues = { rows: [], texts: [], uploads: [] }
  const addText = (path: string, kind: PveAutoText['kind'], value: unknown): void => {
    const text = kind === 'rich' ? lexicalText(value) : typeof value === 'string' ? value : null
    if (text !== null && text.trim()) out.texts.push({ kind, path, text })
  }
  const addUpload = (path: string, field: AutoFieldLike, value: unknown): void => {
    if (value === null || value === undefined || value === '') return
    const relationTo =
      typeof field.relationTo === 'string'
        ? field.relationTo
        : isObject(value) && typeof value.relationTo === 'string'
          ? value.relationTo
          : null
    if (relationTo) out.uploads.push({ path, relationTo, value })
  }

  const root = isObject(data) ? data : {}
  const walk = (
    fields: AutoFieldLike[],
    sibling: Record<string, unknown>,
    prefix: string,
    blockData: Record<string, unknown> | undefined,
  ): void => {
    const inBlock = blockData !== undefined
    for (const field of fields) {
      if (hiddenField(field) || !passesCondition(field, root, sibling, blockData)) continue
      if (!field.name) {
        if (field.type === 'tabs') {
          for (const tab of field.tabs ?? []) {
            if (tab.name) {
              const value = sibling[tab.name]
              if (isObject(value)) walk(tab.fields, value, join(prefix, tab.name), blockData)
            } else {
              walk(tab.fields, sibling, prefix, blockData)
            }
          }
        } else if (field.fields) {
          walk(field.fields, sibling, prefix, blockData)
        }
        continue
      }
      const path = join(prefix, field.name)
      const value = sibling[field.name]
      switch (field.type) {
        case 'text':
        case 'textarea': {
          const kind = field.type === 'text' ? 'line' : 'lines'
          if (field.hasMany) {
            if (Array.isArray(value))
              value.forEach((item, i) => addText(`${path}.${i}`, kind, item))
          } else addText(path, kind, value)
          break
        }
        case 'richText':
          addText(path, 'rich', value)
          break
        case 'upload':
          if (field.hasMany) {
            if (Array.isArray(value))
              value.forEach((item, i) => addUpload(`${path}.${i}`, field, item))
          } else addUpload(path, field, value)
          break
        case 'group':
          if (!isObject(value)) break
          if (isLinkGroup(field)) addText(path, 'link', value.label)
          else walk(field.fields ?? [], value, path, blockData)
          break
        case 'array':
          if (Array.isArray(value)) {
            value.forEach((row, i) => {
              if (isObject(row)) walk(field.fields ?? [], row, `${path}.${i}`, blockData)
            })
          }
          break
        case 'blocks': {
          // Blocks inside blocks are out of automatic markup's scope
          if (inBlock || !Array.isArray(value)) break
          const blocks = blocksOf(field, blocksMap)
          value.forEach((row, i) => {
            if (!isObject(row) || typeof row.id !== 'string' || !row.id) return
            const blockType = typeof row.blockType === 'string' ? row.blockType : undefined
            out.rows.push({ ...(blockType ? { blockType } : {}), id: row.id, path: `${path}.${i}` })
            const block = blocks.find((b) => b.slug === blockType)
            if (block) walk(block.fields, row, `${path}.${i}`, row)
          })
          break
        }
      }
    }
  }
  walk(fields, root, '', undefined)
  return out
}

const join = (base: string, name: string): string => (base ? `${base}.${name}` : name)
