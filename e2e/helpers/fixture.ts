import fs from 'node:fs'
import path from 'node:path'
import { expect, type APIRequestContext, type Page } from '@playwright/test'

import { repoDir } from './paths'
import { BASE } from './ports'

/**
 * The website template fixture: a fresh Payload website template with the visual editor
 * installed from its packed tarball, made by scripts/website-template-fixture.mjs and served from
 * its production build on E2E_PORT (playwright.config.ts).
 */

/** The editor the fixture script creates; the same values as FIXTURE_EDITOR there. */
export const FIXTURE_EDITOR = { email: 'editor@fixture.test', password: 'fixture-editor-20' }

export const SDK_PATH = '/api/visual-editor/sdk.js'

/** A string only the bundled page SDK holds. */
export const SDK_CODE = '[Strange Tech Visual Editor]'

/** Where a test keeps a screenshot or a command's output for reading after the run. */
export const resultPath = (name: string): string => {
  const dir = path.join(repoDir, 'test-results', 'fixture')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}

/** Signs the request context in as the fixture's editor (CSRF: cookie auth needs an Origin). */
export async function signIn(request: APIRequestContext): Promise<void> {
  const login = await request.post(`${BASE}/api/users/login`, {
    data: FIXTURE_EDITOR,
    headers: { Origin: BASE },
  })
  expect(login.ok(), await login.text()).toBe(true)
}

export async function pageId(request: APIRequestContext, slug: string): Promise<number> {
  const response = await request.get(`${BASE}/api/pages?where[slug][equals]=${slug}&depth=0`, {
    headers: { Origin: BASE },
  })
  const { docs } = (await response.json()) as { docs: { id: number }[] }
  expect(docs, `the seeded "${slug}" page`).toHaveLength(1)
  return docs[0]!.id
}

/** Opens Payload's Live Preview in the edit view, unless it is already open. */
export async function openLivePreview(page: Page): Promise<void> {
  const toggler = page.locator('#live-preview-toggler')
  await toggler.waitFor({ timeout: 120_000 })
  const active = await toggler.evaluate((el) => el.classList.contains('live-preview-toggler--active'))
  if (!active) await toggler.click()
  await page.locator('iframe#live-preview-iframe').waitFor({ timeout: 60_000 })
}
