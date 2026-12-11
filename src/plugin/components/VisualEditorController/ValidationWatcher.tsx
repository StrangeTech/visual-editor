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
import { sameValue } from '../../utils/sameValue'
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
 *
 * An entry whose error goes while its own value stays as it was may not be fixed, whatever else in
 * the form changed: the list keeps it and asks the server in the same way.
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
  /**
   * The open list as the form last marked it, with each field's value then, to tell an entry the
   * editor fixed from one that only lost its error. A check's answer empties it: its word is final.
   */
  const confirmed = useRef<{ issue: ValidationIssue; value: unknown }[]>([])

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
        // Nothing to hold: the next failed submit's errors must show
        setHeld((now) => (now?.length ? now : null))
      }
      return
    }
    if (changedSince) {
      void checkAgain()
      return
    }
    confirmed.current = []
    dispatchFields({
      type: 'MERGE_SERVER_STATE',
      prevStateRef: mergedRef,
      serverState: validityOnly(checked, getFields()),
    })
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

  // The form's new fields reach this component one render after `submitted` and its own state do
  // (use-context-selector hands them on after the commit). Until then the list stays as it is: read
  // against the old fields, a check's answer would empty it for a moment.
  const settled = fields === getFields()
  // Payload's own check on change goes out with checking off until a submit fails. One sent just
  // before a publish can answer after it and mark every field valid, the publish's errors with
  // them. On a busy machine it can land in one render with an edit to another field, so each entry
  // goes by its own field's value, never the whole form's.
  const lost = confirmed.current
    .filter(
      ({ issue, value }) =>
        !live.some((entry) => entry.path === issue.path) &&
        issue.path in fields &&
        sameValue(fields[issue.path]?.value, value),
    )
    .map(({ issue }) => issue)
  const shown = held ?? (open ? (settled ? [...live, ...lost] : shownRef.current) : [])

  useEffect(() => {
    if (!enabled) {
      wasSubmitted.current = submitted
      setOpen(false)
      setHeld(null)
      confirmed.current = []
      failedValues.current = null
      return
    }
    if (open && !submitted) {
      setHeld(shown)
      void checkAgain()
      return
    }
    if (!settled) {
      return
    }
    const was = wasSubmitted.current
    wasSubmitted.current = submitted
    if (held) {
      return
    }
    // A failed submit with no error to show may have lost them to that late check before the list
    // drew: open it empty, so a save that lands meanwhile asks again too
    if (lost.length > 0 || (submitted && !was && !open && live.length === 0)) {
      setOpen(true)
      setHeld(shown)
      void checkAgain()
      return
    }
    if (submitted && live.length > 0) {
      confirmed.current = live.map((issue) => ({ issue, value: fields[issue.path]?.value }))
      setOpen(true)
    } else if (live.length === 0) {
      setOpen(false)
      confirmed.current = []
    }
  }, [checkAgain, enabled, fields, held, live, open, settled, submitted])

  shownRef.current = shown
  const signature = shown.map((issue) => `${issue.path}\u0000${issueText(issue)}`).join('\u0001')
  const report = useLatestCallback(() => onIssues(shownRef.current))
  useEffect(() => {
    report()
  }, [report, signature])

  return null
}
