'use client'

import { createContext, useContext } from 'react'

import type { VisualEditorToolbarOptions } from '../../index'

export type PveShellContextValue = {
  exitUrl: string
  /**
   * Fetches the document again after the editor took over a page that was locked when it was
   * fetched, so the server builds the editable form Payload's own route refresh would.
   */
  reloadAfterTakeOver?: () => void
  /** Shows Payload's own form beside the page: the panel's stand-in when the controller crashed. */
  showPayloadForm: () => void
  /** The document on screen was fetched again after a take-over: this editor holds its lock. */
  tookOver?: boolean
  toolbar: Required<VisualEditorToolbarOptions>
}

/** Present only inside the dedicated view — the controller adapts to the shell through it. */
export const PveShellContext = createContext<null | PveShellContextValue>(null)

export const usePveShell = (): null | PveShellContextValue => useContext(PveShellContext)

/**
 * Marks the subtree of a doc-switch drawer. The document rendered inside
 * carries its own controller instance (beforeDocumentControls renders in
 * drawers too) — it must stay quiet instead of acting like a second editor.
 */
export const PveDocDrawerContext = createContext(false)

export const usePveDocDrawer = (): boolean => useContext(PveDocDrawerContext)

