/**
 * The Live Preview check `visual-editor init` prints: what would stop the editor working on
 * this site, each with one line to fix it. Collections come from the site's own config, loaded by
 * its `payload run`; the draft route and frame headers are read from source.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type CollectionSummary = {
  drafts: boolean
  livePreview: boolean
  slug: string
  upload: boolean
}

export type Finding = { fix: string; problem: string }

/**
 * What the site's own Payload makes of its config. `editor` is null when the plugin isn't in it
 * (or is switched off); `view` says whether it registers the full-screen view.
 */
export type ConfigSummary = {
  collections: CollectionSummary[]
  editor: null | { view: boolean }
}

const SOURCE = /\.(?:[cm]?[jt]sx?)$/

const walk = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) return []
        const full = path.join(dir, entry.name)
        return entry.isDirectory() ? walk(full) : [full]
      })
    : []

/** The Next app directory: `src/app` or `app`. */
export const appDir = (cwd: string): null | string =>
  ['src/app', 'app'].map((d) => path.join(cwd, d)).find((d) => existsSync(d)) ?? null

/** The site's `payload` bin, as installed for the site (pnpm or npm layout). */
export const payloadBin = (cwd: string): string => {
  const require = createRequire(path.join(cwd, 'package.json'))
  let dir = path.dirname(require.resolve('payload'))
  while (!existsSync(path.join(dir, 'bin.js')) || !existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error("Can't find the payload package's bin.js")
    dir = parent
  }
  return path.join(dir, 'bin.js')
}

const inspectScript = (): string => {
  const here = fileURLToPath(import.meta.url)
  return path.join(path.dirname(here), `inspectConfig${path.extname(here)}`)
}

/** The site's collections and the plugin's options, read by running its own `payload run` on the config. */
export function readConfigSummary(cwd: string, configPath: string): ConfigSummary {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'visual-editor-inspect-'))
  const out = path.join(tmp, 'config.json')
  try {
    execFileSync(process.execPath, [payloadBin(cwd), 'run', inspectScript(), configPath, out], {
      cwd,
      env: { ...process.env, NODE_OPTIONS: '--no-deprecation' },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    })
    return JSON.parse(readFileSync(out, 'utf8')) as ConfigSummary
  } finally {
    rmSync(tmp, { force: true, recursive: true })
  }
}

export function collectionFindings(collections: CollectionSummary[]): Finding[] {
  const findings: Finding[] = []
  const content = collections.filter((c) => !c.upload)
  if (!content.some((c) => c.livePreview)) {
    findings.push({
      fix: 'Set admin.livePreview.url on each collection editors edit on the page.',
      problem: 'No collection has a Live Preview URL, so the editor has nothing to open.',
    })
  }
  for (const c of content) {
    if (c.drafts && !c.livePreview) {
      findings.push({
        fix: `Set admin.livePreview.url on ${c.slug}, or leave it if its documents aren't pages.`,
        problem: `${c.slug} has drafts but no Live Preview URL, so the editor skips it.`,
      })
    }
    if (c.livePreview && !c.drafts) {
      findings.push({
        fix: `Set versions: { drafts: true } on ${c.slug}.`,
        problem: `${c.slug} has drafts off, so every change made in the editor is published at once.`,
      })
    }
  }
  return findings
}

/** A route handler, or any module under the app directory, that turns draft mode on. */
export function draftRouteFindings(cwd: string): Finding[] {
  const dir = appDir(cwd)
  const files = dir ? walk(dir).filter((f) => SOURCE.test(f)) : []
  const enables = files.some((f) => {
    const text = readFileSync(f, 'utf8')
    return /\bdraftMode\s*\(/.test(text) && /\.enable\s*\(\s*\)/.test(text)
  })
  return enables
    ? []
    : [
        {
          fix: 'Add a route handler that calls (await draftMode()).enable(), and point Live Preview at it.',
          problem:
            'No route turns on draft mode, so Live Preview shows published content and the editor stays off.',
        },
      ]
}

/** `X-Frame-Options: DENY` or `frame-ancestors 'none'` in next.config or the proxy/middleware. */
export function frameHeaderFindings(cwd: string): Finding[] {
  const candidates = [
    'next.config.ts',
    'next.config.mjs',
    'next.config.js',
    ...['proxy', 'middleware'].flatMap((name) =>
      ['', 'src/'].flatMap((prefix) => ['ts', 'js'].map((ext) => `${prefix}${name}.${ext}`)),
    ),
  ].filter((f) => existsSync(path.join(cwd, f)))
  const findings: Finding[] = []
  for (const file of candidates) {
    const text = readFileSync(path.join(cwd, file), 'utf8')
    if (/x-frame-options['"]?[\s\S]{0,80}?['"]\s*deny\s*['"]/i.test(text)) {
      findings.push({
        fix: `In ${file}, send X-Frame-Options: SAMEORIGIN instead.`,
        problem: `${file} sends X-Frame-Options: DENY, so the admin can't show the page.`,
      })
    }
    if (/frame-ancestors\s+'none'/i.test(text)) {
      findings.push({
        fix: `In ${file}, use frame-ancestors 'self' instead.`,
        problem: `${file} sends frame-ancestors 'none', so the admin can't show the page.`,
      })
    }
  }
  return findings
}

/** `summary` saves a second `payload run` when the caller has already read the config. */
export function liveCheck(
  cwd: string,
  configPath: string,
  summary?: () => ConfigSummary,
): { error?: string; findings: Finding[] } {
  const findings = [...draftRouteFindings(cwd), ...frameHeaderFindings(cwd)]
  try {
    const { collections } = summary ? summary() : readConfigSummary(cwd, configPath)
    return { findings: [...collectionFindings(collections), ...findings] }
  } catch (error) {
    const stderr = (error as { stderr?: Buffer | string }).stderr?.toString().trim()
    return {
      error: `couldn't load the Payload config to check its collections${stderr ? `: ${stderr.split('\n').pop()}` : ''}`,
      findings,
    }
  }
}
