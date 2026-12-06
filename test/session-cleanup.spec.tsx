// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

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

const Session = () => {
  const iframeRef = useRef(iframe as unknown as HTMLIFrameElement)
  useAdminBridgeSession({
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
