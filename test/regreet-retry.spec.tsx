// @vitest-environment jsdom
import type { AdminBridgeSession } from '../src/plugin/components/VisualEditorController/useAdminBridgeSession'

import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAdminBridgeSession } from '../src/plugin/components/VisualEditorController/useAdminBridgeSession'

/**
 * A regreet before the page's first ack was undone by the handshake's next retry,
 * which re-sent the hello from the start of the session and its old permissions.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const postMessage = vi.fn()
const iframe = {
  addEventListener: () => {},
  contentWindow: { postMessage },
  removeEventListener: () => {},
}

let canSave = true
let session: AdminBridgeSession | undefined

const Session = () => {
  const iframeRef = useRef(iframe as unknown as HTMLIFrameElement)
  session = useAdminBridgeSession({
    buildHello: () => ({
      docs: [],
      editMode: true,
      labels: {},
      permissions: { canPublish: canSave, canSave, fields: {} },
    }),
    enabled: true,
    iframeRef,
    loadedURL: 'http://localhost:3000/home',
    onMessage: () => {},
    onSessionStart: () => {},
  })
  return null
}

const lastHelloCanSave = (): boolean | undefined => {
  const hellos = postMessage.mock.calls
    .map(([message]) => message as { payload: { permissions: { canSave: boolean } }; type: string })
    .filter((message) => message.type === 'payload-visual-editor:hello')
  return hellos.at(-1)?.payload.permissions.canSave
}

describe('greeting the page again before it has answered', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    canSave = true
    postMessage.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a later retry of the handshake sends the new permissions, not the first ones', async () => {
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Session />))
    expect(lastHelloCanSave()).toBe(true)

    // The form turns read-only before the page has acked the first hello
    canSave = false
    await act(async () => session!.regreet())
    expect(lastHelloCanSave()).toBe(false)

    // No ack yet, so the handshake keeps retrying
    postMessage.mockClear()
    await act(async () => {
      vi.advanceTimersByTime(1_000)
    })
    expect(lastHelloCanSave(), 'the retry still says the page may save').toBe(false)

    await act(async () => root.unmount())
  })
})
