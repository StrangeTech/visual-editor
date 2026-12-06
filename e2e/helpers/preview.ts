import { expect, type FrameLocator, type Page as BrowserPage } from '@playwright/test'

/** Playwright's own waits inside the preview frame can hang, so actions fail fast. */
export const ACTION_TIMEOUT = 15_000

/** The visual editor's full-screen view of a page. */
export const fullScreenURL = (base: string, id: number | string) =>
  `${base}/admin/visual-editor/pages/${id}`

/** A value with every row `id` removed, so it can be saved as new rows. */
export function stripIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripIds) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'id')
        .map(([key, inner]) => [key, stripIds(inner)]),
    ) as T
  }
  return value
}

export const previewFrame = (page: BrowserPage): FrameLocator =>
  page.frameLocator('iframe#live-preview-iframe')

/**
 * The centre-ish point of the first element matching `selector` in the preview, in page
 * coordinates, after scrolling it into view inside the frame.
 */
export async function pointIn(
  frame: FrameLocator,
  selector: string,
): Promise<{ x: number; y: number }> {
  const target = frame.locator(selector).first()
  await expect(target, `${selector} is on the previewed page`).toBeAttached({ timeout: 60_000 })
  // Instant: the site scrolls smoothly, and WebKit animates that scroll, so a box read straight after
  // a smooth scroll is where the element was on the way
  await target.evaluate(
    (el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
    null,
    { timeout: ACTION_TIMEOUT },
  )
  const box = await target.boundingBox({ timeout: ACTION_TIMEOUT })
  if (!box) throw new Error(`${selector} has no box in the preview: it is not rendered`)
  return { x: box.x + Math.min(20, box.width / 2), y: box.y + Math.min(20, box.height / 2) }
}
