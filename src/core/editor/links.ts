/** What following a link needs from the page's window. Tests pass a stand-in. */
export type LinkWindow = {
  location: Pick<Location, 'assign' | 'origin'>
  open: (url: string, target: string, features: string) => unknown
}

/**
 * Elements whose click can navigate, submit or run the page's own behaviour. In edit mode a
 * plain click on one never reaches the page.
 */
const PAGE_CONTROL =
  'a[href], area[href], button, input[type="submit"], input[type="image"], [role="button"], [role="link"]'

export const isPageControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(PAGE_CONTROL) !== null

/** The link a click landed on, HTML or SVG. */
export const linkFromTarget = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest('a[href], area[href]') : null

/**
 * Follows a link the way an Alt+click in edit mode should: a same-origin address loads in this
 * frame, so the preview moves and the editor reconnects on the new page; an external one opens in
 * a new tab, since most sites refuse to be framed and leaving would end the editing session.
 * Returns false for anything that isn't http(s) (mailto:, tel:), which the browser handles.
 */
export const followLink = (link: Element, win: LinkWindow): boolean => {
  const href = link.getAttribute('href')
  if (href === null) {
    return false
  }
  let url: URL
  try {
    url = new URL(href, link.ownerDocument.baseURI)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false
  }
  if (url.origin === win.location.origin) {
    win.location.assign(url.href)
  } else {
    win.open(url.href, '_blank', 'noopener,noreferrer')
  }
  return true
}
