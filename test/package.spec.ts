/**
 * The package as a git install gets it: `pnpm pack` of the built package, shaped for a
 * release tag by `packRelease`. Needs `pnpm build` first; a `dist` older than the sources is built
 * again here, so the checks read what the sources build today.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

// @ts-expect-error plain ESM script without types
import { build, distIsStale, packRelease } from '../scripts/build.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// Inside the package's own node_modules, so the packed files resolve its dev dependencies
// (payload, next, react, @payloadcms/ui) as an installed copy would resolve the site's.
const work = path.join(root, 'node_modules', '.cache', 'package-test')
const installed = path.join(work, 'node_modules', '@strangetech', 'visual-editor')

type Manifest = {
  bin?: Record<string, string>
  devDependencies?: Record<string, string>
  exports: Record<string, string | { default: string; types: string }>
  files: string[]
  peerDependencies: Record<string, string>
  publishConfig?: unknown
  scripts?: Record<string, string>
}

let files: string[] = []
let manifest: Manifest

const walk = (dir: string, base = dir): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full)]
  })

const USE_CLIENT = /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*['"]use client['"]/

// main keeps no dist, so a plain `vitest run` skips these; `pnpm fixture` builds it, and
// `pnpm test:fixture` requires them
const built = existsSync(path.join(root, 'dist', 'index.js'))
const required = process.env.VISUAL_EDITOR_FIXTURE_REQUIRED === '1'

beforeAll(() => {
  if (!built) {
    if (required) {
      throw new Error('No dist: run `pnpm build` first')
    }
    return
  }
  // A merge or checkout since the last build: the old dist would fail these checks for files it
  // was never built from. The build takes seconds, so build it rather than skip
  if (distIsStale()) {
    console.info('dist is older than src: building it again before checking the package')
    build()
  }
  rmSync(work, { force: true, recursive: true })
  mkdirSync(path.dirname(installed), { recursive: true })
  packRelease({ outDir: installed })
  files = walk(installed).sort()
  manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8')) as Manifest
}, 120_000)

describe.skipIf(!built && !required)('the packed package', () => {
  it('holds built JavaScript, declarations and CSS, and no TypeScript sources', () => {
    expect(files.filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))).toEqual([])
    expect(files.some((f) => f.startsWith('src/') || f.startsWith('test/'))).toBe(false)
    expect(files).toContain('dist/index.js')
    expect(files).toContain('dist/index.d.ts')
    expect(files).toContain('dist/plugin/components/VisualEditorScreen/styles.css')
    expect(files).toContain('LICENSE')
    expect(files).toContain('README.md')
  })

  it('installs the visual-editor command from dist', () => {
    expect(manifest.bin).toEqual({ 'visual-editor': 'dist/cli/index.js' })
    expect(readFileSync(path.join(installed, 'dist/cli/index.js'), 'utf8')).toMatch(
      /^#!\/usr\/bin\/env node\n/,
    )
    expect(files).toContain('dist/cli/inspectConfig.js')
  })

  it('has no scripts, so neither pnpm nor npm runs a build when installing it from git', () => {
    expect(manifest.scripts).toBeUndefined()
    expect(manifest.devDependencies).toBeUndefined()
  })

  it('exports only built files that exist', () => {
    for (const [entry, target] of Object.entries(manifest.exports)) {
      const targets = typeof target === 'string' ? [target] : [target.types, target.default]
      for (const file of targets) {
        expect(file, entry).not.toMatch(/^\.\/src\//)
        expect(existsSync(path.join(installed, file)), `${entry} -> ${file}`).toBe(true)
      }
    }
  })

  it('takes peer dependencies as ranges, payload only within the tested minor', () => {
    for (const [name, range] of Object.entries(manifest.peerDependencies)) {
      expect(range, name).not.toMatch(/^\d+\.\d+\.\d+$/)
    }
    expect(manifest.peerDependencies.payload).toBe('>=3.94.1 <3.97.0')
    expect(manifest.peerDependencies['@payloadcms/ui']).toBe('>=3.94.1 <3.97.0')
  })

  it("keeps 'use client' on exactly the files that have it in src", () => {
    const sources = walk(path.join(root, 'src')).filter(
      (f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'),
    )
    const expected = sources
      .filter((f) => USE_CLIENT.test(readFileSync(path.join(root, 'src', f), 'utf8')))
      .map((f) => `dist/${f.replace(/\.tsx?$/, '.js')}`)
      .sort()
    const actual = files
      .filter((f) => f.endsWith('.js'))
      .filter((f) => USE_CLIENT.test(readFileSync(path.join(installed, f), 'utf8')))
      .sort()
    expect(expected.length).toBeGreaterThan(0)
    expect(actual).toEqual(expected)
  })

  it('loads every entry in plain Node', () => {
    // @payloadcms/ui imports its own CSS, which plain Node can't load; the client entry is
    // imported with a loader that stubs stylesheets, so the check is that our files resolve.
    writeFileSync(
      path.join(work, 'css-stub.mjs'),
      `export async function load(url, context, next) {
  if (/\\.(css|scss)$/.test(new URL(url).pathname)) return { format: 'module', shortCircuit: true, source: '' }
  return next(url, context)
}
`,
    )
    writeFileSync(
      path.join(work, 'register.mjs'),
      `import { register } from 'node:module'\nregister('./css-stub.mjs', import.meta.url)\n`,
    )
    const load = (entry: string, args: string[] = []) =>
      execFileSync(
        process.execPath,
        [
          ...args,
          '--input-type=module',
          '-e',
          `const m = await import('${entry}'); console.log(Object.keys(m).length)`,
        ],
        { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim()

    for (const entry of [
      '@strangetech/visual-editor',
      '@strangetech/visual-editor/react',
      '@strangetech/visual-editor/editable',
    ]) {
      expect(Number(load(entry)), entry).toBeGreaterThan(0)
    }
    expect(
      Number(load('@strangetech/visual-editor/client', ['--import', './register.mjs'])),
    ).toBeGreaterThan(0)
  }, 60_000)

  it('serves the page script, bundled as one classic script, from the plugin', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { visualEditor, SDK_ENDPOINT_PATH } = await import('@strangetech/visual-editor')
const endpoint = visualEditor()({ collections: [] }).endpoints.find((e) => e.path === SDK_ENDPOINT_PATH)
const response = await endpoint.handler({})
console.log(JSON.stringify({ status: response.status, type: response.headers.get('content-type'), body: await response.text() }))`,
      ],
      { cwd: work, encoding: 'utf8' },
    )
    const { body, status, type } = JSON.parse(out) as { body: string; status: number; type: string }
    expect(status).toBe(200)
    expect(type).toBe('text/javascript; charset=utf-8')
    expect(body.length).toBeGreaterThan(10_000)
    // A classic script: no module syntax, and it parses
    expect(() => new Function(body)).not.toThrow()
    expect(files).not.toContain('dist/sdk/entry.js')
  })

  it('exports VisualEditorScript from /editable and keeps next/headers out of /react', () => {
    const editable = readFileSync(path.join(installed, 'dist/react/editableEntry.js'), 'utf8')
    expect(editable).toContain('VisualEditorScript')
    const reactEntry = readFileSync(path.join(installed, 'dist/react/index.js'), 'utf8')
    expect(reactEntry).not.toContain('VisualEditorScript')
  })
})
