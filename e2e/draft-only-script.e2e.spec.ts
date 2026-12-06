import { expect, test } from '@playwright/test'

import {
  openLivePreview,
  pageId,
  resultPath,
  SDK_CODE,
  SDK_PATH,
  signIn,
} from './helpers/fixture'
import { BASE } from './helpers/ports'

// On the fixture's production build: <VisualEditorScript /> loads the
// page script in draft mode, where the editor connects; a published page loads none of it and
// carries no editor attributes.

const PUBLIC_PATHS = ['/', '/contact']

test.describe('the page script loads in draft mode only', () => {
  test.describe.configure({ timeout: 180_000 })

  test('published pages load no editor script and carry no data-pve-*', async ({
    browser,
  }) => {
    const visitor = await browser.newContext()
    const page = await visitor.newPage()
    const requested: string[] = []
    page.on('request', (r) => requested.push(new URL(r.url()).pathname))
    try {
      for (const path of PUBLIC_PATHS) {
        const response = await page.goto(`${BASE}${path}`)
        expect(response?.status(), path).toBe(200)
        await page.waitForLoadState('networkidle')
        const html = await page.content()
        expect(html, `${path} carries no editor attributes`).not.toContain('data-pve-')
        expect(html, `${path} has no editor script tag`).not.toContain(SDK_PATH)
        expect(await page.locator('#strangetech-visual-editor').count()).toBe(0)

        const scripts = await page.locator('script[src]').evaluateAll((els) =>
          els.map((el) => (el as HTMLScriptElement).src),
        )
        expect(scripts.length, `${path} loads scripts`).toBeGreaterThan(0)
        for (const src of scripts) {
          const body = await (await visitor.request.get(src)).text()
          expect(body.includes(SDK_CODE), `${path}: ${src} holds the editor's code`).toBe(false)
        }
      }
      expect(requested.filter((p) => p === SDK_PATH)).toEqual([])
    } finally {
      await visitor.close()
    }
  })

  test('in Live Preview the page loads the script and the editor connects', async ({
    page,
  }) => {
    await signIn(page.request)
    const id = await pageId(page.request, 'home')
    const script = page.waitForResponse((r) => new URL(r.url()).pathname === SDK_PATH, {
      timeout: 120_000,
    })
    await page.goto(`${BASE}/admin/collections/pages/${id}`)
    await openLivePreview(page)
    const response = await script
    expect(response.status()).toBe(200)
    expect(response.frame().parentFrame(), 'the preview frame asked for it').not.toBeNull()

    const editOnPage = page.getByRole('button', { name: 'Edit on page', exact: true })
    await expect(editOnPage, 'the editor connected to the page').toBeEnabled({ timeout: 60_000 })
    await editOnPage.click()
    await expect(page.getByRole('button', { name: 'Editing on page', exact: true })).toBeVisible()
    await page.screenshot({
      path: resultPath(`fixture-editor-connected-${test.info().project.name}.png`),
    })
  })
})
