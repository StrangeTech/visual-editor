// @vitest-environment jsdom
/**
 * `visual-editor check`'s statuses for one page, on HTML with no layout as jsdom
 * parses it, and the report it prints. The command itself runs against the website template
 * fixture in the e2e suite.
 */
import type { Field } from 'payload'

import { describe, expect, it, vi } from 'vitest'

import { checkPage } from '../src/check/contract'
import { check, formatCheck, livePreviewURL } from '../src/cli/check'

const SCOPE = 'collection:pages;id:1'
const drawn = (el: Element): boolean => !el.closest('[hidden]')

const link: Field = {
  name: 'link',
  type: 'group',
  fields: [
    { name: 'type', type: 'radio', options: ['reference', 'custom'] },
    { name: 'reference', type: 'relationship', relationTo: 'pages' },
    { name: 'url', type: 'text' },
    { name: 'label', type: 'text' },
  ],
} as Field

const fields = [
  { name: 'title', type: 'text' },
  {
    name: 'meta',
    type: 'group',
    fields: [
      { name: 'title', type: 'text' },
      { name: 'description', type: 'textarea' },
    ],
  },
  {
    name: 'hero',
    type: 'group',
    fields: [
      { name: 'type', type: 'select', options: ['highImpact'] },
      { name: 'richText', type: 'richText' },
      { name: 'links', type: 'array', fields: [link] },
      { name: 'media', type: 'upload', relationTo: 'media' },
    ],
  },
  {
    name: 'layout',
    type: 'blocks',
    blocks: [
      {
        slug: 'cta',
        fields: [
          { name: 'heading', type: 'text' },
          { name: 'links', type: 'array', fields: [link] },
        ],
      },
    ],
  },
] as Field[]

const rich = (text: string) => ({
  root: { type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', text }] }] },
})
const media = {
  alt: 'Hero',
  filename: 'hero.webp',
  id: 9,
  mimeType: 'image/webp',
  url: '/api/media/file/hero.webp',
}

const data = {
  id: 1,
  title: 'Home',
  // The SEO title has the words of the hero's rich text: they show, but as the rich text
  meta: { description: 'Welcome', title: 'Welcome to the site' },
  hero: {
    type: 'highImpact',
    richText: rich('Welcome to the site'),
    links: [{ id: 'l1', link: { type: 'custom', url: '/posts', label: 'All posts' } }],
    media,
  },
  layout: [
    {
      id: 'row-a',
      blockType: 'cta',
      heading: 'Hand heading',
      links: [
        { id: 'l2', link: { type: 'custom', url: '/a', label: 'Read more' } },
        { id: 'l2b', link: { type: 'custom', url: '/a2', label: 'Read more' } },
      ],
    },
    {
      id: 'row-b',
      blockType: 'cta',
      heading: 'Second heading',
      links: [{ id: 'l3', link: { type: 'custom', url: '/b', label: 'Read more' } }],
    },
  ],
}

const html = `<header><a href="/">Home</a></header><article>
  <div id="hero"><div id="rt"><p>Welcome to the site</p></div><p class="kicker">Welcome</p>
    <ul><li><a href="/posts">All posts</a></li></ul>
    <img src="/_next/image?url=%2Fapi%2Fmedia%2Ffile%2Fhero.webp&w=1080&q=75" alt="Hero"></div>
  <div style="display:contents" data-pve-scope="${SCOPE}" data-pve-container="layout" data-pve-blocks="layout">
    <div class="my-16"><h2 data-pve-field="layout.0.heading">Hand heading</h2><a href="/a">Read more</a><a href="/a2">Read more</a></div>
    <div class="my-16"><h2>Second heading</h2><a href="/b">Read more</a></div>
  </div>
</article>`

const statuses = (auto = true) => {
  document.body.innerHTML = html
  const result = checkPage({ auto, data, doc: document, fields, isVisible: drawn, scope: SCOPE })
  return {
    fields: Object.fromEntries(result.fields.map((f) => [f.path, f.status])),
    rows: Object.fromEntries(result.rows.map((r) => [r.path, r.status])),
  }
}

describe('checkPage', () => {
  it('gives each visible field and section of the page its status', () => {
    expect(statuses()).toEqual({
      fields: {
        title: 'not shown',
        'meta.title': 'not shown',
        // Part of the hero's rich text, but the kicker showing it is outside the rich text
        'meta.description': 'not marked',
        'hero.type': 'not shown',
        'hero.richText': 'marked automatically',
        'hero.links.0.link': 'marked automatically',
        'hero.media': 'marked automatically',
        'layout.0.heading': 'marked by hand',
        // "Read more" shows twice in the first section: automatic markup refuses, so an editor
        // can't click either. The second section's own "Read more" is its only one.
        'layout.0.links.0.link': 'not marked',
        'layout.0.links.1.link': 'not marked',
        'layout.1.heading': 'marked automatically',
        'layout.1.links.0.link': 'marked automatically',
      },
      rows: { 'layout.0': 'marked automatically', 'layout.1': 'marked automatically' },
    })
  })

  it('with automatic markup off, what shows is not marked', () => {
    const { fields: f, rows } = statuses(false)
    expect(f['hero.richText']).toBe('not marked')
    expect(f['hero.media']).toBe('not marked')
    expect(f['layout.0.heading']).toBe('marked by hand')
    expect(rows['layout.0']).toBe('not marked')
  })
})

describe("check: words a rich text also holds", () => {
  const richFields = [
    { name: 'title', type: 'text' },
    { name: 'intro', type: 'richText' },
    {
      name: 'layout',
      type: 'blocks',
      blocks: [{ slug: 'content', fields: [{ name: 'body', type: 'richText' }] }],
    },
  ] as Field[]
  const richDoc = (intro: string, body: string) => ({
    id: 1,
    title: 'Welcome',
    intro: rich(intro),
    layout: [{ id: 'row-a', blockType: 'content', body: rich(body) }],
  })
  const statusOf = (page: string, doc: Record<string, unknown>, auto = true) => {
    document.body.innerHTML = page
    const result = checkPage({ auto, data: doc, doc: document, fields: richFields, isVisible: drawn, scope: SCOPE })
    return Object.fromEntries(result.fields.map((f) => [f.path, f.status]))
  }
  const blocks = (inner: string) =>
    `<div data-pve-scope="${SCOPE}" data-pve-container="layout" data-pve-blocks="layout"><section>${inner}</section></div>`

  it('an element outside the rich text that shows the words is the field, not marked', () => {
    const page = `<article><h1>Welcome</h1><div><p>Welcome to the site</p></div>${blocks('<div><p>Other words</p></div>')}</article>`
    for (const auto of [true, false]) {
      expect(statusOf(page, richDoc('Welcome to the site', 'Other words'), auto).title, `auto ${auto}`).toBe(
        'not marked',
      )
    }
  })

  it('an element inside the rich text that shows the words is the rich text, so the field is not shown', () => {
    const page = `<article><div><h1>Welcome</h1><p>to the site</p></div>${blocks('<div><p>Other words</p></div>')}</article>`
    for (const auto of [true, false]) {
      expect(statusOf(page, richDoc('Welcome\nto the site', 'Other words'), auto).title, `auto ${auto}`).toBe(
        'not shown',
      )
    }
  })

  it("a rich text in another section that can't be found on the page doesn't hide the field", () => {
    // The section's rich text draws a block its plain text leaves out, so nothing on the page equals it
    const page = `<article><h1>Welcome</h1><div><p>Intro words</p></div>${blocks('<div><p>Welcome back</p><figure>Chart</figure></div>')}</article>`
    // Automatic markup matches a section's rich text inside its section only, so it marks the heading
    expect(statusOf(page, richDoc('Intro words', 'Welcome back')).title).toBe('marked automatically')
    expect(statusOf(page, richDoc('Intro words', 'Welcome back'), false).title).toBe('not marked')
  })

  it("a rich text in the field's own section that can't be found on the page may hold the words: not shown", () => {
    const page = `<article><div><h1>Welcome</h1><p>back</p><figure>Chart</figure></div>${blocks('<div><p>Other words</p></div>')}</article>`
    expect(statusOf(page, richDoc('Welcome\nback', 'Other words')).title).toBe('not shown')
  })
})

// The words a block inside rich text draws are not in the rich text's own plain text, so the whole
// never equals what the page shows
describe('check: a rich text with a block inside it', () => {
  const postFields = [
    { name: 'content', type: 'richText' },
    { name: 'summary', type: 'text' },
    { name: 'image', type: 'upload', relationTo: 'media' },
  ] as Field[]
  const p = (text: string) => ({ type: 'paragraph', children: [{ type: 'text', text }] })
  const banner = { type: 'block', fields: { blockType: 'banner', content: rich('Mind the step') } }
  const inline = { type: 'inlineBlock', fields: { blockType: 'price' } }
  const BANNER = '<div class="banner"><div><p>Mind the step</p></div></div>'
  const run = (children: unknown[], page: string, values: Record<string, unknown> = {}) => {
    document.body.innerHTML = `<article>${page}</article>`
    const result = checkPage({
      auto: true,
      data: { id: 1, content: { root: { type: 'root', children } }, ...values },
      doc: document,
      fields: postFields,
      isVisible: drawn,
      scope: SCOPE,
    })
    const report = formatCheck([{ ...result, collection: 'posts', id: 1, title: 'A post' }])
    return { code: report.code, ...Object.fromEntries(result.fields.map((f) => [f.path, f.status])) }
  }
  const post = [p('First words'), banner, p('Last words')]

  it('is not marked, and check exits 1, when its own paragraphs are on the page', () => {
    const page = `<h1>A post</h1><div class="prose"><p>First words</p>${BANNER}<p>Last words</p></div>`
    expect(run(post, page)).toMatchObject({ code: 1, content: 'not marked' })
  })

  it('is found when the block is first or last, and when its paragraphs have no element of their own around them', () => {
    expect(run([banner, p('Only words'), banner], `<div>${BANNER}<p>Only words</p>${BANNER}</div>`)).toMatchObject({
      code: 1,
      content: 'not marked',
    })
    expect(run(post, `<p>First words</p>${BANNER}<p>Last words</p>`)).toMatchObject({ content: 'not marked' })
  })

  it('is found when a paragraph itself holds the block', () => {
    const price = { type: 'paragraph', children: [{ type: 'text', text: 'From ' }, inline, { type: 'text', text: ' a month' }] }
    expect(run([price], '<div><p>From <b>AED 20</b> a month</p></div>')).toMatchObject({
      code: 1,
      content: 'not marked',
    })
  })

  it('is not found by words between two blocks alone: any longer sentence could hold them', () => {
    const between = { type: 'paragraph', children: [inline, { type: 'text', text: 'a month' }, inline] }
    expect(run([between], '<p>Billed once a month in advance</p>')).toMatchObject({
      code: 0,
      content: 'not shown',
    })
  })

  it('is not shown when the page lacks any of its own paragraphs, or has them in another order', () => {
    for (const page of [
      '<h1>A post</h1>',
      '<p>First words</p>',
      `<div>${BANNER}</div>`,
      '<div><p>Last words</p><p>First words</p></div>',
      '<h1>A post</h1><div hidden><p>First words</p><p>Last words</p></div>',
      '<div><p>First words and more</p><p>Last words</p></div>',
    ]) {
      expect(run(post, page), page).toMatchObject({ code: 0, content: 'not shown' })
    }
  })

  it('is not shown when it holds only blocks: it has no words of its own to find', () => {
    expect(run([banner], `<div>${BANNER}</div>`)).toMatchObject({ code: 0, content: 'not shown' })
  })

  it("is found with another field's image marked inside it", () => {
    const page = `<div><p>First words</p>${BANNER}<img src="/api/media/file/hero.webp" alt="Hero"><p>Last words</p></div>`
    expect(run(post, page, { image: media })).toMatchObject({
      content: 'not marked',
      image: 'marked automatically',
    })
  })

  it('no longer hides a field that shows the same words outside it', () => {
    const body = `<div class="prose"><p>First words</p>${BANNER}<p>Last words</p></div>`
    const summary = { summary: 'First words' }
    expect(run(post, `<h2>First words</h2>${body}`, summary)).toMatchObject({ summary: 'not marked' })
    expect(run(post, body, summary)).toMatchObject({ summary: 'not shown' })
  })
})

describe('the report', () => {
  const doc = {
    collection: 'pages',
    fields: [
      { path: 'title', status: 'not shown' as const },
      { path: 'hero.richText', status: 'marked automatically' as const },
    ],
    id: 1,
    page: '/home',
    rows: [{ path: 'layout.0', status: 'marked automatically' as const }],
    title: 'Home',
  }

  it('one line per field, then the verdict; exit 0 when everything shown can be clicked', () => {
    expect(formatCheck([doc])).toEqual({
      code: 0,
      lines: [
        'pages "Home" (id 1), /home',
        '  title: not shown',
        '  hero.richText: marked automatically',
        '  layout.0 (section): marked automatically',
        '',
        'Every field shown on these pages can be clicked.',
      ],
    })
  })

  it('exit 1, with the fix, when a field shows but is not marked', () => {
    const result = formatCheck([
      {
        ...doc,
        fields: [...doc.fields, { path: 'layout.0.links.0.link', status: 'not marked' as const }],
      },
    ])
    expect(result.code).toBe(1)
    expect(result.lines).toContain('  layout.0.links.0.link: not marked')
    expect(result.lines.join('\n')).toContain(
      "1 shown on the page but not marked, so an editor can't click it.",
    )
  })

  it('exit 1 for a page it could not check, saying why', () => {
    const result = formatCheck([{ ...doc, fields: [], problem: '/home answered 403', rows: [] }])
    expect(result.code).toBe(1)
    expect(result.lines).toContain('  Not checked: /home answered 403.')
  })
})

describe('check: what it needs before it starts', () => {
  it('asks for the address, the email and the password, and takes the password from the environment only', () => {
    expect(check({ cwd: '.', env: {} as NodeJS.ProcessEnv }).lines[0]).toContain('--url')
    expect(check({ cwd: '.', env: {} as NodeJS.ProcessEnv, url: 'nope' }).lines[0]).toContain(
      'is not an address',
    )
    expect(
      check({ cwd: '.', env: {} as NodeJS.ProcessEnv, url: 'http://localhost:3000' }).lines[0],
    ).toContain('--email')
    const noPassword = check({
      cwd: '.',
      email: 'a@b.test',
      env: {} as NodeJS.ProcessEnv,
      url: 'http://localhost:3000',
    })
    expect(noPassword.code).toBe(2)
    expect(noPassword.lines[0]).toContain('VISUAL_EDITOR_PASSWORD')
  })
})

describe('check: a polymorphic upload', () => {
  const pictures = [
    { name: 'title', type: 'text' },
    { name: 'picture', type: 'upload', relationTo: ['media', 'photos'] },
  ] as Field[]
  const page = `<article><h1>Gallery</h1><img src="/api/media/file/hero.webp" alt="Hero"></article>`

  it('a loaded document inside { relationTo, value } is marked and counts as shown', () => {
    document.body.innerHTML = page
    const data = { id: 1, picture: { relationTo: 'media', value: media }, title: 'Gallery' }
    const on = checkPage({
      auto: true,
      data,
      doc: document,
      fields: pictures,
      isVisible: drawn,
      scope: SCOPE,
    })
    expect(on.fields.find((f) => f.path === 'picture')?.status).toBe('marked automatically')
    document.body.innerHTML = page
    const off = checkPage({
      auto: false,
      data,
      doc: document,
      fields: pictures,
      isVisible: drawn,
      scope: SCOPE,
    })
    expect(
      off.fields.find((f) => f.path === 'picture')?.status,
      'shown, with automatic markup off',
    ).toBe('not marked')
  })

  it('an id in { relationTo, value } has no URLs to look for: not shown, and nothing marked', () => {
    document.body.innerHTML = page
    const data = { id: 1, picture: { relationTo: 'media', value: 9 }, title: 'Gallery' }
    const result = checkPage({
      auto: true,
      data,
      doc: document,
      fields: pictures,
      isVisible: drawn,
      scope: SCOPE,
    })
    expect(result.fields.find((f) => f.path === 'picture')?.status).toBe('not shown')
    expect(document.querySelectorAll('img[data-pve-field]')).toHaveLength(0)
  })
})

describe('check: the Live Preview URL, as Payload works it out', () => {
  const req = { locale: 'en', payload: {} }
  const data = { id: 4, slug: 'about' }

  it("a collection listed in the root admin.livePreview uses the root's URL, called with Payload's arguments", async () => {
    const url = vi.fn(
      async (args: Record<string, unknown>) =>
        `/next/preview?path=/${(args.data as typeof data).slug}`,
    )
    const collection = { admin: {}, slug: 'pages' }
    const config = { admin: { livePreview: { collections: ['pages'], url } } }
    expect(await livePreviewURL({ collection, config, data, req })).toBe(
      '/next/preview?path=/about',
    )
    expect(url).toHaveBeenCalledWith({
      collectionConfig: collection,
      data,
      globalConfig: undefined,
      locale: { code: 'en', label: '' },
      payload: req.payload,
      req,
    })
  })

  it("a collection's own URL wins over the root's, and a string URL is used as it is", async () => {
    const config = { admin: { livePreview: { collections: ['pages'], url: '/root' } } }
    expect(
      await livePreviewURL({
        collection: { admin: { livePreview: { url: '/own' } }, slug: 'pages' },
        config,
        data,
        req,
      }),
    ).toBe('/own')
    expect(
      await livePreviewURL({ collection: { admin: {}, slug: 'pages' }, config, data, req }),
    ).toBe('/root')
  })

  it('no URL for a collection the root does not list and that has none of its own', async () => {
    const config = { admin: { livePreview: { collections: ['posts'], url: '/root' } } }
    expect(
      await livePreviewURL({ collection: { admin: {}, slug: 'pages' }, config, data, req }),
    ).toBeNull()
  })
})
