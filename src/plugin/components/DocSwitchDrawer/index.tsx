'use client'

import type { DefaultDocumentIDType } from 'payload'
import type { ReactNode } from 'react'

import { useEffect, useId, useRef, useState } from 'react'

import { LOG_PREFIX } from '../../../core/protocol'
import { useLatestCallback } from '../../hooks/useLatestCallback'
import { usePveTranslation } from '../../hooks/usePveTranslation'
import {
  Drawer,
  LoadingOverlay,
  toast,
  useDocumentDrawer,
  useModal,
  useServerFunctions,
} from '../../internal/payload-internals'
import { revealDrawerField } from '../../utils/drawerFocus'
import { Icon } from '../EditorChrome/Icon'
import { PveDocDrawerContext, PveShellContext } from '../VisualEditorScreen/shellContext'
import '../VisualEditorScreen/styles.css'

/** Shell context must not leak into drawer documents through the React tree. */
const DrawerScope = ({ children }: { children: ReactNode }) => (
  <PveShellContext.Provider value={null}>
    <PveDocDrawerContext.Provider value={true}>{children}</PveDocDrawerContext.Provider>
  </PveShellContext.Provider>
)

type CloseAware = {
  onClose: () => void
}

/** Calls onClose once the drawer transitions open → closed (any close path). */
const useCloseSignal = (isOpen: boolean, onClose: () => void): void => {
  const wasOpen = useRef(false)
  useEffect(() => {
    if (isOpen) {
      wasOpen.current = true
    } else if (wasOpen.current) {
      onClose()
    }
  }, [isOpen, onClose])
}

export type CollectionDocDrawerProps = CloseAware & {
  collectionSlug: string
  id: string
}

/**
 * Doc-switch target for collection documents: the stock
 * DocumentDrawer, opened on mount. Mount keyed by scope so each request gets a
 * fresh drawer.
 */
export const CollectionDocDrawer = ({ collectionSlug, id, onClose }: CollectionDocDrawerProps) => {
  // The id comes from a data-pve-scope attribute, so it is always a string, while the ID type is
  // whatever the project's generated types say (number on Postgres). Numeric ids go back to numbers
  // so the drawer's comparisons with saved documents hold; the type can't know which the project uses.
  const docId = (/^\d+$/.test(id) ? Number(id) : id) as unknown as DefaultDocumentIDType
  const [DocDrawer, , { isDrawerOpen, openDrawer }] = useDocumentDrawer({
    id: docId,
    collectionSlug,
  })

  useEffect(() => {
    openDrawer()
  }, [openDrawer])
  useCloseSignal(isDrawerOpen, onClose)

  return (
    <DrawerScope>
      <DocDrawer />
    </DrawerScope>
  )
}

export type GlobalDocDrawerProps = CloseAware & {
  /** What the way back is called, the document being edited: "Page" unless given ("Post"). */
  backLabel?: string
  /** In the full-screen view: the drawer takes the panel's place, beside the page. */
  inPanel?: boolean
  /** The field clicked on the page: opened (its rows expanded) and focused once the form renders. */
  focusPath?: string
  /**
   * Counts the requests for this drawer. A second click on the same field sends the same path, so
   * the counter is what makes it reveal and focus the field again.
   */
  focusRequest?: number
  globalSlug: string
  /** The global's name for the head ("Footer"); its slug when it has none. */
  title?: string
}

/**
 * Doc-switch target for globals. The stock DocumentDrawer is collection-only,
 * so this renders the same `render-document` server function output (drawer
 * flavor) inside a plain Drawer; `paramsOverride` routes it to the global.
 * In the full-screen view it takes the panel's place: "Page" goes back, the head names the
 * global and says it is on every page, and Payload's own Save sits beside it. A global has no
 * drafts, so Save puts it live at once.
 */
export const GlobalDocDrawer = ({
  backLabel,
  focusPath,
  focusRequest,
  globalSlug,
  inPanel = false,
  onClose,
  title = globalSlug,
}: GlobalDocDrawerProps) => {
  // A route refresh hands out a new renderDocument; fetching again would remount the form
  const { renderDocument: renderDocumentNow } = useServerFunctions()
  const renderDocument = useLatestCallback(renderDocumentNow)
  const { closeModal, isModalOpen, openModal } = useModal()
  const { t } = usePveTranslation()
  const uid = useId()
  const drawerSlug = `pve-doc-switch-${uid}`

  const [document, setDocument] = useState<null | ReactNode>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const closeModalRef = useRef(closeModal)
  closeModalRef.current = closeModal
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      // No docID: it would leak into the save-action URL (/globals/:slug/:id).
      // The global routes through paramsOverride; docID only keys preferences.
      let result: Awaited<ReturnType<typeof renderDocumentNow>> | undefined
      try {
        result = await renderDocument({
          collectionSlug: globalSlug,
          drawerSlug,
          overrideEntityVisibility: true,
          paramsOverride: { segments: ['globals', globalSlug] },
          redirectAfterDelete: false,
          redirectAfterDuplicate: false,
        } as unknown as Parameters<typeof renderDocumentNow>[0])
      } catch (error) {
        // A failed server function closes the drawer like an empty answer does
        console.error(`${LOG_PREFIX} Could not render the ${globalSlug} global in its drawer.`, error)
        result = undefined
      }
      if (!cancelled) {
        if (result?.Document) {
          setDocument(result.Document)
        } else {
          // Close the modal too: Payload would otherwise still count it open, which blocks undo
          // shortcuts and the popover's Escape
          closeModalRef.current(drawerSlug)
          onCloseRef.current()
          toast.error(tRef.current('pluginVisualEditor:openFailed'))
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [globalSlug, drawerSlug, renderDocument])

  useEffect(() => {
    openModal(drawerSlug)
  }, [openModal, drawerSlug])

  // The clicked field, once the document is in the drawer
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!document || !focusPath) {
      return
    }
    let active = true
    void revealDrawerField({
      path: focusPath,
      root: () => bodyRef.current,
      shouldContinue: () => active,
    })
    return () => {
      active = false
    }
  }, [document, focusPath, focusRequest])
  useCloseSignal(isModalOpen(drawerSlug), onClose)

  return (
    <DrawerScope>
      <Drawer
        className={inPanel ? 'pve-doc-drawer pve-doc-drawer--panel' : 'pve-doc-drawer'}
        Header={null}
        slug={drawerSlug}
      >
        <header className="pve-doc-drawer__head">
          <nav aria-label={t('pluginVisualEditor:panelCrumb')} className="pve-panel__crumb">
            <Icon name="back" size={14} />
            <button onClick={() => closeModal(drawerSlug)} type="button">
              {backLabel ?? t('pluginVisualEditor:page')}
            </button>
          </nav>
          <h2 className="pve-panel__title">
            <span>{title}</span>
          </h2>
          <p className="pve-panel__subtitle">{t('pluginVisualEditor:onEveryPage')}</p>
        </header>
        <div className="pve-doc-drawer__body" ref={bodyRef}>
          {document ?? <LoadingOverlay />}
        </div>
      </Drawer>
    </DrawerScope>
  )
}
