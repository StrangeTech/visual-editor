import {
  expect,
  test,
  type APIRequestContext,
  type FrameLocator,
  type Locator,
  type Page as BrowserPage,
} from '@playwright/test'

import { collectErrors } from './helpers/errors'
import { pageId, resultPath, signIn } from './helpers/fixture'
import { openEditor, openSection } from './helpers/panel'
import { BASE } from './helpers/ports'
import { ACTION_TIMEOUT, pointIn, stripIds } from './helpers/preview'

// On the fresh website template after `init` and its seed, with no markup
// written by hand: automatic markup makes the home page's text, images, links and sections
// clickable in the full-screen view, and what the editor does there is saved to the draft. Each
// test works on a published copy of the seeded home page, made through the REST API.

const ORIGIN = { Origin: BASE }

/** The parts of a page's draft these tests read. */
type Draft = {
  hero: { richText: unknown }
  layout: {
    blockType: string
    columns?: { richText: unknown }[]
    links?: { link: { label: string } }[]
  }[]
} & Record<string, unknown>

async function draftOf(request: APIRequestContext, id: number): Promise<Draft> {
  const response = await request.get(`${BASE}/api/pages/${id}?draft=true&depth=0`, {
    headers: ORIGIN,
  })
  expect(response.ok(), await response.text()).toBe(true)
  return response.json()
}

/** A published copy of the seeded home page at its own address. */
async function homeCopy(request: APIRequestContext, slug: string): Promise<number> {
  const home = await draftOf(request, await pageId(request, 'home'))
  const { createdAt: _c, updatedAt: _u, publishedAt: _p, ...data } = stripIds(home)
  const created = await request.post(`${BASE}/api/pages`, {
    data: { ...data, _status: 'published', slug, title: `Home copy ${slug}` },
    headers: ORIGIN,
  })
  expect(created.ok(), await created.text()).toBe(true)
  return (await created.json()).doc.id
}

/** Lexical JSON as plain text, as the editor's automatic markup reads it. */
const lexicalWords = (value: unknown): string =>
  JSON.stringify(value ?? '')
    .match(/"text":"((?:[^"\\]|\\.)*)"/g)
    ?.map((m) => JSON.parse(m.slice(7)))
    .join(' ') ?? ''

const automatic = (frame: FrameLocator, path: string): Locator =>
  frame.locator(`[data-pve-field="${path}"][data-pve-auto]`)

/** One mouse click on a point of an automatic mark, then the popover's check, with no second click. */
async function clickMark(
  page: BrowserPage,
  frame: FrameLocator,
  path: string,
  check: (popover: Locator) => Promise<void>,
  where: 'corner' | 'image' = 'corner',
): Promise<void> {
  const selector = `[data-pve-field="${path}"][data-pve-auto]`
  await expect(frame.locator(selector), `${path} is marked automatically`).toHaveCount(1, {
    timeout: 60_000,
  })
  // The page's region scanner takes a new mark within 100 ms of it appearing (scanner.ts)
  await page.waitForTimeout(500)
  let point = await pointIn(frame, selector)
  if (where === 'image') {
    // The hero's image is drawn behind its own box and under the site's header: click low in it
    const box = (await frame.locator(selector).boundingBox())!
    point = { x: box.x + 40, y: box.y + box.height - 60 }
  }
  await page.mouse.click(point.x, point.y)
  const popover = page.locator('.pve-popover')
  await expect(async () => {
    await expect(popover).toBeVisible({ timeout: 1_000 })
    await check(popover)
  }).toPass({ timeout: 10_000, intervals: [100, 250, 500] })
}

async function closePopover(page: BrowserPage): Promise<void> {
  await page.locator('.pve-popover__close').click()
  await expect(page.locator('.pve-popover')).toHaveCount(0)
}

const title = (text: string) => async (popover: Locator) =>
  expect(popover.locator('.pve-popover__title')).toHaveText(text)
const holds = (fieldId: string) => async (popover: Locator) =>
  expect(popover.locator(`[id="${fieldId}"]`).first()).toBeVisible()

/** Replaces a rich text in the open popover with `words`. */
async function typeRichText(page: BrowserPage, words: string): Promise<void> {
  const editor = page.locator('.pve-popover [contenteditable="true"]').first()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(words)
}

const created: number[] = []

test.describe('automatic markup on the website template', () => {
  test.describe.configure({ timeout: 300_000 })
  test.use({ actionTimeout: ACTION_TIMEOUT, viewport: { height: 1000, width: 1600 } })

  test.afterAll(async ({ playwright }) => {
    const request = await playwright.request.newContext()
    await signIn(request)
    for (const id of created) await request.delete(`${BASE}/api/pages/${id}`, { headers: ORIGIN })
    await request.dispose()
  })

  test("one click opens each of the home page's fields in its own field, and saving writes the draft", async ({
    page,
  }, testInfo) => {
    const errors = collectErrors(page)
    await signIn(page.request)
    const id = await homeCopy(page.request, `auto-markup-7-${testInfo.project.name}`)
    created.push(id)
    const frame = await openEditor(page, BASE, id)

    // The hero's rich text: its popover holds the rich text, and what is typed there is saved
    await clickMark(page, frame, 'hero.richText', title('Rich Text'))
    await typeRichText(page, 'Edited hero words')
    await expect
      .poll(async () => lexicalWords((await draftOf(page.request, id)).hero.richText), {
        timeout: 30_000,
      })
      .toBe('Edited hero words')
    await closePopover(page)

    // The hero's image, drawn behind the box that holds it
    await clickMark(page, frame, 'hero.media', holds('field-hero__media'), 'image')
    await page.screenshot({
      path: resultPath(`auto-markup-7-hero-image-${testInfo.project.name}.png`),
    })
    await closePopover(page)

    // A hero link: its label "Contact" is shown once
    await clickMark(page, frame, 'hero.links.1.link', holds('field-hero__links__1__link'))
    await closePopover(page)

    // The Call to action's rich text and link. Its link's label is the hero's first link's too,
    // "All posts": each is matched inside its own section
    await clickMark(page, frame, 'layout.3.richText', title('04 Call to Action / Rich Text'))
    await closePopover(page)
    await clickMark(page, frame, 'layout.3.links.0.link', holds('field-layout__3__links__0__link'))
    await page
      .locator('.pve-popover [id="field-layout__3__links__0__link__label"]')
      .fill('Read the posts')
    await expect
      .poll(async () => (await draftOf(page.request, id)).layout[3]!.links![0]!.link.label, {
        timeout: 30_000,
      })
      .toBe('Read the posts')
    await closePopover(page)

    // A Content column's rich text
    await clickMark(page, frame, 'layout.0.columns.1.richText', title('01 Content / Rich Text'))
    await typeRichText(page, 'Edited column words')
    await expect
      .poll(
        async () =>
          lexicalWords((await draftOf(page.request, id)).layout[0]!.columns![1]!.richText),
        {
          timeout: 30_000,
        },
      )
      .toBe('Edited column words')
    await closePopover(page)

    // A Media block's image
    await clickMark(page, frame, 'layout.1.media', holds('field-layout__1__media'))
    await page.screenshot({
      path: resultPath(`auto-markup-7-media-block-${testInfo.project.name}.png`),
    })
    await closePopover(page)

    // The page follows the saved words, and keeps its marks on them
    await expect(automatic(frame, 'hero.richText')).toContainText('Edited hero words', {
      timeout: 30_000,
    })
    await expect(automatic(frame, 'layout.3.links.0.link')).toHaveText('Read the posts', {
      timeout: 30_000,
    })
    const published = await page.request.get(`${BASE}/api/pages/${id}?depth=0`, { headers: ORIGIN })
    expect(
      lexicalWords((await published.json()).hero.richText),
      'the published page is unchanged until Publish',
    ).not.toContain('Edited hero words')
    expect(errors, 'no console errors').toEqual([])
  })

  test('add, duplicate, move and remove a section from the editor, each saved to the draft', async ({
    page,
  }, testInfo) => {
    const errors = collectErrors(page)
    await signIn(page.request)
    const id = await homeCopy(page.request, `auto-markup-8-${testInfo.project.name}`)
    created.push(id)
    const types = async () => (await draftOf(page.request, id)).layout.map((b) => b.blockType)
    const before = await types()
    expect(before).toEqual(['content', 'mediaBlock', 'archive', 'cta'])
    const frame = await openEditor(page, BASE, id)
    await expect(
      frame.locator('[data-pve-row][data-pve-auto]'),
      'each section is marked',
    ).toHaveCount(4, {
      timeout: 60_000,
    })
    const head = page.locator('[data-pve-panel-head]')
    const action = (name: string) => head.getByRole('button', { exact: true, name })

    // Duplicate the Call to action
    await openSection(page, 'layout.3')
    await action('Duplicate').click()
    await expect.poll(types, { timeout: 30_000 }).toEqual([...before, 'cta'])
    await expect(
      frame.locator('[data-pve-row][data-pve-auto]'),
      'the copy is a section too',
    ).toHaveCount(5, {
      timeout: 30_000,
    })

    // Move the Media block up, above the Content
    await openSection(page, 'layout.1')
    await action('Move up').click()
    await expect
      .poll(types, { timeout: 30_000 })
      .toEqual(['mediaBlock', 'content', 'archive', 'cta', 'cta'])

    // Remove the copy of the Call to action, through Payload's confirmation
    await openSection(page, 'layout.4')
    await action('Remove').click()
    await page.locator('.confirmation-modal').getByRole('button', { name: 'Remove' }).click()
    await expect
      .poll(types, { timeout: 30_000 })
      .toEqual(['mediaBlock', 'content', 'archive', 'cta'])

    // Add a Content section below the Call to action, from Payload's own block picker
    await openSection(page, 'layout.3')
    await action('More').click()
    await page.locator('.pve-panel-more').getByRole('button', { name: 'Add section below' }).click()
    const content = page
      .locator('.blocks-drawer__block')
      .filter({ hasText: /^Content$/ })
      .first()
    await expect(content).toBeVisible({ timeout: 15_000 })
    await content.click()
    await expect
      .poll(types, { timeout: 30_000 })
      .toEqual(['mediaBlock', 'content', 'archive', 'cta', 'content'])
    await expect(
      frame.locator('[data-pve-row][data-pve-auto]'),
      'the new section is marked',
    ).toHaveCount(5, {
      timeout: 30_000,
    })
    await page.screenshot({ path: resultPath(`auto-markup-8-after-ops-${testInfo.project.name}.png`) })

    const published = await page.request.get(`${BASE}/api/pages/${id}?depth=0`, { headers: ORIGIN })
    expect(
      ((await published.json()).layout as { blockType: string }[]).map((b) => b.blockType),
      'the published layout is unchanged until Publish',
    ).toEqual(before)
    expect(errors, 'no console errors').toEqual([])
  })
})
