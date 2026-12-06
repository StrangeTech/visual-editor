/**
 * The admin's half of automatic markup, without React: the form's values as the document
 * they hold, and each upload's file URLs, reading each media document once.
 */
import * as payloadShared from 'payload/shared'

import type { PveAutoImage } from '../../core'
import type {
  AutoBlockLike,
  AutoDocValues,
  AutoFieldLike,
  AutoUpload,
} from '../../core/auto/candidates'

import { autoValuesFromData, mediaUrls, uploadRef } from '../../core/auto/candidates'

/**
 * The form state without fields whose condition is false, and without anything under them. The
 * admin's fields carry no `admin.condition` (Payload keeps it on the server), so the form state's
 * `passesCondition` is where the admin says a field isn't shown.
 */
const shownFormState = (form: Record<string, unknown>): Record<string, unknown> => {
  const failing = Object.keys(form).filter(
    (path) => (form[path] as { passesCondition?: boolean } | undefined)?.passesCondition === false,
  )
  if (failing.length === 0) return form
  return Object.fromEntries(
    Object.entries(form).filter(
      ([path]) => !failing.some((hidden) => path === hidden || path.startsWith(`${hidden}.`)),
    ),
  )
}

/**
 * Payload's form state as plain values, nested. Payload 4 replaced reduceFieldsToValues with
 * getDataFromFormState, which also reads list and block row counts its own way: use whichever
 * this site's Payload has. A namespace import, so a bundler doesn't refuse the missing name.
 */
type ToValues = (form: unknown, unflatten: boolean) => Record<string, unknown>
const formValues = (form: Record<string, unknown>): Record<string, unknown> => {
  const shared = payloadShared as unknown as {
    getDataFromFormState?: ToValues
    reduceFieldsToValues?: ToValues
  }
  return (shared.getDataFromFormState ?? shared.reduceFieldsToValues)!(form, true)
}

/** Payload's flat form state, read as the document it holds, then walked as `check` walks a draft. */
export function autoValuesFromForm({
  blocksMap,
  fields,
  form,
}: {
  blocksMap?: Record<string, AutoBlockLike | undefined>
  fields: AutoFieldLike[]
  form: Record<string, unknown>
}): AutoDocValues {
  return autoValuesFromData({
    blocksMap,
    data: formValues(shownFormState(form)),
    fields,
  })
}

/**
 * Turns uploads into their file URLs. A media document is read once, by `fetchDoc`, however many
 * uploads show it and however often the form changes; one that fails to load is tried again on
 * the next call.
 */
export function createUploadResolver(
  fetchDoc: (relationTo: string, id: number | string) => Promise<unknown>,
): (uploads: AutoUpload[]) => Promise<PveAutoImage[]> {
  const cache = new Map<string, Promise<string[]>>()
  const urlsOf = (relationTo: string, id: number | string): Promise<string[]> => {
    const key = `${relationTo}:${id}`
    let found = cache.get(key)
    if (!found) {
      found = fetchDoc(relationTo, id).then(mediaUrls, () => {
        cache.delete(key)
        return []
      })
      cache.set(key, found)
    }
    return found
  }
  return async (uploads) => {
    const images = await Promise.all(
      uploads.map(async ({ path, relationTo, value }) => {
        const ref = uploadRef(value)
        const urls = !ref
          ? []
          : 'doc' in ref
            ? mediaUrls(ref.doc)
            : await urlsOf(relationTo, ref.id)
        return { path, urls }
      }),
    )
    return images.filter((image) => image.urls.length > 0)
  }
}
