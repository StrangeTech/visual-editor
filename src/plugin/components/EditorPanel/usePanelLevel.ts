'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { FormRowsLike } from '../../utils/blockOps'
import type { RowLink } from '../../utils/rowChain'

import { useFormFields } from '../../internal/payload-internals'
import { followRows, rowChainOf } from '../../utils/rowChain'

/**
 * One level of the panel. The page is always the first; a section and a row keep the rows they run
 * through by id, so they follow a section that moves and close when it is removed.
 */
export type PanelLevel =
  | { kind: 'page' }
  | { kind: 'row'; path: string; rows: RowLink[] }
  | { kind: 'section'; path: string; rows: RowLink[] }
  | { kind: 'settings' }

/**
 * What takes focus once a level has drawn: its first field, its first text field (after Add), one
 * field by its data path, or the entry the editor came back to.
 */
export type PanelFocus = { field: true } | { path: string } | { selector: string } | { text: true }

/** How long a row added through the editor may take to reach the form before it isn't opened. */
const ADDED_WITHIN_MS = 10_000

const PAGE: PanelLevel = { kind: 'page' }
const SETTINGS: PanelLevel = { kind: 'settings' }

const GONE = '\u0000'

const isRowSegment = (segment: string): boolean => /^\d+$/.test(segment)

/** The row paths a data path runs through below its section (or the document), outermost first. */
const rowPathsBelow = (sectionPath: null | string, path: string): string[] => {
  const segments = path.split('.')
  const depth = sectionPath ? sectionPath.split('.').length : 0
  const rows: string[] = []
  for (let index = depth; index < segments.length; index++) {
    if (isRowSegment(segments[index]!)) {
      rows.push(segments.slice(0, index + 1).join('.'))
    }
  }
  return rows
}

/**
 * The panel's levels: the page, then Page settings or a section, then the rows opened inside it.
 * `sectionsPath` is the document's list of sections (`layout`).
 */
export const usePanelLevel = ({
  getFields,
  sectionsPath,
}: {
  getFields: () => FormRowsLike
  sectionsPath: null | string
}) => {
  const [stack, setStack] = useState<PanelLevel[]>([PAGE])
  const [focus, setFocus] = useState<{ request: number; target: PanelFocus } | null>(null)
  const focusSeq = useRef(0)
  const requestFocus = useCallback((target: PanelFocus) => {
    setFocus({ request: ++focusSeq.current, target })
  }, [])

  /** Calls off a focus that hasn't arrived yet. */
  const dropFocus = useCallback(() => setFocus(null), [])

  const stackRef = useRef(stack)
  stackRef.current = stack

  const levelFor = useCallback(
    (kind: 'row' | 'section', path: string): PanelLevel => ({
      kind,
      path,
      rows: rowChainOf(getFields(), path),
    }),
    [getFields],
  )

  /** The section a data path belongs to (`layout.2` for `layout.2.items.0.title`), if any. */
  const sectionOf = useCallback(
    (path: string): null | string => {
      if (!sectionsPath || !path.startsWith(`${sectionsPath}.`)) {
        return null
      }
      const index = path.slice(sectionsPath.length + 1).split('.')[0]!
      return isRowSegment(index) ? `${sectionsPath}.${index}` : null
    },
    [sectionsPath],
  )

  const openSection = useCallback(
    (path: string) => {
      setStack([PAGE, levelFor('section', path)])
      requestFocus({ field: true })
    },
    [levelFor, requestFocus],
  )

  /**
   * Opens a section and leaves focus where it is, on the page the editor clicked: Cmd/Ctrl+C and V
   * act there. Focus still on its way to another section's field is called off.
   */
  const showSection = useCallback(
    (path: string) => {
      setStack([PAGE, levelFor('section', path)])
      dropFocus()
    },
    [dropFocus, levelFor],
  )

  /**
   * Opens the level a data path is on: its section, or Page settings for a field outside the
   * sections, and every row it runs through below that.
   */
  const openPath = useCallback(
    (path: string): void => {
      const section = sectionOf(path)
      setStack([
        PAGE,
        section ? levelFor('section', section) : SETTINGS,
        ...rowPathsBelow(section, path).map((row) => levelFor('row', row)),
      ])
    },
    [levelFor, sectionOf],
  )

  /**
   * A row of a list on the level shown: one level down from it. A list in Page settings opens its
   * rows the same way, since the panel lists every row by its title and never expands one in place.
   */
  const openRow = useCallback(
    (path: string) => {
      const current = stackRef.current
      let keep = current.length
      while (keep > 1) {
        const level = current[keep - 1]!
        if ('path' in level ? path.startsWith(`${level.path}.`) : !sectionOf(path)) {
          break
        }
        keep--
      }
      if (keep <= 1) {
        openPath(path)
      } else {
        setStack([...current.slice(0, keep), levelFor('row', path)])
      }
      requestFocus({ field: true })
    },
    [levelFor, openPath, requestFocus, sectionOf],
  )

  const openSettings = useCallback(() => {
    setStack([PAGE, SETTINGS])
    requestFocus({ field: true })
  }, [requestFocus])

  /** Up one level, or to `depth`; focus goes to the entry for the level left. */
  const back = useCallback(
    (depth?: number) => {
      const current = stackRef.current
      const to = Math.max(1, depth ?? current.length - 1)
      if (to >= current.length) {
        return
      }
      const left = current[to]!
      setStack(current.slice(0, to))
      if (left.kind === 'section') {
        requestFocus({ selector: `[data-pve-panel-entry="${CSS.escape(left.path)}"]` })
      } else if (left.kind === 'row') {
        requestFocus({ selector: `[data-pve-row-path="${CSS.escape(left.path)}"]` })
      } else if (left.kind === 'settings') {
        requestFocus({ selector: '[data-pve-panel-settings]' })
      }
    },
    [requestFocus],
  )

  // A row just added (a section from the picker, a quote from Add quote) opens as soon as the form
  // has it, its first text field focused. It is the one id the list didn't have.
  const added = useRef<null | {
    at: number
    containerPath: string
    idsBefore: Set<string>
    onOpened?: (path: string, rowId: string) => void
  }>(null)
  const [addedRequest, setAddedRequest] = useState(0)
  const openAdded = useCallback(
    (
      containerPath: string,
      idsBefore: string[],
      onOpened?: (path: string, rowId: string) => void,
    ) => {
      added.current = { at: Date.now(), containerPath, idsBefore: new Set(idsBefore), onOpened }
      setAddedRequest((count) => count + 1)
    },
    [],
  )
  const addedRows = useFormFields(([fields]) => {
    const waiting = added.current
    return waiting
      ? ((fields as FormRowsLike)[waiting.containerPath]?.rows ?? []).map((row) => row.id).join(',')
      : ''
  })
  useEffect(() => {
    const waiting = added.current
    if (!waiting) {
      return
    }
    if (Date.now() - waiting.at > ADDED_WITHIN_MS) {
      added.current = null
      return
    }
    const rows = getFields()[waiting.containerPath]?.rows ?? []
    const index = rows.findIndex((row) => !waiting.idsBefore.has(row.id))
    if (index < 0) {
      return
    }
    added.current = null
    const path = `${waiting.containerPath}.${index}`
    openPath(path)
    requestFocus({ text: true })
    waiting.onOpened?.(path, rows[index]!.id)
  }, [addedRequest, addedRows, getFields, openPath, requestFocus])

  // Rows move and leave under the open levels (a move, an undo, a remove): follow them by id, and
  // close every level from the first whose row has gone
  const followed = useFormFields(([fields]) =>
    stackRef.current
      .map((level) =>
        'rows' in level ? (followRows(fields as FormRowsLike, level.path, level.rows) ?? GONE) : '',
      )
      .join('|'),
  )
  useEffect(() => {
    const paths = followed.split('|')
    const current = stackRef.current
    const next: PanelLevel[] = []
    let changed = false
    for (const [index, level] of current.entries()) {
      if (!('rows' in level)) {
        next.push(level)
        continue
      }
      const now = paths[index]
      if (now === undefined || now === GONE) {
        changed = true
        break
      }
      if (now !== level.path) {
        changed = true
        next.push({ ...level, path: now })
      } else {
        next.push(level)
      }
    }
    if (changed) {
      setStack(next)
    }
  }, [followed])

  return useMemo(
    () => ({
      back,
      dropFocus,
      focus,
      level: stack[stack.length - 1]!,
      openAdded,
      openPath,
      openRow,
      openSection,
      openSettings,
      requestFocus,
      sectionOf,
      showSection,
      stack,
    }),
    [
      back,
      dropFocus,
      focus,
      openAdded,
      openPath,
      openRow,
      openSection,
      openSettings,
      requestFocus,
      sectionOf,
      showSection,
      stack,
    ],
  )
}

export type PanelLevelState = ReturnType<typeof usePanelLevel>
