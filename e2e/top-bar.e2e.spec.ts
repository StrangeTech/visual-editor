import { expect, test } from '@playwright/test'

import { signIn } from './helpers/fixture'
import { openEditor } from './helpers/panel'
import { BASE } from './helpers/ports'

// Payload stacks its document controls in a column at 1024px and below. The editor's bar is one
// row at every width, with every control on it inside the window.

/** Payload's own breakpoint, either side of it, and a tablet held upright. */
const WIDTHS = [1025, 1024, 1023, 768]

test("the editor's top bar stays one row on a narrow screen", async ({ page }) => {
  await signIn(page.request)
  const { docs } = await (
    await page.request.get(`${BASE}/api/pages?where[slug][equals]=home&limit=1&depth=0`)
  ).json()
  await openEditor(page, BASE, docs[0].id)

  for (const width of WIDTHS) {
    await page.setViewportSize({ height: 800, width })
    const bar = page.locator('.pve-shell .doc-controls')
    await expect
      .poll(async () => (await bar.boundingBox())?.y, { message: `at ${width}px the bar is at the top` })
      .toBe(0)
    const outside = await bar.evaluate((element) => {
      const box = element.getBoundingClientRect()
      // The bar's own controls: the editor's panel is drawn inside the same wrapper
      return [...element.querySelectorAll('button, a, .pve-bar__title')]
        .filter((control) => !control.closest('[data-pve-panel]'))
        .map((control) => ({ name: control.textContent || control.id, rect: control.getBoundingClientRect() }))
        .filter(({ rect }) => rect.width > 0)
        .filter(
          ({ rect }) =>
            rect.top < box.top || rect.bottom > box.bottom || rect.left < 0 || rect.right > window.innerWidth,
        )
        .map(({ name }) => name)
    })
    expect(outside, `at ${width}px every control is on the bar`).toEqual([])
  }
})
