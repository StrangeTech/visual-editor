import type { PveMessage, PveMessagePayloads, PveMessageType } from './protocol'

import { createPveMessage, hasCompatibleVersion, isPveMessage, LOG_PREFIX, SDK_VERSION } from './protocol'

export type SiteBridgeOptions = {
  /** Whether the page is rendering draft content; reported in hello-ack so the admin can warn. */
  draft?: boolean
  /**
   * The admin's address. Unset or empty, the page's own origin: the admin and the site are one
   * Next app. Pass it only when the admin is served from another origin.
   */
  serverURL?: string
  window?: Window
}

/** The origin the admin is on: `serverURL`'s, or the page's own. Throws when it isn't a URL. */
export const adminOriginOf = (serverURL: string | undefined, win: Window): string =>
  serverURL ? new URL(serverURL).origin : win.location.origin

export type PveMessageHandler = (message: PveMessage) => void

/**
 * Site-side half of the editor channel. Inert until a valid `hello` arrives
 * from the configured admin origin; all outgoing messages carry the session id
 * from that handshake and an explicit targetOrigin (never '*').
 */
export class SiteBridge {
  readOnly = false

  private readonly adminOrigin: string
  private readonly draft: boolean | undefined
  private readonly handlers = new Set<PveMessageHandler>()
  private sessionId: null | string = null
  private readonly win: Window

  constructor(options: SiteBridgeOptions) {
    this.win = options.window ?? window
    this.adminOrigin = adminOriginOf(options.serverURL, this.win)
    this.draft = options.draft
  }

  get connected(): boolean {
    return this.sessionId !== null
  }

  connect(): () => void {
    const listener = (event: MessageEvent): void => this.handleEvent(event)
    this.win.addEventListener('message', listener)
    // Ask for a hello: the admin only starts one on its own at mount and on the frame's `load`
    if (this.win.parent && this.win.parent !== this.win) {
      this.win.parent.postMessage(createPveMessage('ready', '', null), this.adminOrigin)
    }
    return () => {
      this.win.removeEventListener('message', listener)
      this.sessionId = null
    }
  }

  onMessage(handler: PveMessageHandler): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  send<T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]): void {
    if (!this.sessionId) {
      return
    }
    this.win.parent.postMessage(createPveMessage(type, this.sessionId, payload), this.adminOrigin)
  }

  private handleEvent(event: MessageEvent): void {
    // Origin alone lets any admin-origin window (another tab, a popup) drive the editor; only the
    // frame that embeds this page may
    if (
      event.origin !== this.adminOrigin ||
      event.source !== this.win.parent ||
      !isPveMessage(event.data)
    ) {
      return
    }
    const message = event.data

    if (message.type === 'payload-visual-editor:hello') {
      this.sessionId = message.sessionId
      this.readOnly = !hasCompatibleVersion(message)
      if (this.readOnly) {
        console.warn(
          `${LOG_PREFIX} Protocol version mismatch (admin sent v${message.version}) — falling back to read-only overlay. Align plugin and SDK versions.`,
        )
      }
      this.send('hello-ack', { draft: this.draft, sdkVersion: SDK_VERSION })
    } else if (!this.sessionId || message.sessionId !== this.sessionId) {
      return
    }

    for (const handler of this.handlers) {
      handler(message)
    }
  }
}
