import { expect, type FrameLocator, type Locator, type Page as BrowserPage } from '@playwright/test'

import { fullScreenURL, previewFrame } from './preview'

export const panel = (page: BrowserPage): Locator => page.locator('[data-pve-panel]')
export const panelEntry = (page: BrowserPage, path: string): Locator =>
  page.locator(`[data-pve-panel-entry="${path}"]`)
export const panelLevel = (
  page: BrowserPage,
  kind: 'page' | 'row' | 'section' | 'settings',
): Locator => page.locator(`[data-pve-panel-level="${kind}"]`)
/** The way back up a level: the last part of the crumb. */
export const panelBack = (page: BrowserPage): Locator => page.locator('[data-pve-panel-back]')

/**
 * Opens the full-screen view and waits until the page has reported its sections to the panel. The
 * panel lists them from the form at once; `data-pve-page-ready` says the page has connected.
 */
export async function openEditor(
  page: BrowserPage,
  base: string,
  id: number | string,
): Promise<FrameLocator> {
  const response = await page.goto(fullScreenURL(base, id))
  expect(response?.status(), 'the full-screen view exists').toBe(200)
  await expect(panel(page), 'the page reported its sections').toHaveAttribute(
    'data-pve-page-ready',
    '',
    { timeout: 120_000 },
  )
  return previewFrame(page)
}

/**
 * Opens a section from the panel's list, from whatever level the panel is on. The panel can move on
 * its own a moment later (a popover closing selects its section, which opens), so it retries.
 */
export async function openSection(page: BrowserPage, path: string): Promise<Locator> {
  const level = panelLevel(page, 'section')
  await expect(async () => {
    if (
      (await level.getAttribute('data-pve-panel-path', { timeout: 500 }).catch(() => null)) === path
    )
      return
    while (await panelBack(page).isVisible()) await panelBack(page).click()
    await panelEntry(page, path).click({ timeout: 2_000 })
    await expect(level).toHaveAttribute('data-pve-panel-path', path, { timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
  return level
}
