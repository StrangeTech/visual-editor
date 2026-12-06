/*
 * The page SDK as one script, for sites that load it with <VisualEditorScript />. The build
 * bundles this file with esbuild into dist/sdk/script.js. Same as <VisualEditing draft />: it
 * starts only inside a frame, and stays inert until the admin's hello.
 */
import { initVisualEditing } from '../core'

const script = document.currentScript as HTMLScriptElement | null

if (window.self !== window.top) {
  initVisualEditing({
    debug: script?.dataset.debug === 'true',
    draft: true,
    serverURL: script?.dataset.serverUrl || undefined,
  })
}
