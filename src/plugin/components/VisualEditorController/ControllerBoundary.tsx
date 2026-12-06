'use client'

import type { ReactNode } from 'react'

import { EditorErrorBoundary } from '../EditorErrorBoundary/index'
import { usePveShell } from '../VisualEditorScreen/shellContext'

/**
 * The controller's error boundary. On a crash it renders nothing; in the full-screen view it
 * also shows Payload's own form, since the panel went with the crashed controller.
 */
export const ControllerBoundary = ({ children }: { children: ReactNode }) => {
  const shell = usePveShell()
  return <EditorErrorBoundary onError={() => shell?.showPayloadForm()}>{children}</EditorErrorBoundary>
}
