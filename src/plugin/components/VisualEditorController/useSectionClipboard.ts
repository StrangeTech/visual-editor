import type { PveClipboardState, PveMessagePayloads, PveMessageType } from '../../../core'

import { clipboardShortcut, hasTextSelection, isTypingTarget } from '../../../core'
import { useEffect, useState } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { PluginTranslationKey } from '../../translations/index'
import type {
  ClipboardStorage,
  PasteRefusal,
  SectionCopy,
  SectionCopyRead,
} from '../../utils/sectionClipboard'
import type { BlockOpHistory } from './useBlockOpHistory'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { toast, useAuth, useForm, useModal } from '../../internal/payload-internals'
import { resolveRowIndexById } from '../../utils/blockOps'
import { resolveDataPath } from '../../utils/fieldPaths'
import { rowIds } from '../../utils/rowSnapshot'
import {
  allowedBlock,
  blockFingerprint,
  CLIPBOARD_TTL_MS,
  clipboardKey,
  copyRowState,
  freeJumpLink,
  pasteRefusal,
  readSectionCopy,
  regenerateRowIds,
  writeSectionCopy,
} from '../../utils/sectionClipboard'

type Send = <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void

type Refusal = 'gone' | Extract<SectionCopyRead, { reason: string }>['reason'] | PasteRefusal

const REFUSAL_KEYS: Record<Refusal, PluginTranslationKey> = {
  'add-disabled': 'pluginVisualEditor:pasteAddDisabled',
  changed: 'pluginVisualEditor:pasteChanged',
  expired: 'pluginVisualEditor:pasteExpired',
  full: 'pluginVisualEditor:pasteFull',
  gone: 'pluginVisualEditor:sectionGone',
  malformed: 'pluginVisualEditor:pasteMalformed',
  'no-access': 'pluginVisualEditor:pasteNoAccess',
  none: 'pluginVisualEditor:pasteNone',
  'not-allowed-here': 'pluginVisualEditor:pasteNotAllowed',
  'read-only': 'pluginVisualEditor:pasteReadOnly',
}

/** The browser's localStorage, or null where reading it throws (storage blocked). */
const browserStorage = (): ClipboardStorage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Copy a section and paste it into this page's draft. The copy is kept in localStorage under
 * the signed-in user's key for 24 hours, so a paste on another page, or in another tab, finds it.
 * Paste adds the copy below a section, or at the end, as one undo step, with new row ids; it
 * refuses, and says why, whenever the copy can't go here. The page hears which copy is held, for
 * its own paste entries.
 */
export const useSectionClipboard = ({
  addEnabled,
  blockLabels,
  blocksMap,
  canEdit,
  canUpdateSections,
  connected,
  enabled,
  from,
  history,
  jumpLinkField,
  onPasted,
  schemaFields,
  sectionsPath,
  selectedSection,
  send,
  t,
}: {
  /** Add is on in the plugin's `blockOps`. */
  addEnabled: boolean
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  canEdit: boolean
  canUpdateSections: () => boolean
  connected: boolean
  /** Edit mode is on: the shortcuts act only then. */
  enabled: boolean
  from: SectionCopy['from']
  history: Pick<BlockOpHistory, 'recordInsert'>
  jumpLinkField: null | string
  /** A section was pasted into `containerPath`: the one whose id isn't in `idsBefore`. */
  onPasted?: (containerPath: string, idsBefore: string[]) => void
  schemaFields: FieldSchemaLike[]
  sectionsPath: null | string
  /** The section a shortcut acts on, by its form path; null when none is selected. */
  selectedSection: () => null | string
  send: Send
  t: PveTranslate
}) => {
  const { user } = useAuth()
  const userId = user?.id != null ? String(user.id) : null
  const { addFieldRow, getFields } = useForm()
  const { oneModalIsOpen } = useModal()
  const [held, setHeld] = useState<null | SectionCopy>(null)

  const read = (): ReturnType<typeof readSectionCopy> => {
    const storage = browserStorage()
    return storage && userId ? readSectionCopy(storage, userId, Date.now()) : { reason: 'none' }
  }
  const refresh = useLatestCallback((): void => {
    const result = read()
    setHeld('copy' in result ? result.copy : null)
  })

  // Another tab's copy arrives through the storage event; a copy lapses 24 hours after it was made
  useEffect(() => {
    refresh()
    if (!userId) {
      return
    }
    const key = clipboardKey(userId)
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key === key) {
        refresh()
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [refresh, userId])
  useEffect(() => {
    if (!held) {
      return
    }
    const timer = window.setTimeout(
      refresh,
      Math.max(0, held.copiedAt + CLIPBOARD_TTL_MS - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [held, refresh])

  const state: null | PveClipboardState = held
    ? { blockType: held.blockType, label: held.label }
    : null
  useEffect(() => {
    if (connected) {
      send('clipboard-state', state)
    }
    // The page needs to hear only when the held block changes
  }, [connected, send, state?.blockType, state?.label])

  const sectionsField = (): null | {
    field: FieldSchemaLike & { maxRows?: number }
    schemaPath: string
  } => {
    const resolved = sectionsPath
      ? resolveDataPath({ blocksMap, fields: schemaFields, path: sectionsPath })
      : null
    return resolved?.field.type === 'blocks' ? resolved : null
  }

  /** The place of the section at `formPath` among the sections; null for any other path. */
  const sectionIndex = (formPath: string): null | number => {
    const index = sectionsPath
      ? /^(\d+)$/.exec(formPath.slice(sectionsPath.length + 1))?.[1]
      : undefined
    const rows = sectionsPath ? getFields()[sectionsPath]?.rows : undefined
    return formPath.startsWith(`${sectionsPath}.`) &&
      index !== undefined &&
      Number(index) < (rows?.length ?? 0)
      ? Number(index)
      : null
  }

  const copy = useLatestCallback((formPath: string): void => {
    const rowIndex = sectionIndex(formPath)
    if (rowIndex === null) {
      toast.error(t(REFUSAL_KEYS.gone))
      return
    }
    const resolved = sectionsField()
    const row = sectionsPath ? copyRowState(getFields(), sectionsPath, rowIndex) : null
    const block =
      resolved && row?.blockType
        ? allowedBlock(resolved.field, blocksMap, row.blockType)
        : undefined
    const storage = browserStorage()
    if (!row?.blockType || !block || !userId || !storage) {
      toast.error(t('pluginVisualEditor:copyFailed'))
      return
    }
    const copied: SectionCopy = {
      blockType: row.blockType,
      copiedAt: Date.now(),
      fingerprint: blockFingerprint(block),
      from,
      label: blockLabels[row.blockType] ?? row.blockType,
      state: row.state,
      userId,
      v: 1,
    }
    if (!writeSectionCopy(storage, copied)) {
      toast.error(t('pluginVisualEditor:copyFailed'))
      return
    }
    setHeld(copied)
    toast.success(t('pluginVisualEditor:copiedSection', { name: copied.label }))
  })

  /** Below the section at `afterPath` (a form path), or at the end of the page when null. */
  const paste = useLatestCallback((afterPath: null | string): void => {
    const result = read()
    if (!('copy' in result)) {
      setHeld(null)
      toast.error(t(REFUSAL_KEYS[result.reason]))
      return
    }
    const { copy: copied } = result
    const after = afterPath === null ? null : sectionIndex(afterPath)
    if (afterPath !== null && after === null) {
      toast.error(t(REFUSAL_KEYS.gone))
      return
    }
    const resolved = sectionsField()
    const fields = getFields()
    if (!sectionsPath || !resolved || !fields[sectionsPath]) {
      toast.error(t('pluginVisualEditor:pasteNoAccess'))
      return
    }
    const idsBefore = rowIds(fields, sectionsPath)
    const refusal = pasteRefusal({
      addEnabled,
      blocksMap,
      canEdit,
      canUpdate: canUpdateSections(),
      container: resolved.field,
      copy: copied,
      rowCount: idsBefore.length,
    })
    if (refusal) {
      toast.error(t(REFUSAL_KEYS[refusal], { name: copied.label }))
      return
    }
    const rowIndex = after === null ? idsBefore.length : after + 1

    const subFieldState = regenerateRowIds(copied.state)
    let renamed: null | { anchor: string; was: string } = null
    const name = jumpLinkField ? subFieldState[jumpLinkField]?.value : undefined
    if (jumpLinkField && typeof name === 'string' && name) {
      const anchor = freeJumpLink(fields, sectionsPath, jumpLinkField, name)
      if (anchor !== name) {
        subFieldState[jumpLinkField] = {
          ...subFieldState[jumpLinkField],
          initialValue: anchor,
          value: anchor,
        }
        renamed = { anchor, was: name }
      }
    }

    addFieldRow({
      blockType: copied.blockType,
      path: sectionsPath,
      rowIndex,
      schemaPath: resolved.schemaPath,
      subFieldState,
    })
    history.recordInsert(sectionsPath, idsBefore)
    toast.success(
      renamed
        ? t('pluginVisualEditor:pastedRenamed', { ...renamed, name: copied.label })
        : t('pluginVisualEditor:pastedSection', { name: copied.label }),
    )
    onPasted?.(sectionsPath, idsBefore)
  })

  // Cmd/Ctrl+C and V in the admin, with a section selected and focus outside any field. Selected
  // text copies as text, and a held key pastes once. The page's own keys come as `clipboard`
  // messages (`fromPage`)
  const shouldHandle = useLatestCallback(() => !oneModalIsOpen)
  const selected = useLatestCallback(selectedSection)
  useEffect(() => {
    if (!enabled) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = clipboardShortcut(event)
      if (!action || event.defaultPrevented || isTypingTarget(event) || !shouldHandle()) {
        return
      }
      const section = selected()
      if (action === 'copy') {
        if (!section || hasTextSelection(document)) {
          return
        }
        event.preventDefault()
        if (!event.repeat) {
          copy(section)
        }
        return
      }
      event.preventDefault()
      if (!event.repeat) {
        paste(section)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [copy, enabled, paste, selected, shouldHandle])

  /**
   * A copy or paste the page asks for. Its section is found by row id among the sections, as the
   * page can trail the form; one that has gone is refused. Nothing happens behind an open drawer.
   */
  const fromPage = useLatestCallback((request: PveMessagePayloads['clipboard']): void => {
    if (!shouldHandle()) {
      return
    }
    if (request.rowId === undefined) {
      paste(null)
      return
    }
    const index = sectionsPath
      ? resolveRowIndexById(getFields(), sectionsPath, request.rowId)
      : null
    if (index === null) {
      toast.error(t(REFUSAL_KEYS.gone))
      return
    }
    if (request.action === 'copy') {
      copy(`${sectionsPath}.${index}`)
    } else {
      paste(`${sectionsPath}.${index}`)
    }
  })

  return {
    copy,
    fromPage,
    /** The held copy's block name, for "Paste Testimonials"; null while none is held. */
    heldLabel: held?.label ?? null,
    paste,
  }
}
