/**
 * `visual-editor init` on copies of the website template fixture.
 * Each copy is a git worktree of the fixture at its `installed` tag (before init), sharing the
 * fixture's node_modules. Make the fixture with `pnpm fixture`; without it these tests skip,
 * unless VISUAL_EDITOR_FIXTURE_REQUIRED=1 (`pnpm test:fixture`).
 */
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { init } from '../src/cli/init'

/**
 * Faults the write-path tests arm: the nth write into one folder fails (truncating the file first, as a
 * full disk does), and an import map generator that leaves an entry out. Unarmed, every call goes
 * to the real module.
 */
const faults = vi.hoisted(() => ({
  mapWithout: null as null | string,
  write: null as null | { code: string; dir: string; nth: number; seen: number },
}))

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  const pathMod = await import('node:path')
  const writeFileSync: typeof fs.writeFileSync = (file, data, options) => {
    const fault = faults.write
    if (fault && pathMod.dirname(String(file)) === fault.dir && ++fault.seen === fault.nth) {
      fs.writeFileSync(file, '')
      throw Object.assign(new Error(`${fault.code}: write failed`), { code: fault.code })
    }
    return fs.writeFileSync(file, data, options)
  }
  return { ...fs, default: { ...fs, writeFileSync }, writeFileSync }
})

vi.mock('node:child_process', async (importOriginal) => {
  const cp = await importOriginal<typeof import('node:child_process')>()
  const fs = await import('node:fs')
  const pathMod = await import('node:path')
  const execFileSync = ((file: string, args?: readonly string[], options?: { cwd?: string }) => {
    const result = (cp.execFileSync as (...a: unknown[]) => unknown)(file, args, options)
    if (faults.mapWithout && args?.includes('generate:importmap') && options?.cwd) {
      const map = pathMod.join(options.cwd, 'src/app/(payload)/admin/importMap.js')
      const kept = fs
        .readFileSync(map, 'utf8')
        .split('\n')
        .filter((line) => !line.includes(faults.mapWithout!))
      fs.writeFileSync(map, kept.join('\n'))
    }
    return result
  }) as typeof cp.execFileSync
  return { ...cp, default: { ...cp, execFileSync }, execFileSync }
})

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixture = path.join(repo, '.fixtures', 'website')
// What init printed in each case, kept for reading after a run
const evidence = path.join(repo, '.fixtures', 'cli-init')
const ready = existsSync(path.join(fixture, 'node_modules', '@strangetech', 'visual-editor'))
if (!ready && process.env.VISUAL_EDITOR_FIXTURE_REQUIRED === '1') {
  throw new Error('No fixture: run pnpm fixture first')
}
if (ready) mkdirSync(evidence, { recursive: true })

const CONFIG = 'src/payload.config.ts'
const LAYOUT = 'src/app/(frontend)/layout.tsx'
const IMPORT_MAP = 'src/app/(payload)/admin/importMap.js'
// Init also wraps the page route's <RenderBlocks>
const PAGE = 'src/app/(frontend)/[slug]/page.tsx'
const TARGETS = [CONFIG, LAYOUT, IMPORT_MAP, PAGE]

const work = path.join(os.tmpdir(), `visual-editor-cli-${process.pid}`)
const copies: string[] = []

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** A copy of the fixture before init, as its own git checkout. */
const copy = (name: string): string => {
  const dir = path.join(work, name)
  mkdirSync(work, { recursive: true })
  git(fixture, 'worktree', 'add', '--detach', '--force', dir, 'installed')
  symlinkSync(path.join(fixture, 'node_modules'), path.join(dir, 'node_modules'))
  cpSync(path.join(fixture, '.env'), path.join(dir, '.env'))
  copies.push(dir)
  return dir
}

const read = (dir: string, file: string): string => readFileSync(path.join(dir, file), 'utf8')
const snapshot = (dir: string): string[] => TARGETS.map((f) => read(dir, f))
const edit = (dir: string, file: string, change: (text: string) => string, commit = true): void => {
  writeFileSync(path.join(dir, file), change(read(dir, file)))
  if (commit) {
    git(dir, 'commit', '-qam', `test: change ${file}`, '--no-verify')
  }
}
const output = (result: { lines: string[] }): string => result.lines.join('\n')
const scrub = (text: string): string => text.split(repo).join('<repo>').split(work).join('<copy>')

afterAll(() => {
  for (const dir of copies) {
    try {
      git(fixture, 'worktree', 'remove', '--force', dir)
    } catch {
      // already gone
    }
  }
  rmSync(work, { force: true, recursive: true })
})

describe.skipIf(!ready)('visual-editor init on the website template', () => {
  it('adds the plugin and the script, regenerates the import map and prints each change; a second run changes nothing', () => {
    const dir = copy('first-run')
    const first = init({ cwd: dir })
    expect(first.code, output(first)).toBe(0)
    expect(output(first)).toContain(`${CONFIG}: added visualEditor() to plugins`)
    expect(output(first)).toContain(`${LAYOUT}: added <VisualEditorScript /> to <body>`)
    expect(output(first)).toContain(`${IMPORT_MAP}: regenerated`)
    expect(output(first)).toContain(`${PAGE}: wrapped <RenderBlocks> in <EditableBlocks>`)
    expect(read(dir, PAGE)).toMatch(
      /<EditableBlocks doc=\{page\} path="layout">\n\s+<RenderBlocks blocks=\{layout\} \/>\n\s+<\/EditableBlocks>/,
    )
    expect(output(first)).toContain('Nothing found that would stop the editor.')
    expect(git(dir, 'diff', '--name-only').split('\n').sort()).toEqual([...TARGETS].sort())
    expect(git(dir, 'ls-files', '--others', '--exclude-standard')).toBe('')
    expect(read(dir, CONFIG)).toContain('plugins: [...plugins, visualEditor()]')
    expect(read(dir, LAYOUT)).toMatch(/<\/Providers>\n\s+<VisualEditorScript \/>\n\s+<\/body>/)
    expect(read(dir, IMPORT_MAP)).toContain(
      '@strangetech/visual-editor/client#VisualEditorController',
    )
    const diff = git(dir, 'diff', '--', CONFIG, LAYOUT, PAGE)

    git(dir, 'commit', '-qam', 'test: init', '--no-verify')
    const second = init({ cwd: dir })
    expect(second.code).toBe(0)
    expect(output(second)).toContain('Nothing to change')
    expect(git(dir, 'status', '--porcelain')).toBe('')

    writeFileSync(
      path.join(evidence, 'init-first-run.txt'),
      scrub(
        [
          '$ visual-editor init',
          output(first),
          '',
          '$ git diff (config, layout and page route; the import map is regenerated by Payload)',
          diff,
          '',
          '$ visual-editor init   (again)',
          output(second),
          '',
          '$ git status --porcelain',
          '(clean)',
          '',
        ].join('\n'),
      ),
    )
  }, 240_000)

  it('--dry-run prints the diff and writes nothing', () => {
    const dir = copy('dry-run')
    const before = snapshot(dir)
    const result = init({ cwd: dir, dryRun: true, liveCheck: false })
    expect(result.code).toBe(0)
    expect(output(result)).toContain(`--- a/${CONFIG}`)
    expect(output(result)).toContain('+  plugins: [...plugins, visualEditor()],')
    expect(output(result)).toContain('+        <VisualEditorScript />')
    expect(snapshot(dir)).toEqual(before)
    expect(git(dir, 'status', '--porcelain')).toBe('')
    writeFileSync(
      path.join(evidence, 'init-dry-run.txt'),
      scrub(`$ visual-editor init --dry-run\n${output(result)}\n`),
    )
  }, 120_000)

  it('refuses a target file with uncommitted changes, writing nothing; --force goes ahead', () => {
    const dir = copy('dirty')
    edit(dir, LAYOUT, (t) => `${t}// my own change\n`, false)
    const before = snapshot(dir)
    const refused = init({ cwd: dir, liveCheck: false })
    expect(refused.code).toBe(1)
    expect(output(refused)).toContain('uncommitted changes')
    expect(output(refused)).toContain(LAYOUT)
    expect(output(refused)).toContain('Nothing was changed.')
    expect(snapshot(dir)).toEqual(before)

    const forced = init({ cwd: dir, force: true, liveCheck: false })
    expect(forced.code, output(forced)).toBe(0)
    expect(read(dir, LAYOUT)).toContain('<VisualEditorScript />')
    expect(read(dir, LAYOUT)).toContain('// my own change')
    writeFileSync(
      path.join(evidence, 'init-refusals.txt'),
      scrub(
        `$ visual-editor init   (layout edited, not committed)\n${output(refused)}\n\n$ visual-editor init --force\n${output(forced)}\n`,
      ),
    )
  }, 240_000)

  it("refuses a file that doesn't parse, even with --force", () => {
    const dir = copy('broken')
    edit(dir, CONFIG, (t) => t.replace('collections: [Pages,', 'collections: [Pages,,,('))
    const before = snapshot(dir)
    for (const force of [false, true]) {
      const result = init({ cwd: dir, force, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain(`${CONFIG} doesn't parse:`)
      expect(snapshot(dir)).toEqual(before)
      if (force) {
        writeFileSync(
          path.join(evidence, 'init-refusals.txt'),
          `${read(evidence, 'init-refusals.txt')}\n$ visual-editor init --force   (config broken)\n${scrub(output(result))}\n`,
        )
      }
    }
  }, 120_000)

  it('restores files already written when a later write fails', () => {
    const dir = copy('write-fails')
    const before = snapshot(dir)
    // The config is written first, then the layout, which can't be written
    chmodSync(path.join(dir, LAYOUT), 0o444)
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain('the edits were undone')
      expect(snapshot(dir)).toEqual(before)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    } finally {
      chmodSync(path.join(dir, LAYOUT), 0o644)
    }
  }, 120_000)

  it('regenerates an import map that has the controller but not the full-screen view', () => {
    const dir = copy('stale-map')
    expect(init({ cwd: dir, liveCheck: false }).code).toBe(0)
    edit(dir, IMPORT_MAP, (t) => t.split('\n').filter((l) => !l.includes('VisualEditorView')).join('\n'), false)
    git(dir, 'commit', '-qam', 'test: init, with a stale import map', '--no-verify')
    expect(read(dir, IMPORT_MAP)).toContain('VisualEditorController')
    expect(read(dir, IMPORT_MAP)).not.toContain('VisualEditorView')
    const result = init({ cwd: dir, liveCheck: false })
    expect(result.code, output(result)).toBe(0)
    expect(output(result)).toContain(`${IMPORT_MAP}: regenerated`)
    expect(read(dir, IMPORT_MAP)).toContain('@strangetech/visual-editor/client#VisualEditorView')
  }, 120_000)

  it('removes an import map it created when the map comes out without the editor', () => {
    const dir = copy('no-import-map')
    rmSync(path.join(dir, IMPORT_MAP))
    git(dir, 'commit', '-qam', 'test: no import map', '--no-verify')
    const before = [read(dir, CONFIG), read(dir, LAYOUT)]
    // With the kill switch on the plugin leaves the config alone, so the map has no controller
    const saved = process.env.VISUAL_EDITOR
    process.env.VISUAL_EDITOR = 'off'
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain('the edits were undone')
      expect([read(dir, CONFIG), read(dir, LAYOUT)]).toEqual(before)
      expect(existsSync(path.join(dir, IMPORT_MAP))).toBe(false)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    } finally {
      if (saved === undefined) delete process.env.VISUAL_EDITOR
      else process.env.VISUAL_EDITOR = saved
    }
  }, 120_000)

  it('undoes its edits when the import map fails to regenerate', () => {
    const dir = copy('all-or-none')
    const before = snapshot(dir)
    // Payload reads its config from PAYLOAD_CONFIG_PATH when set, so the generator fails to load one
    const saved = process.env.PAYLOAD_CONFIG_PATH
    process.env.PAYLOAD_CONFIG_PATH = path.join(dir, 'no-such-config.ts')
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain('generate:importmap failed, so the edits were undone')
      expect(snapshot(dir)).toEqual(before)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    } finally {
      if (saved === undefined) delete process.env.PAYLOAD_CONFIG_PATH
      else process.env.PAYLOAD_CONFIG_PATH = saved
    }
  }, 120_000)
})

describe.skipIf(!ready)('init and the import map, the write path', () => {
  it('names an admin component the regenerated map lacks, and undoes its edits', () => {
    const dir = copy('map-without-view')
    const before = snapshot(dir)
    faults.mapWithout = 'VisualEditorView'
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code, output(result)).toBe(1)
      expect(output(result)).toContain('@strangetech/visual-editor/client#VisualEditorView')
      expect(output(result)).toContain('the edits were undone')
      expect(snapshot(dir)).toEqual(before)
      expect(git(dir, 'status', '--porcelain')).toBe('')
    } finally {
      faults.mapWithout = null
    }
  }, 240_000)

  it('a write that fails part-way leaves every file as it was, and no temporary file', () => {
    const dir = copy('disk-full')
    const before = snapshot(dir)
    // The config is written first, then the layout, whose folder runs out of space
    faults.write = { code: 'ENOSPC', dir: path.dirname(realpathSync(path.join(dir, LAYOUT))), nth: 1, seen: 0 }
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain('ENOSPC')
      expect(output(result)).toContain('the edits were undone')
      expect(snapshot(dir)).toEqual(before)
      expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('')
    } finally {
      faults.write = null
    }
  }, 120_000)

  it('a restore that fails is named, and the first error still shows', () => {
    const dir = copy('restore-fails')
    // The config is written, the layout is read-only, and putting the config back fails
    chmodSync(path.join(dir, LAYOUT), 0o444)
    faults.write = { code: 'EIO', dir: path.dirname(realpathSync(path.join(dir, CONFIG))), nth: 2, seen: 0 }
    try {
      const result = init({ cwd: dir, liveCheck: false })
      expect(result.code).toBe(1)
      expect(output(result)).toContain('EACCES')
      expect(output(result)).toContain(`Couldn't put back ${CONFIG}: EIO`)
    } finally {
      faults.write = null
      chmodSync(path.join(dir, LAYOUT), 0o644)
    }
  }, 120_000)

  it('a site with the full-screen view off has nothing to change on a second run', () => {
    const dir = copy('view-off')
    expect(init({ cwd: dir, liveCheck: false }).code).toBe(0)
    edit(
      dir,
      CONFIG,
      (t) => t.replace('visualEditor()', 'visualEditor({ view: { enabled: false } })'),
      false,
    )
    // As Payload generates it for that config: no view
    edit(dir, IMPORT_MAP, (t) => t.split('\n').filter((l) => !l.includes('VisualEditorView')).join('\n'), false)
    git(dir, 'commit', '-qam', 'test: view off', '--no-verify')
    const result = init({ cwd: dir, liveCheck: false })
    expect(result.code, output(result)).toBe(0)
    expect(output(result)).toContain('Nothing to change')
    expect(git(dir, 'status', '--porcelain')).toBe('')
  }, 240_000)
})

describe.skipIf(!ready)('the Live Preview check', () => {
  const check = (dir: string): string => {
    const result = init({ cwd: dir, dryRun: true })
    expect(result.code).toBe(0)
    return output(result).slice(output(result).indexOf('Live Preview check:'))
  }
  const report: string[] = []
  afterAll(() => {
    if (report.length > 0)
      writeFileSync(path.join(evidence, 'init-live-preview-check.txt'), `${report.join('\n\n')}\n`)
  })

  it('names a collection with drafts and no Live Preview URL', () => {
    const dir = copy('no-preview-url')
    edit(dir, 'src/collections/Posts/index.ts', (t) =>
      t.replace(/\n    livePreview: \{[\s\S]*?\n    \},/, ''),
    )
    const out = check(dir)
    expect(out).toContain('posts has drafts but no Live Preview URL, so the editor skips it.')
    expect(out).toContain('Fix: Set admin.livePreview.url on posts')
    report.push(`# Posts without admin.livePreview\n${out}`)
  }, 120_000)

  it('names a previewed collection with drafts off', () => {
    const dir = copy('drafts-off')
    edit(dir, 'src/collections/Pages/index.ts', (t) =>
      t.replace(/\n    drafts: \{[\s\S]*?\n    \},/, '\n    drafts: false,'),
    )
    const out = check(dir)
    expect(out).toContain(
      'pages has drafts off, so every change made in the editor is published at once.',
    )
    expect(out).toContain('Fix: Set versions: { drafts: true } on pages.')
    report.push(`# Pages with drafts: false\n${out}`)
  }, 120_000)

  it('names a site with no route that turns on draft mode', () => {
    const dir = copy('no-draft-route')
    edit(dir, 'src/app/(frontend)/next/preview/route.ts', (t) =>
      t.replace(/\.enable\(\)/g, '.isEnabled'),
    )
    const out = check(dir)
    expect(out).toContain('No route turns on draft mode')
    expect(out).toContain('Fix: Add a route handler that calls (await draftMode()).enable()')
    report.push(`# The preview route no longer enables draft mode\n${out}`)
  }, 120_000)

  it('names frame headers that block the admin', () => {
    const dir = copy('frame-headers')
    edit(dir, 'next.config.ts', (t) =>
      t.replace(
        'const nextConfig: NextConfig = {',
        `const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
    ]
  },`,
      ),
    )
    const out = check(dir)
    expect(out).toContain(
      "next.config.ts sends X-Frame-Options: DENY, so the admin can't show the page.",
    )
    expect(out).toContain(
      "next.config.ts sends frame-ancestors 'none', so the admin can't show the page.",
    )
    report.push(`# next.config.ts sends DENY and frame-ancestors 'none'\n${out}`)
  }, 120_000)

  it('runs as the installed bin', () => {
    const dir = copy('bin')
    const out = execFileSync(
      path.join(dir, 'node_modules', '.bin', 'visual-editor'),
      ['init', '--dry-run'],
      {
        cwd: dir,
        encoding: 'utf8',
      },
    )
    expect(out).toContain('Dry run: nothing written.')
    expect(out).toContain('Nothing found that would stop the editor.')
  }, 120_000)
})
