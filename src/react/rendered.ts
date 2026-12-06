import { PVE_RENDERED_EVENT } from '../core/attrs'

/**
 * Tells the editor the page has just rendered the section at `path` from the editor's form, for a
 * page that renders on the client as the editor types. Call it after the section commits (in an
 * effect). Does nothing outside a browser.
 */
export function notifyRendered(path: string): void {
  if (typeof window === 'undefined') {
    return
  }
  window.dispatchEvent(new CustomEvent(PVE_RENDERED_EVENT, { detail: { path } }))
}
