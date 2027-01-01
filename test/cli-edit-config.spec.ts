/**
 * The source edits `visual-editor init` makes, on small inputs. test/cli-init.spec.ts runs
 * the command itself on copies of the website template fixture.
 */
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { addPluginToConfig, addScriptToLayout, syntaxErrors, wrapRenderBlocks } from '../src/cli/editConfig'
import { unifiedDiff } from '../src/cli/init'

const config = (plugins: string) => `import { buildConfig } from 'payload'
import { plugins } from './plugins'

export default buildConfig({
  collections: [],
${plugins}
})
`

describe('addPluginToConfig', () => {
  it('spreads a shorthand plugins list', () => {
    const { changed, text } = addPluginToConfig(ts, 'payload.config.ts', config('  plugins,'))
    expect(changed).toBe(true)
    expect(text).toContain('  plugins: [...plugins, visualEditor()],')
    expect(text).toContain(
      "import { plugins } from './plugins'\nimport { visualEditor } from '@strangetech/visual-editor'",
    )
  })

  it('appends to a multi-line array, keeping its trailing comma', () => {
    const { text } = addPluginToConfig(
      ts,
      'payload.config.ts',
      config('  plugins: [\n    seo(),\n  ],'),
    )
    expect(text).toContain('  plugins: [\n    seo(),\n    visualEditor(),\n  ],')
  })

  it('appends to a one-line array and fills an empty one', () => {
    expect(addPluginToConfig(ts, 'c.ts', config('  plugins: [seo()],')).text).toContain(
      'plugins: [seo(), visualEditor()]',
    )
    expect(addPluginToConfig(ts, 'c.ts', config('  plugins: [],')).text).toContain(
      'plugins: [visualEditor()]',
    )
  })

  it('keeps the plugins of a quoted plugins key', () => {
    for (const key of ["'plugins'", '"plugins"']) {
      const { text } = addPluginToConfig(ts, 'c.ts', config(`  ${key}: [seo()],`))
      expect(text).toContain(`${key}: [seo(), visualEditor()]`)
      expect(text.match(/['"]?plugins['"]?:/g)).toHaveLength(1)
    }
  })

  it('wraps any other expression', () => {
    expect(addPluginToConfig(ts, 'c.ts', config('  plugins: base.concat(extra),')).text).toContain(
      'plugins: [...(base.concat(extra)), visualEditor()]',
    )
  })

  it('adds a plugins list when there is none', () => {
    const { text } = addPluginToConfig(ts, 'c.ts', config('  secret: "x",'))
    expect(text).toContain('  secret: "x",\n  plugins: [visualEditor()],')
    expect(syntaxErrors(ts, 'c.ts', text)).toEqual([])
  })

  it('changes nothing when visualEditor() is already there', () => {
    const once = addPluginToConfig(ts, 'c.ts', config('  plugins,')).text
    const twice = addPluginToConfig(ts, 'c.ts', once)
    expect(twice.changed).toBe(false)
    expect(twice.text).toBe(once)
  })

  it('refuses a spread config without its own plugins, with the lines to add by hand', () => {
    const spread = `import { buildConfig } from 'payload'
import { baseConfig } from './base'

export default buildConfig({
  ...baseConfig,
  collections: [],
})
`
    expect(() => addPluginToConfig(ts, 'c.ts', spread)).toThrow(/spreads another config[\s\S]*plugins: \[\.\.\.\(baseConfig\.plugins \?\? \[\]\), visualEditor\(\)\]/)
    // A spread after plugins can still replace them
    expect(() => addPluginToConfig(ts, 'c.ts', spread.replace('  ...baseConfig,\n', '  plugins: [seo()],\n  ...baseConfig,\n'))).toThrow(/spreads another config/)
    // plugins set after the spread is the site's own list, so init can add to it
    expect(addPluginToConfig(ts, 'c.ts', spread.replace('  collections: [],', '  plugins: [seo()],')).text).toContain('plugins: [seo(), visualEditor()]')
  })

  it('refuses a file with no buildConfig call', () => {
    expect(() => addPluginToConfig(ts, 'c.ts', 'export default {}\n')).toThrow(/no buildConfig/)
  })
})

const layout = `import React from 'react'

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
`

describe('type-only imports', () => {
  const forms = (name: string, from: string): [string, string][] => [
    [`import type { ${name} } from '${from}'`, `import { ${name} } from '${from}'`],
    [`import { type ${name} } from '${from}'`, `import { ${name} } from '${from}'`],
    [`import type { Other, ${name} } from '${from}'`, `import { type Other, ${name} } from '${from}'`],
  ]

  it('turns a type-only visualEditor import into a value import', () => {
    for (const [typeOnly, value] of forms('visualEditor', '@strangetech/visual-editor')) {
      const input = config('  plugins,').replace("import { plugins } from './plugins'", `import { plugins } from './plugins'\n${typeOnly}`)
      const { text } = addPluginToConfig(ts, 'c.ts', input)
      expect(text).toContain(value)
      expect(text).toContain('plugins: [...plugins, visualEditor()]')
      expect(text.match(/visualEditor }/g)).toHaveLength(1)
    }
  })

  it('fixes a type-only import even when visualEditor() is already there', () => {
    const input = config('  plugins: [visualEditor()],').replace("import { plugins } from './plugins'", "import type { visualEditor } from '@strangetech/visual-editor'")
    const result = addPluginToConfig(ts, 'c.ts', input)
    expect(result.changed).toBe(true)
    expect(result.text).toContain("import { visualEditor } from '@strangetech/visual-editor'")
  })

  it('turns a type-only VisualEditorScript import into a value import', () => {
    for (const [typeOnly, value] of forms('VisualEditorScript', '@strangetech/visual-editor/editable')) {
      const { text } = addScriptToLayout(ts, 'layout.tsx', `${typeOnly}\n${layout}`)
      expect(text).toContain(value)
      expect(text).toContain('<VisualEditorScript />')
      expect(syntaxErrors(ts, 'layout.tsx', text)).toEqual([])
    }
  })
})

describe('addScriptToLayout', () => {
  it("adds the script as the last child of <body>, at the children's indent", () => {
    const { changed, text } = addScriptToLayout(ts, 'layout.tsx', layout)
    expect(changed).toBe(true)
    expect(text).toContain('        </Providers>\n        <VisualEditorScript />\n      </body>')
    expect(text).toContain(
      "import { VisualEditorScript } from '@strangetech/visual-editor/editable'",
    )
    expect(syntaxErrors(ts, 'layout.tsx', text)).toEqual([])
  })

  it('changes nothing the second time', () => {
    const once = addScriptToLayout(ts, 'layout.tsx', layout).text
    expect(addScriptToLayout(ts, 'layout.tsx', once)).toMatchObject({ changed: false, text: once })
  })

  it('refuses a client layout', () => {
    expect(() => addScriptToLayout(ts, 'layout.tsx', `'use client'\n${layout}`)).toThrow(
      /client component/,
    )
  })

  it('refuses a layout with no <body>', () => {
    expect(() =>
      addScriptToLayout(ts, 'layout.tsx', 'export default function L() { return <div /> }\n'),
    ).toThrow(/no <body>/)
  })
})

describe('syntaxErrors', () => {
  it('names the line of a parse error', () => {
    expect(syntaxErrors(ts, 'c.ts', 'export default buildConfig({\n  plugins: [\n})\n')[0]).toMatch(
      /^3:/,
    )
  })
})

describe('unifiedDiff', () => {
  it('shows added lines with context', () => {
    expect(unifiedDiff('a.ts', 'one\ntwo\nthree\n', 'one\ntwo\nnew\nthree\n')).toBe(
      ['--- a/a.ts', '+++ b/a.ts', '@@ -1,4 +1,5 @@', ' one', ' two', '+new', ' three', ' '].join(
        '\n',
      ),
    )
  })
})

/** The website template's page route (src/app/(frontend)/[slug]/page.tsx on 3.x), cut down. */
const route = (body: string, head = '') => `${head}import { RenderBlocks } from '@/blocks/RenderBlocks'
import { RenderHero } from '@/heros/RenderHero'

export default async function Page() {
  const page = await queryPageBySlug()
${body}
}
`

const TEMPLATE_BODY = `  const { hero, layout } = page

  return (
    <article className="pt-16 pb-24">
      <RenderHero {...hero} />
      <RenderBlocks blocks={layout} />
    </article>
  )`

describe('wrapRenderBlocks', () => {
  it("wraps the website template's <RenderBlocks> in <EditableBlocks> with the page and the field", () => {
    const { changed, message, text } = wrapRenderBlocks(ts, 'page.tsx', route(TEMPLATE_BODY))
    expect(changed).toBe(true)
    expect(message).toBe('wrapped <RenderBlocks> in <EditableBlocks>')
    expect(text).toContain(`      <EditableBlocks doc={page} path="layout">
        <RenderBlocks blocks={layout} />
      </EditableBlocks>
    </article>`)
    expect(text).toContain(
      "import { RenderHero } from '@/heros/RenderHero'\nimport { EditableBlocks } from '@strangetech/visual-editor/editable'",
    )
    expect(syntaxErrors(ts, 'page.tsx', text)).toEqual([])
  })

  it('reads the document and the field from blocks={page.layout} and from a renamed binding', () => {
    const direct = wrapRenderBlocks(
      ts,
      'page.tsx',
      route('  return <article><RenderBlocks blocks={page.layout} /></article>'),
    )
    expect(direct.text).toContain('<EditableBlocks doc={page} path="layout">')
    const renamed = wrapRenderBlocks(
      ts,
      'page.tsx',
      route('  const { sections: blocks } = page\n  return <article><RenderBlocks blocks={blocks} /></article>'),
    )
    expect(renamed.text).toContain('<EditableBlocks doc={page} path="sections">')
  })

  it('changes nothing a second time', () => {
    const once = wrapRenderBlocks(ts, 'page.tsx', route(TEMPLATE_BODY)).text
    const twice = wrapRenderBlocks(ts, 'page.tsx', once)
    expect(twice.changed).toBe(false)
    expect(twice.message).toBe('<RenderBlocks> is already in <EditableBlocks>')
    expect(twice.text).toBe(once)
  })

  // The binding in scope at <RenderBlocks>, not the first one with the name in the file
  it('reads the document from the binding in scope when two functions destructure the same name', () => {
    const other = `function Teaser() {
  const { layout } = otherPage
  return layout.length
}

`
    const page = `export default async function Page() {
  const page = await queryPageBySlug()
  const { layout } = page
  return <article><RenderBlocks blocks={layout} /></article>
}
`
    for (const source of [`${other}${page}`, `${page}\n${other}`]) {
      const result = wrapRenderBlocks(ts, 'page.tsx', source)
      expect(result.changed, source).toBe(true)
      expect(result.text).toContain('<EditableBlocks doc={page} path="layout">')
      expect(result.text).not.toContain('otherPage}')
    }
  })

  it("leaves the file alone when the binding in scope isn't a destructured document", () => {
    const shapes = [
      // A parameter: no document to name
      `function Teaser() {
  const { layout } = otherPage
  return layout.length
}

export default function Page({ layout }) {
  return <article><RenderBlocks blocks={layout} /></article>
}
`,
      // The document's name means another binding where <RenderBlocks> is
      `const { layout } = page

export default function Page(page) {
  return <article><RenderBlocks blocks={layout} /></article>
}
`,
    ]
    for (const source of shapes) {
      const result = wrapRenderBlocks(ts, 'page.tsx', source)
      expect(result.changed, source).toBe(false)
      expect(result.text).toBe(source)
      expect(result.message).toContain('<EditableBlocks doc={page} path="layout">')
    }
  })

  it('prints the lines to add by hand for any other shape, and changes nothing', () => {
    const shapes = [
      route('  return <article><RenderBlocks blocks={pickBlocks(page)} /></article>'),
      route('  return <article><RenderBlocks blocks={page.layout} /><RenderBlocks blocks={page.more} /></article>'),
      route('  return <article><RenderBlocks blocks={page.layout} /></article>', "'use client'\n"),
      route('  return <article><RenderBlocks blocks={layout} /></article>'),
    ]
    for (const source of shapes) {
      const result = wrapRenderBlocks(ts, 'page.tsx', source)
      expect(result.changed, source).toBe(false)
      expect(result.text).toBe(source)
      expect(result.message).toContain("import { EditableBlocks } from '@strangetech/visual-editor/editable'")
      expect(result.message).toContain('<EditableBlocks doc={page} path="layout">')
    }
  })

  /** A route whose document comes from `query`, drawn from `post`. */
  const from = (query: string, body = 'const post = await queryPost(slug)'): string =>
    `import { RenderBlocks } from '@/blocks/RenderBlocks'
import { getPayload } from 'payload'
import { cache } from 'react'

export default async function Page({ params }) {
  const { slug } = await params
  ${body}
  return <article><RenderBlocks blocks={post.layout} /></article>
}

${query}
`
  const find = (args: string, method = 'find'): string => `payload.${method}({ ${args} })`
  const cached = (collection: string): string => `const queryPost = cache(async (slug: string) => {
  const payload = await getPayload({ config })
  const result = await ${find(`collection: '${collection}', where: { slug: { equals: slug } }`)}
  return result.docs?.[0] || null
})`

  it('names the collection the route reads its document from, when that is not pages', () => {
    const reads: Record<string, string> = {
      "the website template's cached query": from(cached('posts')),
      'a function declaration and findByID': from(`async function queryPost(id: string) {
  return payload.findByID({ collection: 'posts', id })
}`),
      'destructured docs': from('', `const { docs } = await ${find("collection: 'posts'")}\n  const post = docs[0]`),
      'a destructured first document': from('', `const { docs: [post] } = await ${find("collection: 'posts'")}`),
      'every return of the query': from(`const queryPost = async (slug: string) => {
  if (!slug) return null
  if (slug === 'latest') return (await ${find("collection: 'posts', limit: 1")}).docs.at(0)
  return (await ${find("collection: 'posts'")}).docs[0]
}`),
      "the document's own type": from(
        '',
        `let post: RequiredDataFromCollectionSlug<'posts'> | null\n  post = await queryPost(slug)`,
      ),
    }
    for (const [name, source] of Object.entries(reads)) {
      const result = wrapRenderBlocks(ts, 'page.tsx', source)
      expect(result.text, name).toContain('<EditableBlocks collection="posts" doc={post} path="layout">')
      expect(result.note, name).toBeUndefined()
      expect(syntaxErrors(ts, 'page.tsx', result.text), name).toEqual([])
    }
  })

  it('writes no collection for pages, its default, and asks nothing', () => {
    const result = wrapRenderBlocks(ts, 'page.tsx', from(cached('pages')))
    expect(result.text).toContain('<EditableBlocks doc={post} path="layout">')
    expect(result.note).toBeUndefined()
  })

  it("asks for the collection in one line, and writes none, when the route doesn't say", () => {
    const reads: Record<string, string> = {
      'an imported query': `import { queryPost } from '@/queries'\n${from('')}`,
      'a collection passed in': from(`const queryPost = (collection: string) => ${find('collection')}`),
      'two collections': from(`const queryPost = async (slug: string) => {
  if (slug === 'home') return (await ${find("collection: 'pages'")}).docs[0]
  return (await ${find("collection: 'posts'")}).docs[0]
}`),
      // The route names a collection, but not as the one its document is from
      'another query beside an imported one': from(
        'const tags = ' + find("collection: 'tags'"),
      ),
      "another document's field": from(
        '',
        `const { docs } = await ${find("collection: 'posts'")}\n  const post = docs[0].landingPage`,
      ),
      'a second value it may hold': from(
        cached('posts'),
        'let post = await queryPost(slug)\n  if (!post) post = fallbackPage',
      ),
    }
    for (const [name, source] of Object.entries(reads)) {
      const result = wrapRenderBlocks(ts, 'page.tsx', source)
      expect(result.changed, name).toBe(true)
      expect(result.text, name).toContain('<EditableBlocks doc={post} path="layout">')
      expect(result.note, name).toContain('collection="posts"')
      expect(result.note, name).not.toContain('\n')
    }
  })
})
