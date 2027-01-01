/**
 * The markup contract: which fields of a document an editor can see on its page, so
 * each must be clickable, and whether a marked element shows its field's value. A site's own
 * tests can check its blocks with it, and `visual-editor check` checks a site's pages.
 */
import type { Block, Field } from 'payload'

import type { PveAutoImage, PveAutoValues } from '../core/protocol'

import { PVE_ATTR } from '../core/attrs'
import { AUTO_ATTR } from '../core/auto/attrs'
import type { AutoBlockLike, AutoFieldLike } from '../core/auto/candidates'
import {
  autoValuesFromData,
  compactText,
  isLinkGroup,
  lexicalParts,
  lexicalText,
  normalizeText,
  partOfRichText,
  passesCondition,
  uploadUrls,
  urlKey,
} from '../core/auto/candidates'
import { autoRoots, mapAutoMarks } from '../core/auto/mapper'

export type MarkupContract = {
  /** Arrays the data leaves empty, so the walk saw none of their rows' fields. */
  emptyArrays: string[]
  /** Form paths that must each be marked with `data-pve-field`: what an editor sees. */
  fields: string[]
  /** Blocks fields inside a block, which the contract doesn't cover. */
  nested: string[]
  /** Array and blocks rows: each must be marked as a row with its id. */
  rows: { id: string; path: string }[]
  /** Exclusion keys that matched a field, to catch a stale list. */
  usedExclusions: Set<string>
}

export type ContractOptions = {
  /** A top-level blocks field's blocks. Default: its own `blocks`. */
  blocksOf?: (field: Field) => Block[]
  /**
   * A field that never draws as page content: returns the key that excluded it, else undefined.
   * `pathNoRows` is its path without row numbers.
   */
  exclude?: (pathNoRows: string, name: string) => string | undefined
  /**
   * The walk starts inside a block, as a block's own markup test does: any blocks field there is
   * nested.
   */
  inBlock?: boolean
}

const fieldName = (field: Field): string =>
  'name' in field && typeof field.name === 'string' ? field.name : ''

const isHidden = (field: Field): boolean => {
  const admin = (field as { admin?: { disabled?: boolean; hidden?: boolean } }).admin
  return (
    (field as { hidden?: boolean }).hidden === true ||
    admin?.hidden === true ||
    admin?.disabled === true ||
    field.type === 'ui' ||
    field.type === 'join'
  )
}

/** The link field's shape: a group holding `type`, `reference` and `url`. Its marks go on the group. */
export const isLinkShaped = (field: Field): boolean =>
  isLinkGroup(field as unknown as AutoFieldLike)

/**
 * Walks fields against data: every visible field an editor sees on the page, links as their
 * group, array rows expanded. Hidden fields, fields whose condition is false and excluded fields
 * are left out. Outside a block, a blocks field's rows are walked as blocks; inside one, a blocks
 * field is listed in `nested` and not walked.
 */
export function markupContract(
  fields: Field[],
  data: Record<string, unknown>,
  options: ContractOptions = {},
): MarkupContract {
  const out: MarkupContract = {
    emptyArrays: [],
    fields: [],
    nested: [],
    rows: [],
    usedExclusions: new Set(),
  }
  const blocksOf =
    options.blocksOf ?? ((field: Field) => ('blocks' in field ? (field.blocks as Block[]) : []))

  const walk = (
    list: Field[],
    sibling: Record<string, unknown> | undefined,
    path: string,
    pathNoRows: string,
    blockData: Record<string, unknown> | undefined,
    inBlock: boolean,
  ): void => {
    for (const field of list) {
      const name = fieldName(field)
      if (!name) {
        // Rows, collapsibles and unnamed groups add no path segment
        if ('fields' in field && Array.isArray(field.fields)) {
          walk(field.fields, sibling, path, pathNoRows, blockData, inBlock)
        } else if (field.type === 'tabs') {
          for (const tab of field.tabs) {
            const tabName = 'name' in tab && typeof tab.name === 'string' ? tab.name : ''
            if (tabName) {
              const value = sibling?.[tabName] as Record<string, unknown> | undefined
              walk(
                tab.fields,
                value,
                join(path, tabName),
                join(pathNoRows, tabName),
                blockData,
                inBlock,
              )
            } else {
              walk(tab.fields, sibling, path, pathNoRows, blockData, inBlock)
            }
          }
        }
        continue
      }
      const here = join(path, name)
      const hereNoRows = join(pathNoRows, name)
      const excludedBy = options.exclude?.(hereNoRows, name)
      if (excludedBy) {
        out.usedExclusions.add(excludedBy)
        continue
      }
      if (isHidden(field) || !passesCondition(field, data, sibling, blockData)) continue
      const value = sibling?.[name]

      if (isLinkShaped(field)) {
        out.fields.push(here)
      } else if (field.type === 'group') {
        walk(
          field.fields,
          value as Record<string, unknown> | undefined,
          here,
          hereNoRows,
          blockData,
          inBlock,
        )
      } else if (field.type === 'array') {
        const rows = (value as Record<string, unknown>[] | undefined) ?? []
        if (rows.length === 0) out.emptyArrays.push(here)
        rows.forEach((row, i) => {
          out.rows.push({ id: String(row.id), path: `${here}.${i}` })
          walk(field.fields, row, `${here}.${i}`, hereNoRows, blockData, inBlock)
        })
      } else if (field.type === 'blocks') {
        if (inBlock) {
          out.nested.push(here)
          continue
        }
        const blocks = blocksOf(field)
        const rows = (value as Record<string, unknown>[] | undefined) ?? []
        rows.forEach((row, i) => {
          out.rows.push({ id: String(row.id), path: `${here}.${i}` })
          const block = blocks.find((b) => b.slug === row.blockType)
          if (block) walk(block.fields, row, `${here}.${i}`, hereNoRows, row, true)
        })
      } else {
        out.fields.push(here)
      }
    }
  }

  walk(fields, data, '', '', options.inBlock ? data : undefined, Boolean(options.inBlock))
  return out
}

const join = (base: string, name: string): string => (base ? `${base}.${name}` : name)

/** The value at a dotted data path. */
export const valueAt = (data: unknown, fieldPath: string): unknown =>
  fieldPath
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
      data,
    )

const squash = (text: null | string | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim()

type MediaLike = { alt?: string; filename?: string; mimeType?: string; url?: string }

const isMedia = (value: unknown): value is MediaLike =>
  typeof value === 'object' && value !== null && 'filename' in value && 'mimeType' in value

const isLinkValue = (value: unknown): value is { label?: string; url: string } =>
  typeof value === 'object' && value !== null && 'url' in value && 'type' in value

/**
 * Why a marked element doesn't show its field's value, or null when it does: text shows its
 * words, an image its file and alt text, a link its address and label. A mark on the wrong
 * element, or on the right element with the wrong index, fails here.
 */
export function mismatch(el: Element, value: unknown): null | string {
  if (isMedia(value)) {
    const img = el.matches('img') ? el : el.querySelector('img')
    const sources = `${img?.getAttribute('src') ?? ''} ${img?.getAttribute('srcset') ?? ''}`
    const stem = value.filename!.replace(/\.[a-z]+$/, '')
    if (!img) return 'no <img> at or inside the marked element'
    if (!sources.includes(stem)) return `img src "${sources.trim()}" is not ${value.filename}`
    if (img.getAttribute('alt') !== value.alt)
      return `img alt "${img.getAttribute('alt')}" is not "${value.alt}"`
    return null
  }
  if (isLinkValue(value)) {
    const a = el.matches('a') ? el : el.querySelector('a')
    if (!a) return 'no <a> at or inside the marked element'
    if (a.getAttribute('href') !== value.url)
      return `href "${a.getAttribute('href')}" is not "${value.url}"`
    if (value.label && !squash(a.textContent).includes(value.label)) {
      return `link text "${squash(a.textContent)}" lacks "${value.label}"`
    }
    return null
  }
  if (typeof value === 'string') {
    const text = squash(el.textContent)
    const missing = value
      .split(/\n+/)
      .map(squash)
      .filter((chunk) => chunk && !text.includes(chunk))
    return missing.length ? `text "${text}" lacks "${missing.join('", "')}"` : null
  }
  return `no check for a ${typeof value} value`
}

// --- `visual-editor check`: each field's status on a document's page ---

/** Whether `text` is a paragraph's words, with anything at all where a block stands in it. */
const showsPart = (text: string, cuts: string[]): boolean => {
  const first = cuts[0]!
  const last = cuts[cuts.length - 1]!
  if (cuts.length === 1) return text === first
  // With a block at both ends, any longer sentence could hold the words between them
  if (!first && !last) return false
  if (!text.startsWith(first) || !text.endsWith(last)) return false
  let at = first.length
  for (const cut of cuts.slice(1, -1)) {
    const found = text.indexOf(cut, at)
    if (found === -1) return false
    at = found + cut.length
  }
  return at + last.length <= text.length
}

/**
 * Where a rich text that holds blocks shows, or nothing. The words its blocks draw aren't in its own
 * text, so no element equals the whole: it shows where every one of its own paragraphs has an
 * element, in order. Of several such places, the ones closest together.
 */
const placesOfParts = (parts: string[][], elements: Element[]): Element[] => {
  const words = new Map(elements.map((el) => [el, compactText(el.textContent ?? '')]))
  const shownBy = parts.map((cuts) => {
    const all = elements.filter((el) => showsPart(words.get(el)!, cuts))
    return all.filter((el) => !all.some((other) => other !== el && el.contains(other)))
  })
  const isAfter = (el: Element, other: Element): boolean =>
    Boolean(other.compareDocumentPosition(el) & 4) && !other.contains(el)
  const places = (shownBy[0] ?? []).flatMap((first) => {
    const place = [first]
    for (const candidates of shownBy.slice(1)) {
      const next = candidates.find((el) => isAfter(el, place[place.length - 1]!))
      if (!next) return []
      place.push(next)
    }
    let around: Element | null = first
    while (around && !place.every((el) => around!.contains(el))) around = around.parentElement
    return [{ around, place }]
  })
  return places
    .filter(
      ({ around }) =>
        !places.some((other) => other.around !== around && around?.contains(other.around)),
    )
    .flatMap(({ place }) => place)
}

export type FieldStatus = 'marked automatically' | 'marked by hand' | 'not marked' | 'not shown'

export type PageCheck = {
  fields: { path: string; status: FieldStatus }[]
  /** The document's sections: each row of a top-level blocks field. */
  rows: { path: string; status: Exclude<FieldStatus, 'not shown'> }[]
}

/**
 * Checks one document's page, parsed with no layout (`check` uses jsdom): runs automatic markup
 * over it as the page script would (when `auto`), then gives each field of the contract its
 * status. A field is "not marked" when an element on the page shows exactly its text, rich text,
 * link label or image but nothing marks it: an editor sees it and can't click it. So is a rich text
 * that holds blocks, when its own paragraphs are on the page.
 */
export function checkPage({
  auto,
  blocksMap,
  data,
  doc,
  fields,
  isVisible,
  scope,
}: {
  auto: boolean
  blocksMap?: Record<string, AutoBlockLike | undefined>
  data: Record<string, unknown>
  doc: Document
  fields: Field[]
  isVisible: (element: Element) => boolean
  scope: string
}): PageCheck {
  const found = autoValuesFromData({
    blocksMap,
    data,
    fields: fields as unknown as AutoFieldLike[],
  })
  const images: PveAutoImage[] = found.uploads
    .map(({ path, value }) => ({ path, urls: uploadUrls(value) }))
    .filter((image) => image.urls.length > 0)
  const values: PveAutoValues = { images, rows: found.rows, scope, texts: found.texts }
  if (auto) mapAutoMarks(doc, values, { isVisible })

  const blocksOf = (field: Field): Block[] =>
    'blockReferences' in field && field.blockReferences
      ? [
          ...(field.blocks ?? []),
          ...field.blockReferences.flatMap((ref) =>
            typeof ref === 'string'
              ? blocksMap?.[ref]
                ? [blocksMap[ref] as unknown as Block]
                : []
              : [ref],
          ),
        ]
      : 'blocks' in field
        ? (field.blocks as Block[])
        : []
  const contract = markupContract(fields, data, { blocksOf })

  const ownScope = (el: Element): boolean =>
    el.closest(`[${PVE_ATTR.scope}]`)?.getAttribute(PVE_ATTR.scope) === scope
  const marked = (selector: string): 'marked automatically' | 'marked by hand' | null => {
    const els = [...doc.querySelectorAll(selector)].filter(ownScope)
    if (els.some((el) => !el.hasAttribute(AUTO_ATTR))) return 'marked by hand'
    return els.length > 0 ? 'marked automatically' : null
  }

  const roots = autoRoots(doc, scope)
  const drawn = roots.flatMap((root) => [root, ...root.querySelectorAll('*')]).filter(isVisible)
  // Another field's own element, or one around it, shows that field: the hero heading inside the
  // hero's rich text is the rich text, even when the SEO title has the same words
  const fieldMarks = drawn.filter(
    (el) => el.hasAttribute(PVE_ATTR.field) && !el.hasAttribute(PVE_ATTR.row),
  )
  const showsOnly =
    (path: string) =>
    (el: Element): boolean =>
      !fieldMarks.some(
        (mark) =>
          mark.getAttribute(PVE_ATTR.field) !== path && (mark.contains(el) || el.contains(mark)),
      )
  // Words that are part of a rich text may be that rich text's own, decided per element.
  // Where the rich text shows on the page (marked, or an element with exactly its text), only
  // elements inside it are its own. Where it can't be found, the words in its section can't be told
  // from it, as automatic markup reads them, and count as its own.
  const richTexts = found.texts.filter((t) => t.kind === 'rich')
  const sectionOf = (path: string): string =>
    found.rows.find((row) => path.startsWith(`${row.path}.`))?.path ?? ''
  const richShownAt = new Map(
    richTexts.map((rich) => {
      const words = compactText(rich.text)
      const whole = drawn.filter(
        (el) =>
          el.getAttribute(PVE_ATTR.field) === rich.path ||
          compactText(el.textContent ?? '') === words,
      )
      if (whole.length > 0) return [rich, whole] as const
      const parts = lexicalParts(valueAt(data, rich.path))
      return [rich, parts ? placesOfParts(parts, drawn) : []] as const
    }),
  )
  const shown = (path: string, value: unknown): boolean => {
    const own = drawn.filter(showsOnly(path))
    if (typeof value === 'string') {
      const words = normalizeText(value)
      if (!words) return false
      const holders = richTexts.filter((rich) => partOfRichText(words, [rich.text]))
      const homes = holders.flatMap((rich) => richShownAt.get(rich) ?? [])
      const unplaced = holders.some(
        (rich) => richShownAt.get(rich)?.length === 0 && sectionOf(rich.path) === sectionOf(path),
      )
      if (unplaced) return false
      return own.some(
        (el) =>
          normalizeText(el.textContent ?? '') === words && !homes.some((home) => home.contains(el)),
      )
    }
    const rich = lexicalText(value)
    if (rich !== null) {
      const words = compactText(rich)
      if (!words) return false
      if (own.some((el) => compactText(el.textContent ?? '') === words)) return true
      const parts = lexicalParts(value)
      return parts !== null && placesOfParts(parts, own).length > 0
    }
    if (isLinkValue(value)) {
      const label = normalizeText(value.label ?? '')
      return (
        Boolean(label) &&
        own.some((el) => el.tagName === 'A' && normalizeText(el.textContent ?? '') === label)
      )
    }
    const urls = new Set(uploadUrls(value).map((url) => urlKey(url, doc.baseURI)))
    if (urls.size === 0) return false
    return own.some(
      (el) =>
        el.tagName === 'IMG' &&
        [
          el.getAttribute('src') ?? '',
          ...(el.getAttribute('srcset') ?? '')
            .split(/,\s+/)
            .map((p) => p.trim().split(/\s+/)[0] ?? ''),
        ].some((src) => src && urls.has(urlKey(src, doc.baseURI))),
    )
  }

  const quote = (path: string): string => path.replace(/"/g, '')
  return {
    fields: contract.fields.map((path) => ({
      path,
      status:
        marked(`[${PVE_ATTR.field}="${quote(path)}"]`) ??
        (shown(path, valueAt(data, path)) ? 'not marked' : 'not shown'),
    })),
    // Sections: the top-level blocks rows, which an editor adds, moves and removes on the page
    rows: found.rows.map(({ id, path }) => ({
      path,
      status:
        marked(`[${PVE_ATTR.row}="${quote(id)}"][${PVE_ATTR.field}="${quote(path)}"]`) ??
        'not marked',
    })),
  }
}
