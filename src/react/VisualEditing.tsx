'use client'

import { initVisualEditing } from '../core'
import { useEffect } from 'react'

export type VisualEditingProps = {
  debug?: boolean
  /** Whether the page renders draft content, e.g. `draft={(await draftMode()).isEnabled}` from a server page. */
  draft?: boolean
  /**
   * The admin's address, for an admin on another origin. Leave it out when the admin and the site
   * are one app: the bridge then uses the page's own origin, read in the browser.
   */
  serverURL?: string
}

/**
 * Mounts the site SDK. Renders nothing; only activates inside an iframe
 * (the SDK additionally stays inert until the admin handshake).
 */
export const VisualEditing = ({ debug, draft, serverURL }: VisualEditingProps): null => {
  useEffect(() => {
    if (window.self === window.top) {
      return
    }
    return initVisualEditing({ debug, draft, serverURL })
  }, [debug, draft, serverURL])

  return null
}
