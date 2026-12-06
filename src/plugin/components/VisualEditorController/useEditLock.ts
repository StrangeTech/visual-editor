'use client'

import { deepCopyObjectSimpleWithoutReactComponents, formatAdminURL } from 'payload/shared'
import { useEffect, useMemo, useRef } from 'react'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { visualEditorRuntime } from '../../index'
import {
  useAuth,
  useConfig,
  useDocumentEvents,
  useDocumentInfo,
  useForm,
  useServerFunctions,
} from '../../internal/payload-internals'
import { isOnDocument, LOCKS_COLLECTION, releaseLockURL, sameUser } from '../../utils/editLock'
import { buildViewPath } from '../../utils/viewPath'

export type UseEditLockArgs = {
  /** The visual editor is on for this document's form: the full-screen view, or Live Preview. */
  active: boolean
  /** In the full-screen view, which fetches the document itself rather than through the route. */
  inShell: boolean
  /** The editor took over a page that was locked when the view rendered (full-screen view only). */
  onTookOver?: () => void
  /** This form was fetched again after this editor took the page over (full-screen view only). */
  tookOver?: boolean
}

/**
 * Payload's document lock for an editor working in the visual editor.
 *
 * Payload takes the lock from the edit form's change handler (form state with `returnLockStatus`),
 * but every save deletes the document's lock (`checkDocumentLockStatus` in its update operation),
 * and pages autosave every second. So the lock lasts until the next autosave, and a second editor
 * opening the page a moment later gets no notice. This hook keeps Payload's lock for the session:
 *
 * - Takes: unchanged, Payload's change handler takes it on the first edit.
 * - Keeps: after each save of this document, if this editor held the lock, it asks Payload for form
 *   state with `returnLockStatus` again, the same server path, which writes the lock again. If
 *   someone took over in between, Payload's answer names them and nothing here changes, so
 *   Payload's next change check shows its own "Editing taken over" notice, as in its edit view.
 * - Releases: when the page is hidden (a full page load, Exit, closing the tab), or the editor's
 *   form unmounts once the address has left the document, it deletes this editor's own lock.
 */
export const useEditLock = ({
  active,
  inShell,
  onTookOver,
  tookOver = false,
}: UseEditLockArgs): void => {
  const {
    id,
    collectionSlug,
    currentEditor,
    docConfig,
    docPermissions,
    documentLockState,
    getDocPreferences,
    globalSlug,
    isLocked: lockedAtRender,
  } = useDocumentInfo()
  const { user } = useAuth()
  const { config } = useConfig()
  const { getFormState } = useServerFunctions()
  const { getFields } = useForm()
  const { mostRecentUpdate } = useDocumentEvents()

  const slug = globalSlug ?? collectionSlug
  const lockingEnabled =
    Boolean(slug) &&
    docConfig?.lockDocuments !== false &&
    config.collections.some((collection) => collection.slug === LOCKS_COLLECTION)

  const activeRef = useRef(active)
  activeRef.current = active

  const holdsLock = useLatestCallback(
    (): boolean =>
      // Payload's own record of who holds the lock, set by its change handler and its take-over
      lockingEnabled && sameUser(documentLockState.current?.user, user),
  )

  const abortRef = useRef<AbortController | null>(null)
  const retake = useLatestCallback(async (): Promise<void> => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const docPreferences = await getDocPreferences()
      await getFormState({
        id,
        collectionSlug,
        docPermissions,
        docPreferences,
        // As Payload's form hands it to its own change handler: rendered components can't be sent
        formState: deepCopyObjectSimpleWithoutReactComponents(getFields(), { excludeFiles: true }),
        globalSlug,
        operation: 'update',
        renderAllFields: false,
        returnLockStatus: true,
        schemaPath: slug!,
        signal: controller.signal,
        skipValidation: true,
        updateLastEdited: true,
      })
    } catch {
      // Aborted by a newer save, or the request failed: Payload's next change check takes it again
    }
  })

  // A save of this form (autosave, save draft, publish) has just dropped the lock
  useEffect(() => {
    const update = mostRecentUpdate
    if (!update || !activeRef.current || !holdsLock()) {
      return
    }
    // Saves in a drawer (another document, or a header or footer global) never touch this lock
    if (
      update.drawerSlug ||
      update.entitySlug !== slug ||
      String(update.id ?? '') !== String(id ?? '')
    ) {
      return
    }
    void retake()
  }, [mostRecentUpdate, holdsLock, retake, slug, id])

  const release = useLatestCallback((): void => {
    if (!holdsLock() || user?.id == null || !slug) {
      return
    }
    const target = globalSlug ? { globalSlug } : { collectionSlug: collectionSlug!, id: id! }
    // One request, kept alive past the page's unload; filtered by user, so a lock another editor
    // took over stays theirs
    void fetch(releaseLockURL({ apiRoute: config.routes.api, target, userID: user.id }), {
      credentials: 'include',
      keepalive: true,
      method: 'DELETE',
    }).catch(() => {})
  })

  useEffect(() => {
    if (!active || !lockingEnabled) {
      return
    }
    const onPageHide = (): void => release()
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [active, lockingEnabled, release])

  // Where this document lives in the admin: leaving for one of these keeps the lock
  const adminRoute = config.routes.admin
  const viewPath = visualEditorRuntime(config.admin)?.view?.path
  const documentPaths = useMemo(() => {
    if (globalSlug) {
      return [
        formatAdminURL({ adminRoute, path: `/globals/${globalSlug}` }),
        ...(viewPath
          ? [formatAdminURL({ adminRoute, path: buildViewPath(viewPath, { globalSlug }) })]
          : []),
      ]
    }
    if (collectionSlug && id != null) {
      return [
        formatAdminURL({ adminRoute, path: `/collections/${collectionSlug}/${id}` }),
        ...(viewPath
          ? [formatAdminURL({ adminRoute, path: buildViewPath(viewPath, { collectionSlug, id }) })]
          : []),
      ]
    }
    return []
  }, [adminRoute, collectionSlug, globalSlug, id, viewPath])
  const documentPathsRef = useRef(documentPaths)
  documentPathsRef.current = documentPaths

  // Leaving inside the admin (Payload's own links) unmounts the form without a page load. The new
  // address is read after the navigation commits; a remount on the same document (a new locale, the
  // full-screen view fetching the document again) keeps the lock
  useEffect(
    () => () => {
      abortRef.current?.abort()
      if (!activeRef.current) {
        return
      }
      setTimeout(() => {
        if (!isOnDocument(window.location.pathname, documentPathsRef.current)) {
          release()
        }
      }, 0)
    },
    [release],
  )

  // Taking over a page that was locked when the full-screen view fetched it: Payload refreshes the
  // route so the server builds an editable form, but this view fetches the document itself,
  // so it has to fetch it again. That remounts Payload's edit view, which forgets who holds the
  // lock. The new form starts out knowing it is this editor, as Payload's own refresh keeps it.
  //
  // This runs once for the form this mount received, and only once the signed-in user is known:
  // without one there is nothing to compare, so it waits rather than skipping for good.
  const seededRef = useRef(false)
  useEffect(() => {
    if (seededRef.current || !user) {
      return
    }
    seededRef.current = true
    if (tookOver && lockingEnabled && !lockedAtRender) {
      documentLockState.current = {
        hasShownLockedModal: documentLockState.current?.hasShownLockedModal ?? false,
        isLocked: true,
        user,
      }
    }
  }, [documentLockState, lockedAtRender, lockingEnabled, tookOver, user])

  useEffect(() => {
    if (inShell && onTookOver && lockedAtRender && sameUser(currentEditor, user)) {
      onTookOver()
    }
  }, [currentEditor, inShell, lockedAtRender, onTookOver, user])
}
