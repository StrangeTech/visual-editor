import type { Page as BrowserPage, Request } from '@playwright/test'

/**
 * WebKit reports a request cancelled by a navigation as an error, where Chromium says nothing: a
 * fetch the next page cut off rejects with "Load failed" (uncaught, or logged by Next's router), and
 * WebKit logs one it cut off (the admin bar's `/api/users/me`, Next's dev overlay, a production
 * build's link prefetches) as an access control failure. Only these exact texts, only in WebKit,
 * and only around a navigation: "Load failed" is also what WebKit says for any fetch that fails,
 * and one that fails with no navigation near it is a real error.
 */
const WEBKIT_CANCELLED = [
  /^Load failed$/,
  /^Failed to fetch RSC payload for \S+\. Falling back to browser navigation\. TypeError: Load failed$/,
  /(\/__nextjs_original-stack-frames|\/api\/users\/me) due to access control checks\.$/,
  // Next's link prefetches in a production build, cut off by the next goto
  /\?_rsc=[\w-]+ due to access control checks\.$/,
]

/**
 * How near a navigation a cancelled request is reported: WebKit cuts requests off when the next
 * document commits, and reports them as the old one goes, just before or after the navigation's
 * own events reach the test.
 */
export const NAVIGATION_WINDOW_MS = 2_000

/**
 * WebKit raises the spec's ResizeObserver loop notice when Payload's collapsible height animation
 * resizes a nested collapsible; the deferred notification arrives the next frame, so nothing is lost.
 */
const WEBKIT_NOTICES = [/^ResizeObserver loop completed with undelivered notifications\.$/]

/** Console errors and uncaught page errors, collected for an assertion at the end of a test. */
export function collectErrors(page: BrowserPage): string[] {
  const errors: string[] = []
  const webkit = page.context().browser()?.browserType().name() === 'webkit'

  // Navigations in any frame of the page, the preview included: one on its way, and when the last
  // one moved. A cancellation text reported shortly before a navigation is withdrawn when it starts.
  const navigating = new Set<Request>()
  let lastNavigation = -Infinity
  let cancelled: { at: number; entry: string }[] = []
  const navigated = () => {
    lastNavigation = Date.now()
    for (const { at, entry } of cancelled) {
      const index = lastNavigation - at <= NAVIGATION_WINDOW_MS ? errors.lastIndexOf(entry) : -1
      if (index >= 0) errors.splice(index, 1)
    }
    cancelled = []
  }
  page.on('request', (request) => {
    if (!request.isNavigationRequest()) return
    navigating.add(request)
    navigated()
  })
  const settled = (request: Request) => {
    if (navigating.delete(request)) navigated()
  }
  page.on('requestfinished', settled)
  page.on('requestfailed', settled)
  page.on('framenavigated', navigated)

  const report = (text: string) => {
    if (webkit && WEBKIT_NOTICES.some((pattern) => pattern.test(text))) return
    const entry = `${page.url()}: ${text}`
    if (webkit && WEBKIT_CANCELLED.some((pattern) => pattern.test(text))) {
      const now = Date.now()
      if (navigating.size > 0 || now - lastNavigation <= NAVIGATION_WINDOW_MS) return
      cancelled.push({ at: now, entry })
    }
    errors.push(entry)
  }
  page.on('console', (message) => {
    if (message.type() === 'error') report(message.text())
  })
  page.on('pageerror', (error) => report(error.message))
  return errors
}
