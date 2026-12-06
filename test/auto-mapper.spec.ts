// @vitest-environment jsdom
/**
 * Automatic markup marks the one element that shows a value, and
 * refuses when it can't be sure. A value shown twice gets no mark, nor does an element that
 * matches two values, nor anything inside or around a hand mark.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PveAutoValues } from '../src/core'

import { AUTO_ATTR } from '../src/core/auto/attrs'
import { autoRoots, clearAutoMarks, createAutoMapper, mapAutoMarks } from '../src/core/auto/mapper'

const SCOPE = 'collection:pages;id:1'

const values = (partial: Partial<PveAutoValues>): PveAutoValues => ({
  images: [],
  rows: [],
  scope: SCOPE,
  texts: [],
  ...partial,
})

/** jsdom lays nothing out: an element counts as drawn unless it, or an ancestor, is `hidden`. */
const drawn = (element: Element): boolean => !element.closest('[hidden]')

const map = (v: PveAutoValues) => mapAutoMarks(document, v, { isVisible: drawn })

/** Each automatic mark as `path -> element`, described by tag and id. */
const marks = (): Record<string, string> =>
  Object.fromEntries(
    [...document.querySelectorAll(`[${AUTO_ATTR}]`)].map((el) => [
      el.getAttribute('data-pve-field'),
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`,
    ]),
  )

const page = (html: string): void => {
  document.body.innerHTML = `<header><a id="nav-posts" href="/posts">Posts</a></header><article>${html}</article><footer>Footer text</footer>`
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('text: the one smallest drawn element showing a value', () => {
  it('marks a heading by its text, whitespace normalised, with its path and the document scope', () => {
    page(`<div class="hero"><h1 id="title">  Payload   Website
      Template </h1><p id="lede">Something else</p></div>`)
    map(values({ texts: [{ kind: 'line', path: 'hero.title', text: 'Payload Website Template' }] }))
    expect(marks()).toEqual({ 'hero.title': 'h1#title' })
    const h1 = document.getElementById('title')!
    expect(h1.getAttribute('data-pve-scope')).toBe(SCOPE)
    expect(h1.getAttribute(AUTO_ATTR)).toBe('')
  })

  it('takes the innermost of nested elements with the same text', () => {
    page(`<div id="outer"><h2 id="h"><span id="inner">Our work</span></h2></div>`)
    map(values({ texts: [{ kind: 'line', path: 'heading', text: 'Our work' }] }))
    expect(marks()).toEqual({ heading: 'span#inner' })
  })

  it('9: a value shown twice gets no mark', () => {
    page(`<h2 id="a">Contact us</h2><p id="b">Contact us</p>`)
    map(values({ texts: [{ kind: 'line', path: 'cta', text: 'Contact us' }] }))
    expect(marks()).toEqual({})
  })

  it('a hidden copy does not count, a drawn one twice does not either', () => {
    page(`<h2 id="a">Contact us</h2><p hidden><span>Contact us</span></p>`)
    map(values({ texts: [{ kind: 'line', path: 'cta', text: 'Contact us' }] }))
    expect(marks()).toEqual({ cta: 'h2#a' })
  })

  it('9: an element that matches two values gets no mark', () => {
    page(`<h2 id="a">Hello</h2><div id="body"><p>Hello</p></div>`)
    // Two fields with the same words: the page can't say which one an element shows
    map(
      values({
        texts: [
          { kind: 'line', path: 'one', text: 'Hello' },
          { kind: 'lines', path: 'two', text: 'Hello' },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it('9: an element that matches a text and a rich text gets no mark', () => {
    page(`<div id="d">Hello</div>`)
    map(
      values({
        texts: [
          { kind: 'line', path: 'one', text: 'Hello' },
          { kind: 'rich', path: 'two', text: 'Hello' },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it('looks only at the page, never the header or footer outside the article', () => {
    page(`<p id="body">Body</p>`)
    map(
      values({
        texts: [
          { kind: 'line', path: 'navLabel', text: 'Posts' },
          { kind: 'line', path: 'footer', text: 'Footer text' },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it('with no article, no hand scope and no blocks wrapper, marks nothing', () => {
    document.body.innerHTML = `<main><h1>Title</h1></main>`
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Title' }] }))
    expect(marks()).toEqual({})
  })

  it('articles inside the page article (post cards in an archive) do not count', () => {
    document.body.innerHTML = `<article id="page"><h1 id="t">Title</h1><div><article><h3>Card</h3></article><article><h3>Card two</h3></article></div></article>`
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Title' }] }))
    expect(marks()).toEqual({ title: 'h1#t' })
  })

  it("with two articles, the one around this document's blocks wrapper is the page", () => {
    document.body.innerHTML = `<article id="page"><h1 id="t">Title</h1><div data-pve-scope="${SCOPE}" data-pve-container="layout" data-pve-blocks="layout" style="display: contents"></div></article><article><p>Title</p></article>`
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Title' }] }))
    expect(marks()).toEqual({ title: 'h1#t' })
  })

  it('with two articles, marks nothing', () => {
    document.body.innerHTML = `<article><h1>Title</h1></article><article><p>Other</p></article>`
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Title' }] }))
    expect(marks()).toEqual({})
  })
})

describe('rich text: the deepest container element', () => {
  it('compares without whitespace and marks the container, not a paragraph', () => {
    page(`<div id="col"><div id="rt" class="payload-richtext"><h1>Payload Website Template</h1>
      <p>Visit the <a href="/admin">admin dashboard</a> now.</p></div><a id="btn" href="/posts">All posts</a></div>`)
    map(
      values({
        texts: [
          {
            kind: 'rich',
            path: 'hero.richText',
            text: 'Payload Website Template\nVisit the admin dashboard now.',
          },
        ],
      }),
    )
    expect(marks()).toEqual({ 'hero.richText': 'div#rt' })
  })

  it('a rich text of one paragraph still marks its container', () => {
    page(`<div id="wrap"><div id="rt"><p id="p">This is a call to action</p></div></div>`)
    map(
      values({
        texts: [{ kind: 'rich', path: 'layout.0.richText', text: 'This is a call to action' }],
      }),
    )
    expect(marks()).toEqual({ 'layout.0.richText': 'div#rt' })
  })
})

describe("a rich text's own content is the rich text's", () => {
  it('a text with the words of a heading inside a rich text is not marked there (the SEO title and the hero heading)', () => {
    page(`<div id="rt"><h1 id="h">Payload Website Template</h1><p>Visit the admin.</p></div>`)
    map(
      values({
        texts: [
          {
            kind: 'rich',
            path: 'hero.richText',
            text: 'Payload Website Template\nVisit the admin.',
          },
          { kind: 'line', path: 'meta.title', text: 'Payload Website Template' },
        ],
      }),
    )
    expect(marks()).toEqual({ 'hero.richText': 'div#rt' })
  })

  it("words that are part of a rich text, even one that didn't match (it draws blocks of its own), are not another field's", () => {
    // A post: its content's first heading has the words of its SEO description, and the content
    // draws a banner and code its plain text leaves out
    page(
      `<div id="content"><h2 id="h">Dive into the marvels of modern innovation.</h2><div class="banner"><p>Disclaimer</p></div><p>Body text.</p></div>`,
    )
    map(
      values({
        texts: [
          {
            kind: 'rich',
            path: 'content',
            text: 'Dive into the marvels of modern innovation.\nBody text.',
          },
          {
            kind: 'lines',
            path: 'meta.description',
            text: 'Dive into the marvels of modern innovation.',
          },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it("a link field's label on a link inside a rich text is not marked there", () => {
    page(`<div id="rt"><p>Read the <a href="/docs">docs</a> today.</p></div>`)
    map(
      values({
        texts: [
          { kind: 'rich', path: 'body', text: 'Read the docs today.' },
          { kind: 'link', path: 'cta.link', text: 'docs' },
        ],
      }),
    )
    expect(marks()).toEqual({ body: 'div#rt' })
  })
})

describe('an image two uploads share goes to the one whose group shows beside it', () => {
  const file = '/api/media/file/image-hero1.webp'
  const hero = `<div id="hero"><div><div id="rt"><p>Welcome</p></div></div><div><img id="img" src="${file}"></div></div>`
  const shared = [
    { path: 'hero.media', urls: [file] },
    { path: 'meta.image', urls: [file] },
  ]
  const welcome = { kind: 'rich' as const, path: 'hero.richText', text: 'Welcome' }

  it("the hero image and the SEO image: the hero's own rich text is beside it, so it is the hero's", () => {
    page(hero)
    map(values({ images: shared, texts: [welcome] }))
    expect(marks()).toEqual({ 'hero.media': 'img#img', 'hero.richText': 'div#rt' })
  })

  it('9: both groups show beside it: no mark', () => {
    page(
      `<div id="hero"><div id="rt"><p>Welcome</p></div><p id="d">An open-source site</p><img id="img" src="${file}"></div>`,
    )
    map(
      values({
        images: shared,
        texts: [welcome, { kind: 'lines', path: 'meta.description', text: 'An open-source site' }],
      }),
    )
    expect(marks()['hero.media']).toBeUndefined()
    expect(marks()['meta.image']).toBeUndefined()
  })

  it("9: the group's other marks are only across the page, not beside it: no mark", () => {
    page(
      `<div id="rt"><p>Welcome</p></div><section><div><img id="img" src="${file}"></div></section>`,
    )
    map(values({ images: shared, texts: [welcome] }))
    expect(marks()['hero.media']).toBeUndefined()
  })

  it('9: neither group shows anywhere else: no mark', () => {
    page(`<img id="img" src="${file}">`)
    map(values({ images: shared }))
    expect(marks()).toEqual({})
  })
})

describe('links: the label marks its link group on the <a>', () => {
  it('marks the <a> around a label', () => {
    page(
      `<ul><li><a id="l1" href="/posts"><span>All posts</span></a></li><li><a id="l2" href="/contact">Contact</a></li></ul>`,
    )
    map(
      values({
        texts: [
          { kind: 'link', path: 'hero.links.0.link', text: 'All posts' },
          { kind: 'link', path: 'hero.links.1.link', text: 'Contact' },
        ],
      }),
    )
    expect(marks()).toEqual({ 'hero.links.0.link': 'a#l1', 'hero.links.1.link': 'a#l2' })
  })

  it('a label that is not inside a link is not marked', () => {
    page(`<p id="p">All posts</p>`)
    map(values({ texts: [{ kind: 'link', path: 'hero.links.0.link', text: 'All posts' }] }))
    expect(marks()).toEqual({})
  })

  it('9: a link label and a text with the same words: neither is marked', () => {
    // The link would take the <a> and the text the span inside it: two marks for one element's words
    page(`<a id="l" href="/posts"><span id="s">All posts</span></a>`)
    map(
      values({
        texts: [
          { kind: 'link', path: 'hero.links.0.link', text: 'All posts' },
          { kind: 'line', path: 'caption', text: 'All posts' },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it('two links with one label get no mark', () => {
    page(`<a href="/a">Read more</a><a href="/b">Read more</a>`)
    map(values({ texts: [{ kind: 'link', path: 'layout.0.link', text: 'Read more' }] }))
    expect(marks()).toEqual({})
  })
})

describe('images: the <img> whose src, srcset or currentSrc names an upload', () => {
  const hero = {
    path: 'hero.media',
    urls: ['/api/media/file/image-hero1.webp', '/api/media/file/image-hero1-300x300.webp'],
  }
  const other = { path: 'layout.1.media', urls: ['/api/media/file/image-post1.webp'] }

  it('unwraps /_next/image URLs and ignores the host and query', () => {
    page(`<picture><img id="i1" alt="" srcset="/_next/image?url=http%3A%2F%2Flocalhost%3A5900%2Fapi%2Fmedia%2Ffile%2Fimage-hero1.webp%3F2026&w=640&q=75 640w, /_next/image?url=http%3A%2F%2Flocalhost%3A5900%2Fapi%2Fmedia%2Ffile%2Fimage-hero1.webp%3F2026&w=1080&q=75 1080w" src="/_next/image?url=http%3A%2F%2Flocalhost%3A5900%2Fapi%2Fmedia%2Ffile%2Fimage-hero1.webp%3F2026&w=1080&q=75"></picture>
      <img id="i2" alt="" src="http://localhost:5900/api/media/file/image-post1.webp?v=1">`)
    map(values({ images: [hero, other] }))
    expect(marks()).toEqual({ 'hero.media': 'img#i1', 'layout.1.media': 'img#i2' })
  })

  it('9: an image shown twice gets no mark', () => {
    page(
      `<img src="/api/media/file/image-hero1.webp"><img src="/api/media/file/image-hero1-300x300.webp">`,
    )
    map(values({ images: [hero] }))
    expect(marks()).toEqual({})
  })

  it('9: an image two uploads share gets no mark', () => {
    page(`<img id="i" src="/api/media/file/image-hero1.webp">`)
    map(values({ images: [hero, { ...hero, path: 'layout.2.media' }] }))
    expect(marks()).toEqual({})
  })
})

describe('9: hand marks win', () => {
  it('a field marked by hand is never marked again, anywhere', () => {
    page(
      `<div data-pve-scope="${SCOPE}"><h1 id="hand" data-pve-field="title">Home</h1><p id="copy">Home</p></div>`,
    )
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Home' }] }))
    expect(marks()).toEqual({})
  })

  it('nothing inside a hand mark', () => {
    page(
      `<div data-pve-scope="${SCOPE}"><div data-pve-field="body"><span id="in">Inner words</span></div></div>`,
    )
    map(values({ texts: [{ kind: 'line', path: 'caption', text: 'Inner words' }] }))
    expect(marks()).toEqual({})
  })

  it('nothing around a hand mark', () => {
    page(
      `<div data-pve-scope="${SCOPE}"><p id="around">Around <b data-pve-field="name">Ada</b></p></div>`,
    )
    map(values({ texts: [{ kind: 'line', path: 'intro', text: 'Around Ada' }] }))
    expect(marks()).toEqual({})
  })

  it('nothing inside a container or a row marked by hand', () => {
    page(`<div data-pve-scope="${SCOPE}" data-pve-container="layout"><p id="free">Free text</p></div>
      <div data-pve-scope="${SCOPE}"><section data-pve-field="layout.0" data-pve-row="r1"><p>Row text</p></section></div>`)
    map(
      values({
        texts: [
          { kind: 'line', path: 'a', text: 'Free text' },
          { kind: 'line', path: 'b', text: 'Row text' },
        ],
      }),
    )
    expect(marks()).toEqual({})
  })

  it("with hand scopes on the page, looks only inside this document's, never a global's or another page's", () => {
    document.body.innerHTML = `
      <header data-pve-scope="global:header"><a href="/">Shared words</a></header>
      <main data-pve-scope="${SCOPE}"><p id="mine">My words</p></main>
      <aside data-pve-scope="collection:pages;id:2"><p>Other words</p></aside>
      <article><p>Outside every scope</p></article>`
    map(
      values({
        texts: [
          { kind: 'line', path: 'a', text: 'My words' },
          { kind: 'line', path: 'b', text: 'Shared words' },
          { kind: 'line', path: 'c', text: 'Other words' },
          { kind: 'line', path: 'd', text: 'Outside every scope' },
        ],
      }),
    )
    expect(marks()).toEqual({ a: 'p#mine' })
    expect(autoRoots(document, SCOPE).map((el) => el.tagName)).toEqual(['MAIN'])
  })
})

describe('rows: the blocks wrapper marks its element children in order', () => {
  const wrapper = (children: string) =>
    `<div id="wrap" style="display: contents" data-pve-scope="${SCOPE}" data-pve-container="layout" data-pve-blocks="layout">${children}</div>`
  const rows = [
    { blockType: 'cta', id: 'row-a', path: 'layout.0' },
    { blockType: 'mediaBlock', id: 'row-b', path: 'layout.1' },
  ]

  it('marks each child as its row, with id and block type', () => {
    page(
      wrapper(
        `<div class="my-16" id="b0"><p>One</p></div><div class="my-16" id="b1"><p>Two</p></div>`,
      ),
    )
    map(values({ rows }))
    const marked = [...document.querySelectorAll('[data-pve-row]')].map((el) => [
      el.id,
      el.getAttribute('data-pve-field'),
      el.getAttribute('data-pve-row'),
      el.getAttribute('data-pve-block-type'),
      el.hasAttribute(AUTO_ATTR),
    ])
    expect(marked).toEqual([
      ['b0', 'layout.0', 'row-a', 'cta', true],
      ['b1', 'layout.1', 'row-b', 'mediaBlock', true],
    ])
  })

  it('refuses every row mark when the counts differ: a block drew nothing', () => {
    page(wrapper(`<div class="my-16" id="b0"><p>One</p></div>`))
    map(values({ rows }))
    expect(document.querySelectorAll('[data-pve-row]')).toHaveLength(0)
  })

  it('ignores a wrapper for another document', () => {
    page(wrapper(`<div id="b0"></div><div id="b1"></div>`).replace(SCOPE, 'collection:pages;id:2'))
    map(values({ rows }))
    expect(document.querySelectorAll('[data-pve-row]')).toHaveLength(0)
  })

  it('rows are marked around fields the site marked by hand inside its blocks', () => {
    page(
      wrapper(
        `<div id="b0"><h2 data-pve-field="layout.0.heading">Hand</h2></div><div id="b1"></div>`,
      ),
    )
    map(values({ rows }))
    expect(document.querySelectorAll('[data-pve-row]')).toHaveLength(2)
  })

  it('no row marks for a wrapper inside a hand mark', () => {
    page(`<div data-pve-field="body">${wrapper('<div></div><div></div>')}</div>`)
    map(values({ rows }))
    expect(document.querySelectorAll('[data-pve-row]')).toHaveLength(0)
  })

  it('texts inside the rows are still marked; the wrapper is not a hand mark', () => {
    page(
      wrapper(
        `<div class="my-16"><div id="rt"><p>This is a call to action</p></div></div><div class="my-16"></div>`,
      ),
    )
    map(
      values({
        rows,
        texts: [{ kind: 'rich', path: 'layout.0.richText', text: 'This is a call to action' }],
      }),
    )
    expect(marks()['layout.0.richText']).toBe('div#rt')
  })
})

describe("sections: a section's values are matched inside its own row, as Canvas maps a block", () => {
  const wrapper = (children: string) =>
    `<div style="display: contents" data-pve-scope="${SCOPE}" data-pve-container="layout" data-pve-blocks="layout">${children}</div>`
  const rows = [
    { blockType: 'content', id: 'row-a', path: 'layout.0' },
    { blockType: 'cta', id: 'row-b', path: 'layout.1' },
  ]

  it('one label in the hero and in a section: each is marked in its own place', () => {
    page(
      `<ul><li><a id="hero-link" href="/posts">All posts</a></li></ul>` +
        wrapper(
          `<div id="b0"><p>Content</p></div><div id="b1"><a id="cta-link" href="/posts">All posts</a></div>`,
        ),
    )
    map(
      values({
        rows,
        texts: [
          { kind: 'link', path: 'hero.links.0.link', text: 'All posts' },
          { kind: 'link', path: 'layout.1.links.0.link', text: 'All posts' },
        ],
      }),
    )
    expect(marks()).toMatchObject({
      'hero.links.0.link': 'a#hero-link',
      'layout.1.links.0.link': 'a#cta-link',
    })
  })

  it("a section's value shown in another section is not taken from there", () => {
    page(wrapper(`<div id="b0"><h2 id="h">Only here</h2></div><div id="b1"></div>`))
    map(values({ rows, texts: [{ kind: 'line', path: 'layout.1.heading', text: 'Only here' }] }))
    expect(marks()).toEqual({ 'layout.0': 'div#b0', 'layout.1': 'div#b1' })
  })

  it('9: one value shown twice inside its section still gets no mark', () => {
    page(wrapper(`<div id="b0"><p>Twice</p><p>Twice</p></div><div id="b1"></div>`))
    map(values({ rows, texts: [{ kind: 'line', path: 'layout.0.caption', text: 'Twice' }] }))
    expect(marks()['layout.0.caption']).toBeUndefined()
  })

  it('9: two values with one text in one section get no mark', () => {
    page(wrapper(`<div id="b0"><p>Same</p></div><div id="b1"></div>`))
    map(
      values({
        rows,
        texts: [
          { kind: 'line', path: 'layout.0.a', text: 'Same' },
          { kind: 'line', path: 'layout.0.b', text: 'Same' },
        ],
      }),
    )
    expect(Object.keys(marks()).filter((p) => p.startsWith('layout.0.'))).toEqual([])
  })

  it('an image in a section is matched there, and the hero image outside the rows', () => {
    const file = '/api/media/file/a.webp'
    page(
      `<img id="hero-img" src="${file}">` +
        wrapper(`<div id="b0"><img id="block-img" src="${file}"></div><div id="b1"></div>`),
    )
    map(
      values({
        images: [
          { path: 'hero.media', urls: [file] },
          { path: 'layout.0.media', urls: [file] },
        ],
        rows,
      }),
    )
    expect(marks()).toMatchObject({
      'hero.media': 'img#hero-img',
      'layout.0.media': 'img#block-img',
    })
  })
})

describe('marks follow the page and the values', () => {
  it('a mark goes when its value no longer shows; a new one comes with new values', () => {
    page(`<h1 id="t">Old</h1><p id="p">New</p>`)
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Old' }] }))
    expect(marks()).toEqual({ title: 'h1#t' })
    map(
      values({
        texts: [
          { kind: 'line', path: 'title', text: 'Other' },
          { kind: 'line', path: 'x', text: 'New' },
        ],
      }),
    )
    // The title's element keeps its mark while the page still shows the old words (the editor is
    // typing; the page catches up after the save)
    expect(marks()).toEqual({ title: 'h1#t', x: 'p#p' })
    document.getElementById('t')!.textContent = 'Something else entirely'
    map(
      values({
        texts: [
          { kind: 'line', path: 'title', text: 'Other' },
          { kind: 'line', path: 'x', text: 'New' },
        ],
      }),
    )
    expect(marks()).toEqual({ x: 'p#p' })
    expect(document.getElementById('t')!.hasAttribute('data-pve-scope')).toBe(false)
  })

  it('a kept mark yields to an element that now shows the value', () => {
    page(`<h1 id="t">Old</h1><h2 id="n">Typed</h2>`)
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Old' }] }))
    map(values({ texts: [{ kind: 'line', path: 'title', text: 'Typed' }] }))
    expect(marks()).toEqual({ title: 'h2#n' })
  })

  it('clearAutoMarks takes off every automatic mark and the scope it added, and leaves hand marks', () => {
    page(
      `<div data-pve-scope="${SCOPE}"><h1 data-pve-field="title">Hand</h1></div><p id="p">Auto</p>`,
    )
    // The page has a hand scope, so nothing outside it maps; use one with no hand scope
    page(`<h1 id="h">Hand words</h1><p id="p">Auto</p>`)
    document.getElementById('h')!.setAttribute('data-pve-field', 'title')
    map(values({ texts: [{ kind: 'line', path: 'x', text: 'Auto' }] }))
    expect(marks()).toEqual({ x: 'p#p' })
    clearAutoMarks(document)
    expect(marks()).toEqual({})
    const p = document.getElementById('p')!
    expect(p.getAttributeNames().filter((n) => n.startsWith('data-pve'))).toEqual([])
    expect(document.getElementById('h')!.getAttribute('data-pve-field')).toBe('title')
  })
})

describe('createAutoMapper: maps when values arrive and when the page changes', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
        'Date',
      ],
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('maps on start and on new values, at most once a second for page changes, and clears on stop', async () => {
    page(`<h1 id="t">Hello</h1>`)
    const mapper = createAutoMapper({ isVisible: drawn })
    mapper.setValues(values({ texts: [{ kind: 'line', path: 'title', text: 'Hello' }] }))
    expect(marks(), 'not before it starts').toEqual({})
    mapper.start()
    await vi.advanceTimersByTimeAsync(20)
    expect(marks()).toEqual({ title: 'h1#t' })

    document.querySelector('article')!.insertAdjacentHTML('beforeend', '<p id="p">Later</p>')
    mapper.setValues(
      values({
        texts: [
          { kind: 'line', path: 'title', text: 'Hello' },
          { kind: 'line', path: 'x', text: 'Later' },
        ],
      }),
    )
    await vi.advanceTimersByTimeAsync(20)
    expect(marks()).toEqual({ title: 'h1#t', x: 'p#p' })

    // The page redraws the heading: mapped again, but not before a second has passed
    document
      .getElementById('t')!
      .replaceWith(Object.assign(document.createElement('h1'), { id: 't2', textContent: 'Hello' }))
    await vi.advanceTimersByTimeAsync(100)
    expect(marks()).toEqual({ x: 'p#p' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(marks()).toEqual({ title: 'h1#t2', x: 'p#p' })

    mapper.stop()
    expect(marks()).toEqual({})
  })
})
