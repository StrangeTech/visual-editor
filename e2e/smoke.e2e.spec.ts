import { expect, test } from '@playwright/test'

import { SDK_PATH, signIn } from './helpers/fixture'
import { BASE } from './helpers/ports'

// The fixture is a seeded website template with the editor installed and set up by init.

test.describe('the website template fixture with the visual editor', () => {
  test('the seeded site serves its home page', async ({ page }) => {
    const response = await page.goto(`${BASE}/`)
    expect(response?.status()).toBe(200)
    await expect(page.locator('h1').first()).toBeVisible()
  })

  test('the editor signs in to the admin and sees the seeded pages', async ({ page }) => {
    await signIn(page.request)
    await page.goto(`${BASE}/admin/collections/pages`)
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeVisible({ timeout: 60_000 })
  })

  test('the plugin serves the page script', async ({ request }) => {
    const response = await request.get(`${BASE}${SDK_PATH}`)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('text/javascript; charset=utf-8')
  })
})
