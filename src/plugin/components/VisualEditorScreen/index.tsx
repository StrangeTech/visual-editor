'use client'

import type { VisibleEntities } from 'payload'
import type { ReactNode } from 'react'

import { formatAdminURL } from 'payload/shared'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { LOG_PREFIX } from '../../../core/protocol'
import { useLatestCallback } from '../../hooks/useLatestCallback'
import { usePveTranslation } from '../../hooks/usePveTranslation'
import { visualEditorRuntime } from '../../index'
import {
  ActionsProvider,
  BulkUploadProvider,
  EntityVisibilityProvider,
  LoadingOverlay,
  useConfig,
  useLocale,
  useServerFunctions,
} from '../../internal/payload-internals'
import { EditorErrorBoundary } from '../EditorErrorBoundary/index'
import { PveShellContext } from './shellContext'
import './styles.css'
import './fields.css'

export type VisualEditorScreenProps = {
  collectionSlug?: string
  docID?: string
  globalSlug?: string
  visibleEntities?: VisibleEntities
}

/**
 * Client shell of the dedicated view: fetches the stock document
 * edit view through the `render-document` server function (the DocumentDrawer
 * pattern — no `drawerSlug`, so the result includes DocumentControls and the
 * LivePreviewWindow) and hosts it full-viewport. The injected controller
 * detects the shell via PveShellContext and turns the controls bar into the
 * editor toolbar.
 */
export const VisualEditorScreen = ({
  collectionSlug,
  docID,
  globalSlug,
  visibleEntities,
}: VisualEditorScreenProps) => {
  // Payload hands out a new renderDocument after a route refresh (the lock dialog's "View
  // read-only" refreshes the route). Fetching the document again would remount the edit view and
  // drop the editor's choice, so only a change of document or locale fetches it again, or a
  // take-over (reloadAfterTakeOver).
  const { renderDocument: renderDocumentNow } = useServerFunctions()
  const renderDocument = useLatestCallback(renderDocumentNow)
  const { config } = useConfig()
  const { t } = usePveTranslation()
  const locale = useLocale()

  const [document, setDocument] = useState<null | ReactNode>(null)
  const [failed, setFailed] = useState(false)
  // Payload's form is hidden behind the panel; shown only if the controller, and so the panel, crashed
  const [formShown, setFormShown] = useState(false)
  const showPayloadForm = useCallback(() => setFormShown(true), [])
  // Set to fetch the document again: taking over a locked page needs the editable form the server
  // builds for its new holder. It names the document it was for, so another document this
  // view goes on to show never reads as taken over
  const documentKey = globalSlug ? `globals/${globalSlug}` : `${collectionSlug}/${docID}`
  const [takeOver, setTakeOver] = useState<null | { count: number; documentKey: string }>(null)
  const reloadAfterTakeOver = useCallback(
    () => setTakeOver((previous) => ({ count: (previous?.count ?? 0) + 1, documentKey })),
    [documentKey],
  )
  const takeOverCount = takeOver?.count ?? 0
  const tookOver = takeOver?.documentKey === documentKey

  const runtime = visualEditorRuntime(config.admin)
  const { breakpoint = true, exit = true, locale: localeControl = true } = runtime?.toolbar ?? {}
  const adminRoute = config.routes.admin

  const exitUrl = formatAdminURL({
    adminRoute,
    path: globalSlug ? `/globals/${globalSlug}` : `/collections/${collectionSlug}/${docID}`,
  })

  const localeCode = locale?.code

  useEffect(() => {
    let cancelled = false
    setDocument(null)
    setFailed(false)
    // A crash took the last document's panel; the next document brings its own
    setFormShown(false)
    const load = async () => {
      // Globals get no docID — it would leak into the save-action URL
      // (/globals/:slug/:id); paramsOverride routes them instead
      let result: Awaited<ReturnType<typeof renderDocumentNow>> | undefined
      try {
        result = await renderDocument({
          collectionSlug: globalSlug ?? collectionSlug!,
          overrideEntityVisibility: true,
          redirectAfterDelete: false,
          redirectAfterDuplicate: false,
          ...(globalSlug ? { paramsOverride: { segments: ['globals', globalSlug] } } : { docID: docID! }),
        } as Parameters<typeof renderDocumentNow>[0])
      } catch (error) {
        // A failed server function shows the failed state below, never a loader for good
        console.error(`${LOG_PREFIX} Could not render the document for the visual editor.`, error)
        result = undefined
      }
      if (cancelled) {
        return
      }
      if (result?.Document) {
        setDocument(result.Document)
      } else {
        setFailed(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [collectionSlug, docID, globalSlug, localeCode, renderDocument, takeOverCount])

  const shellValue = useMemo(
    () => ({
      exitUrl,
      reloadAfterTakeOver,
      showPayloadForm,
      toolbar: { breakpoint, exit, locale: localeControl },
      tookOver,
    }),
    [exitUrl, reloadAfterTakeOver, showPayloadForm, breakpoint, exit, localeControl, tookOver],
  )

  const loadFailed = (
    <div className="pve-shell__error">
      <p>{t('pluginVisualEditor:loadFailed')}</p>
      <a href={exitUrl}>{t('pluginVisualEditor:openStandardView')}</a>
    </div>
  )

  const classes = [
    'pve-shell',
    formShown && 'pve-shell--form-shown',
    !breakpoint && 'pve-shell--no-preview-toolbar',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes}>
      {/* The bare route skips DefaultTemplate — replicate its provider stack
          so the rendered edit view finds the contexts it expects */}
      <EntityVisibilityProvider visibleEntities={visibleEntities}>
        <BulkUploadProvider drawerSlugPrefix={globalSlug ?? collectionSlug}>
          <ActionsProvider>
            <PveShellContext.Provider value={shellValue}>
              {/* The controller has its own boundary; this one catches the rest of the view and
                  offers the stock edit view instead of a blank page */}
              <EditorErrorBoundary fallback={loadFailed}>
                {failed ? loadFailed : (document ?? <LoadingOverlay />)}
              </EditorErrorBoundary>
            </PveShellContext.Provider>
          </ActionsProvider>
        </BulkUploadProvider>
      </EntityVisibilityProvider>
    </div>
  )
}
