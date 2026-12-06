import type { BlocksMapLike, FieldSchemaLike } from './fieldPaths'

import { resolveDataPath } from './fieldPaths'
import { labelOf } from './sectionNames'

/**
 * The parts of Payload's form state the list reads. After a failed submit Payload marks each
 * broken field `valid: false` with an `errorMessage`; its parents (groups, lists, the blocks
 * field) get `valid: false` and `errorPaths` naming it, but no message of their own. A fixed
 * field turns `valid: true` and may keep its old message.
 */
export type ValidationFormState = Record<
  string,
  | undefined
  | {
      errorMessage?: unknown
      errorPaths?: unknown
      passesCondition?: boolean
      rows?: { blockType?: string; id: string }[]
      valid?: boolean
      value?: unknown
    }
>

export type ValidationIssue = {
  /** The field's name inside its section: lists by their row ("Quotes 2 / Quote"). */
  fieldLabel: string
  message: string
  /** The broken field's data path. */
  path: string
  /**
   * The page section it sits in; null for a field outside the sections (the page title). Its
   * number is the rail's; null for a section the page doesn't draw, which the rail doesn't list.
   */
  section: null | { label: string; number: null | string; path: string }
}

const isIndex = (segment: string): boolean => /^\d+$/.test(segment)

const pad = (n: number): string => String(n).padStart(2, '0')

/** The outermost section a path is in: the first `field.N` whose rows are blocks. */
const sectionOf = (
  fields: ValidationFormState,
  path: string,
): null | { blockType: string; index: number; path: string } => {
  const segments = path.split('.')
  for (let i = 1; i < segments.length; i++) {
    if (!isIndex(segments[i]!)) {
      continue
    }
    const container = segments.slice(0, i).join('.')
    const index = Number(segments[i])
    const blockType = fields[container]?.rows?.[index]?.blockType
    if (blockType) {
      return { blockType, index, path: `${container}.${index}` }
    }
  }
  return null
}

/** Each named field from `from` down to the path, a list's row number after its name. */
const labelChain = ({
  blocksMap,
  fields,
  from,
  path,
  schema,
}: {
  blocksMap: BlocksMapLike
  fields: ValidationFormState
  from: string
  path: string
  schema: FieldSchemaLike[]
}): string => {
  const segments = path.split('.')
  const start = from ? from.split('.').length : 0
  const parts: string[] = []
  for (let i = start; i < segments.length; i++) {
    const segment = segments[i]!
    if (isIndex(segment)) {
      if (parts.length > 0) {
        parts[parts.length - 1] = `${parts[parts.length - 1]} ${Number(segment) + 1}`
      }
      continue
    }
    const resolved = resolveDataPath({
      blocksMap,
      fields: schema,
      getBlockType: (container, index) => fields[container]?.rows?.[index]?.blockType,
      path: segments.slice(0, i + 1).join('.'),
    })
    parts.push(labelOf(resolved?.field ?? { name: segment, type: 'text' }))
  }
  return parts.join(' / ')
}

/**
 * Where a section sits in the list. A drawn section takes its place on the page. An undrawn one
 * goes just after the drawn section stored before it in the same list of sections, or before
 * every drawn section when none is.
 */
const listPosition = (
  section: { index: number; path: string },
  sectionOrder: string[],
): { drawn: boolean; position: number } => {
  const shownAt = sectionOrder.indexOf(section.path)
  if (shownAt >= 0) {
    return { drawn: true, position: shownAt }
  }
  const container = section.path.slice(0, section.path.lastIndexOf('.'))
  let after = -1
  sectionOrder.forEach((drawnPath, drawnAt) => {
    const dot = drawnPath.lastIndexOf('.')
    if (drawnPath.slice(0, dot) === container && Number(drawnPath.slice(dot + 1)) < section.index) {
      after = Math.max(after, drawnAt)
    }
  })
  return { drawn: false, position: after + 0.5 }
}

/**
 * Every field the form says is broken, as the editor's list shows it: by section and field
 * label, sections in page order, fields outside the sections first. `sectionOrder` is the page's
 * own list of section paths, so numbers and order match the rail. A section the page doesn't draw
 * isn't on the rail, so it has no number. Until the page reports its order, every section goes by
 * its stored position.
 */
export const collectValidationIssues = ({
  blockLabels,
  blocksMap,
  fields,
  schema,
  sectionOrder,
}: {
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  fields: ValidationFormState
  schema: FieldSchemaLike[]
  sectionOrder?: string[]
}): ValidationIssue[] => {
  const broken = Object.entries(fields).filter(
    ([, state]) =>
      state?.valid === false &&
      state.passesCondition !== false &&
      typeof state.errorMessage === 'string' &&
      state.errorMessage.trim() !== '',
  )
  const brokenPaths = broken.map(([path]) => path)
  const issues: (ValidationIssue & { order: number; stored: number })[] = []
  for (const [path, state] of broken) {
    // A container listed only for what's inside it: its message is left over from an earlier rule
    const ownErrorPaths = Array.isArray(state!.errorPaths) ? (state!.errorPaths as unknown[]) : null
    const hasBrokenChild = brokenPaths.some((other) => other.startsWith(`${path}.`))
    if (hasBrokenChild && ownErrorPaths && !ownErrorPaths.includes(path)) {
      continue
    }
    const section = sectionOf(fields, path)
    const place = section
      ? sectionOrder && sectionOrder.length > 0
        ? listPosition(section, sectionOrder)
        : { drawn: true, position: section.index }
      : null
    issues.push({
      fieldLabel: labelChain({ blocksMap, fields, from: section?.path ?? '', path, schema }),
      message: (state!.errorMessage as string).trim(),
      order: place ? place.position : -1,
      path,
      section:
        section && place
          ? {
              label: blockLabels[section.blockType] ?? section.blockType,
              number: place.drawn ? pad(place.position + 1) : null,
              path: section.path,
            }
          : null,
      stored: section ? section.index : -1,
    })
  }
  // Stable: within a section, the form's own order. Undrawn sections after the same drawn one go
  // in stored order.
  return issues
    .sort((a, b) => a.order - b.order || a.stored - b.stored)
    .map(({ order: _order, stored: _stored, ...issue }) => issue)
}

/** "03 Testimonials · Quote: This field is required." */
export const issueText = (issue: ValidationIssue): string =>
  `${issue.section ? `${issue.section.number ? `${issue.section.number} ` : ''}${issue.section.label} · ` : ''}${issue.fieldLabel}: ${issue.message}`
