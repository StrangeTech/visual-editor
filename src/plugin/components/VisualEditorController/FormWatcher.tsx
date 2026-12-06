'use client'

import type { PveMessagePayloads, PveMessageType, PveRegion } from '../../../core'

import { useEffect, useRef } from 'react'

import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { FieldInfo, FormFieldsLike, SectionField } from '../../utils/sectionNames'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { usePveTranslation } from '../../hooks/usePveTranslation'
import { useAllFormFields } from '../../internal/payload-internals'
import { listLabels } from '../../utils/listLabels'
import { sameValue } from '../../utils/sameValue'
import { fieldInfo, sectionFields, sectionTitle } from '../../utils/sectionNames'

export type EditorNames = {
  /** Each marked field: its label and kind, its text limit and how long its text is now. */
  fields: Record<string, FieldInfo & { length?: number }>
  /**
   * Each marked row: its name from its own content, its block's label, and its fields on the page.
   */
  sections: Record<string, { fields: SectionField[]; title: null | string; type: string }>
}

type Send = <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void

/** Bookkeeping fields that change on saves and row ops, never because the editor typed. */
const IGNORED = /(^|\.)(id|blockType|blockName|updatedAt|createdAt|_status)$/

/** More changed at once than an editor's keystroke makes: a reset, a discard, a server merge. */
const MAX_CHANGED = 12

const rowsKey = (rows: undefined | { id: string }[]): string =>
  rows ? rows.map((row) => row.id).join(',') : ''

/** Rows were added, removed or moved: the section ops' own shimmer covers that. */
const structureChanged = (before: FormFieldsLike, after: FormFieldsLike): boolean => {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (
      (before[key]?.rows || after[key]?.rows) &&
      rowsKey(before[key]?.rows) !== rowsKey(after[key]?.rows)
    ) {
      return true
    }
  }
  return false
}

const NAMES_DELAY_MS = 150

/**
 * Watches the document form for the editor: tells the page which fields just changed (its
 * "Updating" cue, from the first keystroke until the page shows the change), and works out the
 * names the page's tags show and what its empty lists say. Renders nothing.
 */
export const FormWatcher = ({
  blockLabels,
  blocksMap,
  enabled,
  onNames,
  regions,
  schemaFields,
  sectionsPath = null,
  send,
}: {
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  enabled: boolean
  onNames: (names: EditorNames) => void
  regions: PveRegion[]
  schemaFields: FieldSchemaLike[]
  /** The document's list of sections, whose empty state the panel names instead. */
  sectionsPath?: null | string
  send: Send
}) => {
  const { t } = usePveTranslation()
  const [fields] = useAllFormFields() as unknown as [FormFieldsLike]
  const previous = useRef<FormFieldsLike | null>(null)

  // From the first keystroke: the field's page element shows as updating
  useEffect(() => {
    const before = previous.current
    previous.current = fields
    if (!enabled || !before || before === fields || structureChanged(before, fields)) {
      return
    }
    const changed: string[] = []
    for (const key of Object.keys(fields)) {
      if (
        !IGNORED.test(key) &&
        !fields[key]?.rows &&
        !sameValue(before[key]?.value, fields[key]?.value)
      ) {
        changed.push(key)
      }
    }
    if (changed.length === 0 || changed.length > MAX_CHANGED) {
      return
    }
    const marked = new Set(
      regions.filter((region) => region.kind !== 'container').map((region) => region.path),
    )
    const shown = (path: string): boolean => {
      for (
        let candidate = path;
        candidate;
        candidate = candidate.split('.').slice(0, -1).join('.')
      ) {
        if (marked.has(candidate)) {
          return true
        }
      }
      return false
    }
    const pending = changed.filter(shown).map((path) => {
      const value = fields[path]?.value
      return marked.has(path) && typeof value === 'string' ? { path, text: value } : { path }
    })
    if (pending.length > 0) {
      send('pending', { fields: pending })
    }
  }, [enabled, fields, regions, send])

  const computeNames = useLatestCallback((): void => {
    const names: EditorNames = { fields: {}, sections: {} }
    const regionPaths = regions.map((region) => region.path)
    for (const region of regions) {
      if (region.kind === 'row' && region.blockType) {
        names.sections[region.path] = {
          fields: sectionFields({
            blocksMap,
            fields,
            regionPaths,
            rowPath: region.path,
            schema: schemaFields,
          }),
          title: sectionTitle(fields, region.path),
          type: blockLabels[region.blockType] ?? region.blockType,
        }
      } else if (region.kind === 'field' && !names.fields[region.path]) {
        const info = fieldInfo({ blocksMap, fields, path: region.path, schema: schemaFields })
        if (info) {
          const value = fields[region.path]?.value
          names.fields[region.path] = {
            ...info,
            length: typeof value === 'string' ? value.length : undefined,
          }
        }
      }
    }
    onNames(names)
    send('names', {
      fields: Object.fromEntries(
        Object.entries(names.fields).map(([path, info]) => [
          path,
          {
            label: info.label,
            // Its limit and whether it must be filled, for typing on the page
            ...(typeof info.maxLength === 'number' ? { max: info.maxLength } : {}),
            ...(info.required ? { required: true } : {}),
            type: info.kind,
          },
        ]),
      ),
      // What each empty list says: "No quotes yet" and "Add quote"
      lists: listLabels({
        blocksMap,
        containers: regions.filter((region) => region.kind === 'container').map((region) => region.path),
        getBlockType: (containerPath, rowIndex) => fields[containerPath]?.rows?.[rowIndex]?.blockType,
        schema: schemaFields,
        sectionsPath,
        t,
      }),
      sections: Object.fromEntries(
        Object.entries(names.sections).map(([path, section]) => [
          path,
          section.title ?? section.type,
        ]),
      ),
    })
  })

  useEffect(() => {
    if (!enabled) {
      return
    }
    const timer = setTimeout(computeNames, NAMES_DELAY_MS)
    return () => clearTimeout(timer)
  }, [computeNames, enabled, fields, regions])

  return null
}
