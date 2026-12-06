import { formatAdminURL } from 'payload/shared'

/** Payload's own collection of document locks (`payload/dist/locked-documents/config.js`). */
export const LOCKS_COLLECTION = 'payload-locked-documents'

type UserLike = { id?: number | string } | null | number | string | undefined

/** A user's id, whether Payload holds the user as a document or as its bare id. */
export const userIDOf = (user: UserLike): null | number | string =>
  user == null ? null : typeof user === 'object' ? (user.id ?? null) : user

export const sameUser = (a: UserLike, b: UserLike): boolean => {
  const left = userIDOf(a)
  const right = userIDOf(b)
  return left != null && right != null && String(left) === String(right)
}

export type LockTarget = { collectionSlug: string; id: number | string } | { globalSlug: string }

/**
 * Payload's REST address that deletes this user's own lock on one document, in one request, so it
 * still goes out with `keepalive` while the page unloads. Filtered by user, so a lock someone else
 * took over is never removed.
 */
export const releaseLockURL = ({
  apiRoute,
  target,
  userID,
}: {
  apiRoute: string
  target: LockTarget
  userID: number | string
}): string => {
  const params = new URLSearchParams()
  const conditions: [string, string][] =
    'globalSlug' in target
      ? [['globalSlug', target.globalSlug]]
      : [
          ['document.relationTo', target.collectionSlug],
          ['document.value', String(target.id)],
        ]
  conditions.push(['user.value', String(userID)])
  conditions.forEach(([field, value], index) =>
    params.set(`where[and][${index}][${field}][equals]`, value),
  )
  return `${formatAdminURL({ apiRoute, path: `/${LOCKS_COLLECTION}` })}?${params.toString()}`
}

/**
 * Whether an address is still this document in the admin (its edit view or a tab of it, or the
 * visual editor's view of it), so leaving one for the other keeps the lock, as Payload keeps it for
 * its own Versions and API tabs.
 */
export const isOnDocument = (pathname: string, documentPaths: string[]): boolean =>
  documentPaths.some((base) => pathname === base || pathname.startsWith(`${base}/`))
