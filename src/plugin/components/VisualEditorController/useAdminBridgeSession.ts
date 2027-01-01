import type { PveMessage, PveMessagePayloads, PveMessageType } from '../../../core'
import type { RefObject } from 'react'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { LOG_PREFIX } from '../../../core/protocol'
import { useLatestCallback } from '../../hooks/useLatestCallback'
import { AdminBridge } from '../../utils/adminBridge'

export type AdminBridgeSessionOptions = {
  /** Read at every session start, so the hello reflects current state. */
  buildHello: () => PveMessagePayloads['hello']
  debug?: boolean
  enabled: boolean
  iframeRef: RefObject<HTMLIFrameElement | null>
  /** The previewed URL; its origin is the only one the bridge talks to. */
  loadedURL: null | string | undefined
  /** Every inbound message except `hello-ack`, which the session handles. */
  onMessage: (message: PveMessage) => void
  /** Runs before each handshake (first one and every iframe reload). */
  onSessionStart: () => void
}

export type AdminBridgeSession = {
  connected: boolean
  /**
   * Greets the page again in the same session, e.g. when what the editor may do has changed. Not
   * a new session: a message the page sent a moment before (a click) still counts.
   */
  regreet: () => void
  /** The SDK reported `draft: false` in its hello-ack. */
  previewIsPublished: boolean
  /** No-op while there is no session. */
  send: <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void
}

/**
 * Admin half of the editor channel: one bridge per preview origin, a fresh
 * handshake per iframe load, and the connection state that handshake yields.
 */
export const useAdminBridgeSession = ({
  buildHello,
  debug,
  enabled,
  iframeRef,
  loadedURL,
  onMessage,
  onSessionStart,
}: AdminBridgeSessionOptions): AdminBridgeSession => {
  const [connected, setConnected] = useState(false)
  const [previewIsPublished, setPreviewIsPublished] = useState(false)
  const [restarts, setRestarts] = useState(0)
  const bridgeRef = useRef<AdminBridge | null>(null)
  const hello = useLatestCallback(buildHello)
  const handleMessage = useLatestCallback(onMessage)
  const sessionStart = useLatestCallback(onSessionStart)

  const startSession = useLatestCallback((): void => {
    setConnected(false)
    setPreviewIsPublished(false)
    sessionStart()
    bridgeRef.current?.startSession(hello())
  })

  const targetOrigin = useMemo(() => {
    if (!loadedURL) {
      return null
    }
    try {
      return new URL(loadedURL, window.location.href).origin
    } catch {
      return null
    }
  }, [loadedURL])

  useEffect(() => {
    if (!enabled || !targetOrigin) {
      return
    }
    const iframe = iframeRef.current
    const bridge: AdminBridge = new AdminBridge({
      getTargetWindow: () => iframeRef.current?.contentWindow,
      // A soft navigation in the preview remounts the SDK without a `load`
      onReady: () => restartSession(),
      targetOrigin,
    })
    bridgeRef.current = bridge

    const offMessage = bridge.onMessage((message) => {
      if (debug) {
        console.debug(`${LOG_PREFIX} admin ←`, message.type, message.payload)
      }
      if (message.type === 'payload-visual-editor:hello-ack') {
        setConnected(true)
        setPreviewIsPublished(message.payload.draft === false)
        return
      }
      handleMessage(message)
    })

    const restartSession = (): void => {
      setConnected(false)
      setRestarts((count) => count + 1)
    }
    startSession()
    iframe?.addEventListener('load', restartSession)

    return () => {
      iframe?.removeEventListener('load', restartSession)
      // Leave the page out of edit mode: nothing here answers it once this unmounts (a crash
      // caught by the controller's boundary, or the preview closing)
      bridge.send('edit-mode', { enabled: false })
      offMessage()
      bridge.destroy()
      bridgeRef.current = null
      setConnected(false)
    }
  }, [debug, enabled, handleMessage, iframeRef, loadedURL, startSession, targetOrigin])

  // The hello goes out once the disconnect has rendered. The page can answer before the next render,
  // and then `connected` never went false: what is sent once per session missed the new page.
  useEffect(() => {
    if (restarts > 0) {
      startSession()
    }
  }, [restarts, startSession])

  const send = useCallback(<T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]): void => {
    bridgeRef.current?.send(type, payload)
  }, [])

  const regreet = useCallback(() => {
    bridgeRef.current?.regreet(hello())
  }, [hello])

  return { connected, previewIsPublished, regreet, send }
}
