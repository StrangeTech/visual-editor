// @vitest-environment jsdom
import { act, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import { createPveMessage } from '../src/core'
import { useAdminBridgeSession } from '../src/plugin/components/VisualEditorController/useAdminBridgeSession'

/**
 * When the controller goes away (its error boundary caught a crash), the
 * page stayed in edit mode with nothing in the admin to answer it. The session's cleanup turns
 * edit mode off on the page.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const postMessage = vi.fn()
const iframe = {
  addEventListener: () => {},
  contentWindow: { postMessage },
  removeEventListener: () => {},
}

const Session = ({ onConnected }: { onConnected?: (connected: boolean) => void }) => {
  const iframeRef = useRef(iframe as unknown as HTMLIFrameElement)
  const { connected } = useAdminBridgeSession({
    buildHello: () => ({
      docs: [],
      editMode: true,
      labels: {},
      permissions: { canPublish: true, canSave: true, fields: {} },
    }),
    enabled: true,
    iframeRef,
    loadedURL: 'http://localhost:3000/home',
    onMessage: () => {},
    onSessionStart: () => {},
  })
  useEffect(() => onConnected?.(connected), [connected, onConnected])
  return null
}

describe('the admin session ending', () => {
  it('tells the page to leave edit mode', async () => {
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Session />))
    postMessage.mockClear()

    await act(async () => root.unmount())
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { enabled: false },
        type: 'payload-visual-editor:edit-mode',
      }),
      'http://localhost:3000',
    )
  })
})

/**
 * After a client navigation the page can answer the new hello before React has rendered. What the
 * admin sends once per session (the values automatic markup reads) waits for `connected` to go
 * false, so a page that answered that fast was never sent them and lost its section buttons.
 */
describe('a page that starts again and answers at once', () => {
  it('is disconnected before it is connected again', async () => {
    const seen: boolean[] = []
    const onConnected = (connected: boolean) => void seen.push(connected)
    const receive = (type: string, sessionId: string, payload: unknown) =>
      window.dispatchEvent(
        Object.assign(new Event('message'), {
          data: createPveMessage(type as 'hello-ack', sessionId, payload as never),
          origin: 'http://localhost:3000',
          source: iframe.contentWindow,
        }),
      )
    // The fastest page there is: it answers the hello as it is sent
    postMessage.mockImplementation((message: { sessionId: string; type: string }) => {
      if (message.type === 'payload-visual-editor:hello') {
        receive('hello-ack', message.sessionId, { draft: true, sdkVersion: '0.0.0' })
      }
    })

    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Session onConnected={onConnected} />))
    seen.length = 0
    await act(async () => void receive('ready', '', null))
    expect(seen).toEqual([false, true])
    postMessage.mockReset()
    await act(async () => root.unmount())
  })
})
