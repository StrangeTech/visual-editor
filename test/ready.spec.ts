import type { PveMessage } from '../src/core'

import { SiteBridge } from '../src/core'
import { AdminBridge } from '../src/plugin/utils/adminBridge'
import { describe, expect, it, vi } from 'vitest'

/**
 * A soft navigation in the preview (a next/link click) remounts the SDK with no session
 * and fires no iframe `load`. The SDK says `ready` when it starts, and the admin answers with a
 * fresh hello, so the editor keeps working on the new page.
 */

const ADMIN_ORIGIN = 'http://admin.example.com'
const SITE_ORIGIN = 'http://site.example.com'

type Listener = (event: MessageEvent) => void

const createFrames = () => {
  const adminListeners = new Set<Listener>()
  const siteListeners = new Set<Listener>()
  const dispatch = (listeners: Set<Listener>, event: unknown) => {
    for (const listener of [...listeners]) listener(event as MessageEvent)
  }
  const api = (listeners: Set<Listener>) => ({
    addEventListener: (type: string, listener: Listener) => {
      if (type === 'message') listeners.add(listener)
    },
    removeEventListener: (_type: string, listener: Listener) => {
      listeners.delete(listener)
    },
  })

  const siteToAdmin: unknown[] = []
  const siteWindow = {
    ...api(siteListeners),
    location: { origin: SITE_ORIGIN },
    postMessage: (data: unknown, targetOrigin: string) => {
      if (targetOrigin === SITE_ORIGIN)
        dispatch(siteListeners, { data, origin: ADMIN_ORIGIN, source: adminWindow })
    },
  } as unknown as Window
  const adminWindow = {
    ...api(adminListeners),
    postMessage: (data: unknown, targetOrigin: string) => {
      siteToAdmin.push(data)
      if (targetOrigin === ADMIN_ORIGIN)
        dispatch(adminListeners, { data, origin: SITE_ORIGIN, source: siteWindow })
    },
  } as unknown as Window
  Object.assign(siteWindow, { parent: adminWindow })

  return {
    adminWindow,
    dispatchToAdmin: (event: { data: unknown; origin: string; source: unknown }) =>
      dispatch(adminListeners, event),
    siteToAdmin,
    siteWindow,
  }
}

const hello = {
  docs: [{ collection: 'pages', id: '1' }],
  editMode: false,
  labels: {},
  permissions: { canPublish: true, canSave: true, fields: {} },
}

describe('the SDK says ready when it starts', () => {
  it('posts ready to its parent, to the admin origin only', () => {
    const frames = createFrames()
    const post = vi.spyOn(frames.adminWindow, 'postMessage')
    new SiteBridge({ serverURL: ADMIN_ORIGIN, window: frames.siteWindow }).connect()
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payload-visual-editor:ready' }),
      ADMIN_ORIGIN,
    )
  })
})

describe('the admin restarts the session on ready', () => {
  it('answers ready from the preview frame only', () => {
    const frames = createFrames()
    const onReady = vi.fn()
    const admin = new AdminBridge({
      getTargetWindow: () => frames.siteWindow,
      onReady,
      targetOrigin: SITE_ORIGIN,
      window: frames.adminWindow,
    })
    const ready = { payload: null, sessionId: '', type: 'payload-visual-editor:ready', version: 1 }

    frames.dispatchToAdmin({ data: ready, origin: SITE_ORIGIN, source: {} })
    frames.dispatchToAdmin({
      data: ready,
      origin: 'http://evil.example.com',
      source: frames.siteWindow,
    })
    expect(onReady, 'ready from another window or origin is ignored').not.toHaveBeenCalled()

    frames.dispatchToAdmin({ data: ready, origin: SITE_ORIGIN, source: frames.siteWindow })
    expect(onReady).toHaveBeenCalledTimes(1)
    admin.destroy()
  })

  it('reaches a remounted SDK: after a soft navigation, edit-mode gets through', () => {
    const frames = createFrames()
    let admin: AdminBridge | null = null
    admin = new AdminBridge({
      getTargetWindow: () => frames.siteWindow,
      onReady: () => admin?.startSession(hello),
      retryIntervalMs: 100_000,
      targetOrigin: SITE_ORIGIN,
      window: frames.adminWindow,
    })

    // First page: the SDK starts, then the admin's own handshake (iframe load) connects it
    const first = new SiteBridge({ serverURL: ADMIN_ORIGIN, window: frames.siteWindow })
    const disconnectFirst = first.connect()
    admin.startSession(hello)
    expect(first.connected).toBe(true)

    // A next/link click: the old SDK unmounts and a new one mounts; no iframe load fires
    disconnectFirst()
    const second = new SiteBridge({ serverURL: ADMIN_ORIGIN, window: frames.siteWindow })
    const received: PveMessage[] = []
    second.onMessage((message) => received.push(message))
    second.connect()
    expect(second.connected, 'the ready brought a fresh hello').toBe(true)

    admin.send('edit-mode', { enabled: true })
    expect(received.map((message) => message.type)).toContain('payload-visual-editor:edit-mode')
    admin.destroy()
  })
})
