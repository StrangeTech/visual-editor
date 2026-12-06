'use client'

import type { RefObject } from 'react'

import { useCallback, useEffect, useRef, useState } from 'react'

/** After the frame says it has loaded, how long the page has to connect before it counts as failed. */
export const CONNECT_AFTER_LOAD_MS = 10_000
/** How long a page that never finishes loading may take before it counts as failed. */
export const NEVER_LOADS_MS = 45_000

export type PageLoadState = 'error' | 'loading' | null

/**
 * Whether the page in the frame is on its way, failed, or there. Before the page first
 * connects it is loading; if the frame loads and the page still hasn't connected after
 * `CONNECT_AFTER_LOAD_MS` (an error page, a server error), or nothing loads within
 * `NEVER_LOADS_MS`, it failed. A page that connected once and reconnects (a soft navigation, a
 * refresh after a save) never shows as loading again. `retry` loads the frame again.
 */
export const usePageLoad = ({
  connected,
  enabled,
  iframeRef,
  loadedURL,
}: {
  connected: boolean
  enabled: boolean
  iframeRef: RefObject<HTMLIFrameElement | null>
  loadedURL: null | string | undefined
}) => {
  const [failed, setFailed] = useState(false)
  const [everConnected, setEverConnected] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const connectedRef = useRef(connected)
  connectedRef.current = connected

  useEffect(() => {
    if (connected) {
      setEverConnected(true)
      setFailed(false)
    }
  }, [connected])

  // A new address is a new page: it loads from the start
  useEffect(() => {
    setEverConnected(false)
    setFailed(false)
  }, [loadedURL])

  useEffect(() => {
    const iframe = iframeRef.current
    if (!enabled || !iframe || !loadedURL) {
      return
    }
    let afterLoad: null | ReturnType<typeof setTimeout> = null
    const fail = (): void => {
      if (!connectedRef.current) {
        setFailed(true)
      }
    }
    const onLoad = (): void => {
      if (afterLoad !== null) {
        clearTimeout(afterLoad)
      }
      afterLoad = setTimeout(fail, CONNECT_AFTER_LOAD_MS)
    }
    const never = everConnected ? null : setTimeout(fail, NEVER_LOADS_MS)
    iframe.addEventListener('load', onLoad)
    // A frame of the admin's own origin that finished loading before this listened
    try {
      if (iframe.contentDocument?.readyState === 'complete' && iframe.contentWindow?.location.href !== 'about:blank') {
        onLoad()
      }
    } catch {
      // Another origin's frame: its load event is the only word
    }
    return () => {
      iframe.removeEventListener('load', onLoad)
      if (afterLoad !== null) {
        clearTimeout(afterLoad)
      }
      if (never !== null) {
        clearTimeout(never)
      }
    }
  }, [attempt, enabled, everConnected, iframeRef, loadedURL])

  const retry = useCallback(() => {
    const iframe = iframeRef.current
    if (!iframe || !loadedURL) {
      return
    }
    setFailed(false)
    setEverConnected(false)
    setAttempt((count) => count + 1)
    // Setting the address again loads it again, even when it is the same one
    iframe.src = new URL(loadedURL, window.location.href).toString()
  }, [iframeRef, loadedURL])

  const state: PageLoadState = !enabled || connected ? null : failed ? 'error' : everConnected ? null : 'loading'
  return { retry, state }
}
