'use client'

import type { PveMessagePayloads, PveMessageType } from '../../../core'
import type { AutoBlockLike, AutoFieldLike } from '../../../core/auto/candidates'

import { useEffect, useMemo, useRef } from 'react'

import { useAllFormFields } from '../../internal/payload-internals'
import { autoValuesFromForm, createUploadResolver } from '../../utils/autoValues'

type Send = <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void

/** After a keystroke the page waits this long for the values, as it does for the field names. */
const VALUES_DELAY_MS = 150

/**
 * Sends the page what the edited document holds, for automatic markup: its text, rich text
 * and link labels, each upload's file URLs and each blocks field's rows. Upload values in the form
 * are ids, so each media document is read once through the REST API, as the signed-in editor.
 * Sent again when the form changes, and to each new page the preview loads.
 */
export const useAutoValues = ({
  apiURL,
  blocksMap,
  connected,
  enabled,
  fields,
  scope,
  send,
}: {
  /** The admin's REST API, `serverURL` plus `routes.api`. */
  apiURL: string
  blocksMap: Record<string, AutoBlockLike | undefined>
  connected: boolean
  /** Off for globals and for collections with `auto: false`. */
  enabled: boolean
  fields: AutoFieldLike[]
  scope: null | string
  send: Send
}): void => {
  const [form] = useAllFormFields() as unknown as [Record<string, unknown>]
  const lastSent = useRef('')

  const resolve = useMemo(
    () =>
      createUploadResolver(async (relationTo, id) => {
        const response = await fetch(
          `${apiURL}/${encodeURIComponent(relationTo)}/${encodeURIComponent(String(id))}?depth=0`,
          { credentials: 'include' },
        )
        if (!response.ok) {
          throw new Error(`${relationTo} ${id}: ${response.status}`)
        }
        return response.json()
      }),
    [apiURL],
  )

  // Each new page starts with no values
  useEffect(() => {
    if (!connected) {
      lastSent.current = ''
    }
  }, [connected])

  useEffect(() => {
    if (!enabled || !connected || !scope) {
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      const values = autoValuesFromForm({ blocksMap, fields, form })
      void resolve(values.uploads).then((images) => {
        if (cancelled) {
          return
        }
        const payload: PveMessagePayloads['auto-values'] = {
          images,
          rows: values.rows,
          scope,
          texts: values.texts,
        }
        const serialised = JSON.stringify(payload)
        if (serialised !== lastSent.current) {
          lastSent.current = serialised
          send('auto-values', payload)
        }
      })
    }, VALUES_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [blocksMap, connected, enabled, fields, form, resolve, scope, send])
}
