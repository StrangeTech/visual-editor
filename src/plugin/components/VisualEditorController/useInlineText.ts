'use client'

import type { PveMessagePayloads, PveMessageType, PvePermissionSummary } from '../../../core'

import { canUpdatePath } from '../../../core'
import { useEffect, useRef, useState } from 'react'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { FormFieldsLike } from '../../utils/sectionNames'
import type { BlockOpHistory } from './useBlockOpHistory'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import {
  useDocumentInfo,
  useForm,
  useFormFields,
  useFormSubmitted,
} from '../../internal/payload-internals'
import { resolveDataPath } from '../../utils/fieldPaths'
import { formHasPath } from '../../utils/formFocus'
import { kindOf, labelOf } from '../../utils/sectionNames'

type Send = <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void

type TextFieldLike = FieldSchemaLike & {
  admin?: { disabled?: boolean; hidden?: boolean; readOnly?: boolean }
  label?: false | Record<string, string> | string
  maxLength?: number
  required?: boolean
}

/** Values this session wrote, newest last: the form catching up on them is not a change from elsewhere. */
const WRITTEN_KEPT = 50

export type InlineTextAdmin = {
  end: (payload: PveMessagePayloads['inline-end']) => void
  input: (payload: PveMessagePayloads['inline-input']) => void
  /** A new page session: whatever was typed on the old page has ended. */
  reset: () => void
  start: (payload: PveMessagePayloads['inline-start']) => void
  /** The field being typed on the page, by the path it is written to. */
  typingPath: null | string
}

/**
 * The admin's half of typing on the page. The page asks for a field it marks (`inline-start`);
 * the admin answers with the plain-text field it writes to (a link's words are its `label`), its
 * value, limit and kind, or refuses: a field the form doesn't have, one that isn't plain text, one
 * the editor may not change, or a read-only form. Each `inline-input` is written to the form field
 * as the panel writes it, so Live Preview, autosave and validation follow as they do for the panel.
 * `inline-end` records the session as one history step. While a field is typed, its validation
 * error goes to the page as the panel shows it (once a save has failed), and a change made to it
 * elsewhere (a Discard, a Publish's reset, undo in the panel) ends the typing on the page.
 */
export const useInlineText = ({
  blockLabels,
  blocksMap,
  canEdit,
  editMode,
  focusPage,
  getPermissions,
  history,
  onStart,
  schemaFields,
  send: sendFromProps,
  t,
}: {
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  canEdit: boolean
  editMode: boolean
  /** Gives the preview focus, so the page's editor can take it from the admin. */
  focusPage: () => void
  getPermissions: () => PvePermissionSummary
  history: Pick<BlockOpHistory, 'recordText'>
  /** Typing started: the popover closes and the panel shows the field. */
  onStart: (path: string) => void
  schemaFields: FieldSchemaLike[]
  send: Send
  t: PveTranslate
}): InlineTextAdmin => {
  const { dispatchFields, getFields, setModified } = useForm()
  // The bridge's send can be a new function on each render: effects read the latest one
  const send = useLatestCallback(sendFromProps) as Send
  const submitted = useFormSubmitted()
  const [typingPath, setTypingPath] = useState<null | string>(null)
  const [answer, setAnswer] = useState<null | PveMessagePayloads['inline-field']>(null)
  const session = useRef<null | { error: null | string; path: string; written: string[] }>(null)

  const blockTypeOf = (fields: FormFieldsLike, rowPath: string): string | undefined => {
    const at = rowPath.lastIndexOf('.')
    return fields[rowPath.slice(0, at)]?.rows?.[Number(rowPath.slice(at + 1))]?.blockType
  }

  /** The plain-text field the page may type for a marked path, or null. */
  const resolve = (
    regionPath: string,
  ): null | { field: TextFieldLike; path: string; value: string } => {
    const fields = getFields() as unknown as FormFieldsLike
    if (!formHasPath(fields, regionPath)) {
      return null
    }
    const getBlockType = (containerPath: string, rowIndex: number) =>
      fields[containerPath]?.rows?.[rowIndex]?.blockType
    const at = (path: string) =>
      resolveDataPath({ blocksMap, fields: schemaFields, getBlockType, path })
    const region = at(regionPath)
    if (!region || region.rowIndex !== undefined) {
      return null
    }
    // A link's words: its label; where it goes stays in the panel
    const path =
      kindOf(region.field as TextFieldLike) === 'link' ? `${regionPath}.label` : regionPath
    const resolved = path === regionPath ? region : at(path)
    const field = resolved?.field as TextFieldLike | undefined
    if (
      !field ||
      (field.type !== 'text' && field.type !== 'textarea') ||
      field.admin?.readOnly ||
      field.admin?.hidden ||
      field.admin?.disabled ||
      !(path in fields)
    ) {
      return null
    }
    const value = fields[path]?.value
    if (value !== undefined && value !== null && typeof value !== 'string') {
      return null
    }
    return { field, path, value: value ?? '' }
  }

  /** "Headline, Hero": the field's label and the block of the section it is in. */
  const nameOf = (field: TextFieldLike, path: string): string => {
    const fields = getFields() as unknown as FormFieldsLike
    const section = /^[A-Za-z0-9_-]+\.\d+/.exec(path)?.[0]
    const blockType = section ? blockTypeOf(fields, section) : undefined
    const block = blockType ? (blockLabels[blockType] ?? blockType) : ''
    return block
      ? t('pluginVisualEditor:inlineName', { field: labelOf(field), section: block })
      : labelOf(field)
  }

  // Keystrokes arrive as a burst of messages. Written one by one, each ran the form's validation once
  // a save had failed, and in WebKit the updates nested past React's limit: the latest value is
  // written once per frame instead, and at once when typing ends
  const pending = useRef<null | { path: string; value: string }>(null)
  const frame = useRef<null | number>(null)

  const dropPending = (): void => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    pending.current = null
  }

  const writePending = useLatestCallback((): void => {
    const write = pending.current
    dropPending()
    // Edit mode was checked as each keystroke arrived
    if (!write || !canEdit) {
      return
    }
    dispatchFields({ path: write.path, type: 'UPDATE', value: write.value })
    setModified(true)
  })

  // The admin going away (another document, leaving the editor) still writes the last keystroke
  useEffect(() => () => writePending(), [writePending])

  const clear = (): void => {
    dropPending()
    session.current = null
    setTypingPath(null)
  }

  const start = useLatestCallback(
    ({ path: regionPath }: PveMessagePayloads['inline-start']): void => {
      const refuse = (): void => send('inline-field', { path: regionPath, refused: true })
      if (!editMode || !canEdit) {
        return refuse()
      }
      const target = resolve(regionPath)
      const fields = getFields() as unknown as FormFieldsLike
      if (
        !target ||
        !canUpdatePath(target.path, getPermissions(), (rowPath) => blockTypeOf(fields, rowPath))
      ) {
        return refuse()
      }
      session.current = { error: null, path: target.path, written: [target.value] }
      setTypingPath(target.path)
      onStart(target.path)
      setAnswer({
        label: nameOf(target.field, target.path),
        ...(typeof target.field.maxLength === 'number' ? { max: target.field.maxLength } : {}),
        multiline: target.field.type === 'textarea',
        path: target.path,
        required: Boolean(target.field.required),
        value: target.value,
      })
    },
  )

  // The answer goes once the popover the double-click's first click opened has gone: until then it
  // can still take focus back into the admin, away from the page's editor
  useEffect(() => {
    if (!answer) {
      return
    }
    setAnswer(null)
    if (session.current?.path !== answer.path) {
      return
    }
    focusPage()
    send('inline-field', answer)
  }, [answer, focusPage, send])

  const input = useLatestCallback(({ path, value }: PveMessagePayloads['inline-input']): void => {
    const current = session.current
    if (!current || path !== current.path || !editMode || !canEdit) {
      return
    }
    current.written = [...current.written, value].slice(-WRITTEN_KEPT)
    pending.current = { path, value }
    frame.current ??= requestAnimationFrame(() => writePending())
  })

  const end = useLatestCallback(
    ({ after, before, path }: PveMessagePayloads['inline-end']): void => {
      if (!session.current || path !== session.current.path) {
        return
      }
      writePending()
      if (before !== after && canEdit) {
        history.recordText(path, before)
      }
      clear()
    },
  )

  // While typing: a change made elsewhere ends it on the page, and its error goes to the page
  const value = useFormFields(([fields]) => (typingPath ? fields[typingPath]?.value : undefined))
  const valid = useFormFields(([fields]) => (typingPath ? fields[typingPath]?.valid : undefined))
  const errorMessage = useFormFields(([fields]) =>
    typingPath ? fields[typingPath]?.errorMessage : undefined,
  )

  useEffect(() => {
    const current = session.current
    if (!current || typingPath !== current.path) {
      return
    }
    const text = typeof value === 'string' ? value : value == null ? '' : null
    if (text === null || !current.written.includes(text)) {
      send('deselect', null)
      clear()
    }
  }, [send, typingPath, value])

  useEffect(() => {
    const current = session.current
    if (!current || typingPath !== current.path) {
      return
    }
    // As the panel shows it: only once a save has failed
    const message =
      submitted && valid === false
        ? typeof errorMessage === 'string' && errorMessage
          ? errorMessage
          : t('pluginVisualEditor:inlineInvalid')
        : null
    if (message !== current.error) {
      current.error = message
      send('inline-error', { message, path: current.path })
    }
  }, [errorMessage, send, submitted, t, typingPath, valid])

  // Discard and Publish leave no unpublished changes: the form holds a saved version now, maybe the
  // very value typing started from, which the check on the value above would take for its own
  const { unpublishedVersionCount } = useDocumentInfo()
  const lastUnpublished = useRef(unpublishedVersionCount)
  useEffect(() => {
    const before = lastUnpublished.current
    lastUnpublished.current = unpublishedVersionCount
    if (before && !unpublishedVersionCount && session.current) {
      send('deselect', null)
      clear()
    }
  }, [send, unpublishedVersionCount])

  // Editing off, or the form read-only, ends it too
  useEffect(() => {
    if ((!editMode || !canEdit) && session.current) {
      // What was typed before editing went off is kept; a read-only form takes nothing
      writePending()
      send('deselect', null)
      clear()
    }
  }, [canEdit, editMode, send])

  // A new page session (the preview reloaded): what was typed is kept, as when the admin goes away
  const reset = useLatestCallback((): void => {
    writePending()
    clear()
  })

  return { end, input, reset, start, typingPath }
}
