// @vitest-environment jsdom
import { createElement } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { initVisualEditing, PROTOCOL_VERSION, SiteBridge } from '../src/core'
import { VisualEditing } from '../src/react'

/**
 * The admin and the site are one Next app, so the admin's origin is the page's own. A server
 * component can't know that origin (on Vercel it resolves the production domain, not the preview
 * or www host the browser is on), so with no `serverURL` the bridge takes `window.location.origin`.
 */

const OTHER_ORIGIN = 'http://elsewhere.example.com'

const hello = (origin: string) =>
  new MessageEvent('message', {
    data: {
      payload: {
        docs: [{ collection: 'pages', id: 'abc' }],
        editMode: false,
        labels: {},
        permissions: { canPublish: true, canSave: true, fields: {} },
      },
      sessionId: 'session-1',
      type: 'payload-visual-editor:hello',
      version: PROTOCOL_VERSION,
    },
    origin,
    source: window.parent,
  })

describe('the site bridge’s admin origin', () => {
  let post: MockInstance<typeof window.postMessage>

  beforeEach(() => {
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  })

  afterEach(() => {
    post.mockRestore()
  })

  it('defaults to the page’s own origin when no serverURL is given', () => {
    const bridge = new SiteBridge({})
    const disconnect = bridge.connect()

    window.dispatchEvent(hello(OTHER_ORIGIN))
    expect(bridge.connected, 'a hello from another origin is ignored').toBe(false)

    window.dispatchEvent(hello(window.location.origin))
    expect(bridge.connected, 'a hello from the page’s origin connects').toBe(true)
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payload-visual-editor:hello-ack' }),
      window.location.origin,
    )
    disconnect()
  })

  it('uses an explicit serverURL over the page’s origin', () => {
    const bridge = new SiteBridge({ serverURL: `${OTHER_ORIGIN}/admin` })
    const disconnect = bridge.connect()

    window.dispatchEvent(hello(window.location.origin))
    expect(bridge.connected, 'the page’s own origin is not the admin here').toBe(false)

    window.dispatchEvent(hello(OTHER_ORIGIN))
    expect(bridge.connected).toBe(true)
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payload-visual-editor:hello-ack' }),
      OTHER_ORIGIN,
    )
    disconnect()
  })

  it('treats an empty serverURL as unset instead of throwing', () => {
    let bridge: SiteBridge | undefined
    expect(() => {
      bridge = new SiteBridge({ serverURL: '' })
    }).not.toThrow()
    const disconnect = bridge!.connect()
    window.dispatchEvent(hello(window.location.origin))
    expect(bridge!.connected).toBe(true)
    disconnect()

    let teardown: (() => void) | undefined
    expect(() => {
      teardown = initVisualEditing({ serverURL: '' })
    }).not.toThrow()
    teardown?.()
  })
})

describe('a serverURL that is not a URL', () => {
  it('leaves the SDK inert instead of throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    let teardown: (() => void) | undefined
    expect(() => {
      teardown = initVisualEditing({ serverURL: 'not a url' })
    }).not.toThrow()
    window.dispatchEvent(hello(window.location.origin))
    expect(post, 'nothing answers a hello').not.toHaveBeenCalled()
    expect(document.querySelector('[data-pve-overlay]')).toBeNull()
    expect(warn).toHaveBeenCalled()
    teardown?.()
    post.mockRestore()
    warn.mockRestore()
  })
})

describe('<VisualEditing /> with no serverURL', () => {
  let post: MockInstance<typeof window.postMessage>
  let top: MockInstance

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    // The SDK only starts inside a frame
    top = vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window)
  })

  afterEach(() => {
    post.mockRestore()
    top.mockRestore()
  })

  it('answers the admin on the page’s own origin', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(VisualEditing, { draft: true }))
    })

    window.dispatchEvent(hello(OTHER_ORIGIN))
    expect(post).not.toHaveBeenCalled()

    window.dispatchEvent(hello(window.location.origin))
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'payload-visual-editor:hello-ack' }),
      window.location.origin,
    )

    await act(async () => root.unmount())
    container.remove()
  })
})
