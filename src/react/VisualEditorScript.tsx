import { draftMode } from 'next/headers.js'

import { visualEditorOff } from '../killSwitch'

/** The plugin's endpoint for the page SDK, under Payload's default API route `/api`. */
export const VISUAL_EDITOR_SCRIPT_SRC = '/api/visual-editor/sdk.js'

export type VisualEditorScriptProps = {
  debug?: boolean
  /** The admin's address, for an admin on another origin. Leave it out when they are one app. */
  serverURL?: string
  /** Where the plugin serves the script. Change it only when Payload's `routes.api` isn't `/api`. */
  src?: string
}

/**
 * Loads the visual editor's page script in draft mode only. A server component for the
 * site's root layout: public pages get nothing, not even a client component, and the script
 * itself starts only inside the admin's Live Preview frame. `VISUAL_EDITOR=off` turns it off.
 */
export async function VisualEditorScript({
  debug,
  serverURL,
  src = VISUAL_EDITOR_SCRIPT_SRC,
}: VisualEditorScriptProps) {
  if (visualEditorOff({})) {
    return null
  }
  const { isEnabled } = await draftMode()
  if (!isEnabled) {
    return null
  }
  return (
    <script
      async
      data-debug={debug ? 'true' : undefined}
      data-server-url={serverURL}
      id="strangetech-visual-editor"
      src={src}
    />
  )
}
