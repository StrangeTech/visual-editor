'use client'

import type { FormState } from 'payload'

import { deepCopyObjectSimpleWithoutReactComponents } from 'payload/shared'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { ValidationFormState, ValidationIssue } from '../../utils/validationIssues'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import {
  useAllFormFields,
  useDocumentInfo,
  useForm,
  useFormSubmitted,
  useServerFunctions,
} from '../../internal/payload-internals'
import { collectValidationIssues, issueText } from '../../utils/validationIssues'

/**
 * Only what the check says about each field the form already has: whether it is valid and why
 * not. Values, rows and fields the server adds are left alone, so the check changes nothing the
 * editor sees but the errors.
 */
const validityOnly = (checked: FormState, current: FormState): FormState => {
  const result: FormState = {}
  for (const [path, field] of Object.entries(checked)) {
    if (!(path in current)) {
      continue
    }
    result[path] = {
      errorMessage: field.errorMessage,
      valid: field.valid !== false,
      ...(field.errorPaths ? { errorPaths: field.errorPaths } : {}),
      ...(field.passesCondition !== undefined ? { passesCondition: field.passesCondition } : {}),
    }
  }
  return result
}

const copyForCheck = (state: FormState): FormState =>
  deepCopyObjectSimpleWithoutReactComponents(state as never, { excludeFiles: true }) as FormState

/** Every field's value, to tell whether the form still holds what a check was sent. */
const valuesKey = (state: FormState): string =>
  JSON.stringify(
    Object.keys(state)
      .sort()
      .map((path) => [path, state[path]?.value]),
  )

/**
 * Watches the document form for broken fields after a failed save or publish, and reports the
 * list the rail and the dock show. The list opens when a submit leaves fields broken, follows
 * Payload's checks as the editor fixes them, and closes when none are left. Renders nothing, so
 * the controller doesn't re-render on every keystroke.
 *
 * Payload forgets every error after any save that goes through, autosave included: it rebuilds
 * the form state without checking it and stops checking on change. While the list is open, a
 * save like that holds the list as it was, asks the server to check the form again, and turns
 * Payload's checking back on, so the list closes only when the fields are fixed. A check that
 * fails keeps the list as it was and runs again on the next edit or save; an answer about values
 * the editor has since changed is dropped and the current form checked instead.
 */
export const ValidationWatcher = ({
  blockLabels,
  blocksMap,
  enabled,
  onIssues,
  schemaFields,
  sectionOrder,
}: {
  blockLabels: Record<string, string>
  blocksMap: BlocksMapLike
  enabled: boolean
  onIssues: (issues: ValidationIssue[]) => void
  schemaFields: FieldSchemaLike[]
  sectionOrder: string[]
}) => {
  const [fields] = useAllFormFields() as unknown as [ValidationFormState]
  const submitted = useFormSubmitted()
  const { dispatchFields, getFields, setSubmitted } = useForm()
  const { collectionSlug, docPermissions, getDocPreferences, globalSlug, id } = useDocumentInfo()
  const { getFormState } = useServerFunctions()

  const live = useMemo(
    () =>
      collectValidationIssues({
        blockLabels,
        blocksMap,
        fields,
        schema: schemaFields,
        sectionOrder,
      }),
    [blockLabels, blocksMap, fields, schemaFields, sectionOrder],
  )
  const [open, setOpen] = useState(false)
  const [held, setHeld] = useState<null | ValidationIssue[]>(null)
  const wasSubmitted = useRef(submitted)
  const shownRef = useRef<ValidationIssue[]>([])
  const checkSeq = useRef(0)
  const mergedRef = useRef<FormState>({})
  /** The values a failed check was sent; the next edit away from them checks again. */
  const failedValues = useRef<null | string>(null)
  /** The values the open list was last confirmed for, by a failed submit or a check. */
  const confirmedValues = useRef<null | string>(null)
  /**
   * What the list showed from the form before this render, to tell which entries a change took
   * away; null while it showed a held list, which a check's answer replaces with authority.
   */
  const lastShown = useRef<null | ValidationIssue[]>(null)

  const checkAgain = useLatestCallback(async (): Promise<void> => {
    const seq = ++checkSeq.current
    failedValues.current = null
    setSubmitted(true)
    const formState = copyForCheck(getFields())
    let checked: FormState | null = null
    try {
      const result = await getFormState({
        id,
        collectionSlug,
        docPermissions,
        docPreferences: await getDocPreferences(),
        formState,
        globalSlug,
        operation: 'update',
        renderAllFields: false,
        schemaPath: (collectionSlug ?? globalSlug)!,
        skipValidation: false,
      })
      checked = result && 'state' in result && result.state ? result.state : null
    } catch {
      checked = null
    }
    if (seq !== checkSeq.current) {
      return
    }
    const changedSince = valuesKey(copyForCheck(getFields())) !== valuesKey(formState)
    if (!checked) {
      if (changedSince) {
        // The edit that would retry came while the check was out
        void checkAgain()
      } else {
        failedValues.current = valuesKey(formState)
      }
      return
    }
    if (changedSince) {
      void checkAgain()
      return
    }
    dispatchFields({
      type: 'MERGE_SERVER_STATE',
      prevStateRef: mergedRef,
      serverState: validityOnly(checked, getFields()),
    })
    confirmedValues.current = valuesKey(formState)
    setHeld(null)
  })

  // A failed check is retried on the next edit, whether it was for a held list or for one that
  // never opened (a late check that cleared a publish's errors before the list drew)
  useEffect(() => {
    if (
      enabled &&
      failedValues.current !== null &&
      valuesKey(copyForCheck(fields as FormState)) !== failedValues.current
    ) {
      void checkAgain()
    }
  }, [checkAgain, enabled, fields])

  useEffect(() => {
    const was = wasSubmitted.current
    wasSubmitted.current = submitted
    const before = lastShown.current
    lastShown.current = held ? null : shownRef.current
    if (!enabled) {
      setOpen(false)
      setHeld(null)
      confirmedValues.current = null
      failedValues.current = null
      return
    }
    if (open && was && !submitted) {
      setHeld(shownRef.current)
      void checkAgain()
      return
    }
    // Payload's own check on change goes out with checking off until a submit fails. One sent just
    // before a publish can answer after it and mark every field valid, the publish's errors with
    // them. With no edit since, nothing was fixed: hold the list and ask the server.
    if (submitted && !held) {
      const lost = open
        ? (before ?? []).some((issue) => !live.some((entry) => entry.path === issue.path))
        : !was && live.length === 0
      if (
        lost &&
        (!open || valuesKey(copyForCheck(fields as FormState)) === confirmedValues.current)
      ) {
        if (open && before) {
          setHeld(before)
        }
        void checkAgain()
        return
      }
    }
    if (submitted && live.length > 0) {
      // The list as it stands is accepted for these values, so a late check that takes an entry
      // away with no edit since is checked again (one of two fixed, then the
      // other cleared)
      confirmedValues.current = valuesKey(copyForCheck(fields as FormState))
      setOpen(true)
    } else if (live.length === 0 && !held) {
      setOpen(false)
      confirmedValues.current = null
    }
  }, [checkAgain, enabled, fields, held, live, open, submitted])

  const shown = held ?? (open ? live : [])
  shownRef.current = shown
  const signature = shown.map((issue) => `${issue.path}\u0000${issueText(issue)}`).join('\u0001')
  const report = useLatestCallback(() => onIssues(shownRef.current))
  useEffect(() => {
    report()
  }, [report, signature])

  return null
}
