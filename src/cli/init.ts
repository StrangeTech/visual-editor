/**
 * `visual-editor init`: adds the plugin to the Payload config, <VisualEditorScript /> to the
 * frontend layout and <EditableBlocks> around the page route's <RenderBlocks>, regenerates the
 * import map, then runs the Live Preview check.
 *
 * Refuses, writing nothing, when a file it would change has uncommitted changes (`--force`
 * overrides that only) or doesn't parse. `--dry-run` prints the diff and writes nothing. Every
 * edit applies or none does: each file is written to a temporary file beside it and renamed into
 * place, and if a write fails or the import map comes out without an admin component the
 * config needs, the files go back.
 */
import { execFileSync } from 'node:child_process'
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import type { EditResult, TypeScript } from './editConfig'
import type { ConfigSummary, Finding } from './liveCheck'

import { ADMIN_COMPONENT_PATHS, CONTROLLER_PATH, VIEW_COMPONENT_PATH } from '../plugin'
import {
  addPluginToConfig,
  addScriptToLayout,
  EDITABLE_BLOCKS_SNIPPET,
  syntaxErrors,
  wrapRenderBlocks,
} from './editConfig'
import { appDir, liveCheck, payloadBin, readConfigSummary } from './liveCheck'

export type InitOptions = {
  cwd: string
  dryRun?: boolean
  force?: boolean
  /** Skips the Live Preview check; the tests of the edits alone use it. */
  liveCheck?: boolean
}

export type InitResult = { code: number; lines: string[] }

type Change = { after: string; before: string; file: string; message: string }

const rel = (cwd: string, file: string): string => path.relative(cwd, file)

/**
 * The admin components the import map must hold for this config: the controller, and the
 * full-screen view unless the site turned it off. Not knowing the config, both.
 */
export const requiredAdminPaths = (summary: ConfigSummary | null): string[] =>
  summary?.editor
    ? [CONTROLLER_PATH, ...(summary.editor.view ? [VIEW_COMPONENT_PATH] : [])]
    : [...ADMIN_COMPONENT_PATHS]

/**
 * Writes `text` to a temporary file beside `file` and renames it into place, so a failed write
 * (a full disk) never leaves `file` half written. A read-only file stays read-only: the write is
 * refused as a direct write would be, and the new file keeps the old one's mode.
 */
export function writeInPlace(file: string, text: string): void {
  const target = existsSync(file) ? realpathSync(file) : file
  const mode = existsSync(target) ? statSync(target).mode & 0o7777 : null
  if (mode !== null) accessSync(target, constants.W_OK)
  const temporary = path.join(
    path.dirname(target),
    `.${path.basename(target)}.visual-editor-${process.pid}.tmp`,
  )
  try {
    writeFileSync(temporary, text)
    if (mode !== null) chmodSync(temporary, mode)
    renameSync(temporary, target)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

const firstLine = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? ''

export const loadTypeScript = (cwd: string): TypeScript => {
  try {
    return createRequire(path.join(cwd, 'package.json'))('typescript') as TypeScript
  } catch {
    throw new Error(
      'This site has no typescript package, which init uses to edit its files. Add it, or make the changes by hand (INSTALL.md).',
    )
  }
}

/** The Payload config: tsconfig's `@payload-config` path, else src/payload.config.ts or payload.config.ts. */
export function findConfig(ts: TypeScript, cwd: string): null | string {
  const tsconfig = path.join(cwd, 'tsconfig.json')
  if (existsSync(tsconfig)) {
    const { config } = ts.parseConfigFileTextToJson(tsconfig, readFileSync(tsconfig, 'utf8')) as {
      config?: { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }
    }
    const target = config?.compilerOptions?.paths?.['@payload-config']?.[0]
    if (target) {
      const file = path.resolve(cwd, config?.compilerOptions?.baseUrl ?? '.', target)
      if (existsSync(file)) return file
    }
  }
  return (
    ['src/payload.config.ts', 'payload.config.ts']
      .map((f) => path.join(cwd, f))
      .find((f) => existsSync(f)) ?? null
  )
}

/** The one layout outside the admin's route group that renders <body>. */
export function findLayouts(cwd: string): string[] {
  const dir = appDir(cwd)
  if (!dir) return []
  const layouts: string[] = []
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '(payload)' && entry.name !== 'node_modules') walk(full)
      } else if (
        /^layout\.(tsx|jsx|ts|js)$/.test(entry.name) &&
        /<body[\s>]/.test(readFileSync(full, 'utf8'))
      ) {
        layouts.push(full)
      }
    }
  }
  walk(dir)
  return layouts
}

/** Routes outside the admin that render the site's `<RenderBlocks>`. */
export function findBlocksRoutes(cwd: string): string[] {
  const dir = appDir(cwd)
  if (!dir) return []
  const routes: string[] = []
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== '(payload)' && entry.name !== 'node_modules') walk(full)
      } else if (/\.(tsx|jsx)$/.test(entry.name) && /<RenderBlocks[\s/>]/.test(readFileSync(full, 'utf8'))) {
        routes.push(full)
      }
    }
  }
  walk(dir)
  return routes.sort()
}

const findImportMap = (cwd: string): string => {
  const dir = appDir(cwd) ?? path.join(cwd, 'src/app')
  return path.join(dir, '(payload)', 'admin', 'importMap.js')
}

/** Files with uncommitted changes, or null when `cwd` isn't in a git repository. */
const dirtyFiles = (cwd: string, files: string[]): null | string[] => {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, stdio: 'pipe' })
  } catch {
    return null
  }
  const out = execFileSync('git', ['status', '--porcelain', '--', ...files], {
    cwd,
    encoding: 'utf8',
  })
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3))
}

/** A unified diff with three lines of context, enough for a reader to apply it by hand. */
export function unifiedDiff(file: string, before: string, after: string): string {
  const a = before.split('\n')
  const b = after.split('\n')
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const ops: { line: string; type: ' ' | '+' | '-' }[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push({ line: a[i]!, type: ' ' })
      i++
      j++
    } else if (j < b.length && (i >= a.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) {
      ops.push({ line: b[j]!, type: '+' })
      j++
    } else {
      ops.push({ line: a[i]!, type: '-' })
      i++
    }
  }
  const out = [`--- a/${file}`, `+++ b/${file}`]
  let k = 0
  while (k < ops.length) {
    if (ops[k]!.type === ' ') {
      k++
      continue
    }
    const start = Math.max(0, k - 3)
    let end = k
    while (end < ops.length) {
      if (ops[end]!.type !== ' ') {
        end++
        continue
      }
      let run = 0
      while (end + run < ops.length && ops[end + run]!.type === ' ') run++
      if (end + run >= ops.length || run > 6) {
        end = Math.min(ops.length, end + 3)
        break
      }
      end += run
    }
    const hunk = ops.slice(start, end)
    const oldStart = ops.slice(0, start).filter((o) => o.type !== '+').length + 1
    const newStart = ops.slice(0, start).filter((o) => o.type !== '-').length + 1
    out.push(
      `@@ -${oldStart},${hunk.filter((o) => o.type !== '+').length} +${newStart},${hunk.filter((o) => o.type !== '-').length} @@`,
      ...hunk.map((o) => `${o.type}${o.line}`),
    )
    k = end
  }
  return out.join('\n')
}

const findingLines = (findings: Finding[], error?: string): string[] => {
  const lines = ['', 'Live Preview check:']
  if (error) lines.push(`  Not checked: ${error}.`)
  if (findings.length === 0 && !error) lines.push('  Nothing found that would stop the editor.')
  for (const f of findings) lines.push(`  ${f.problem}`, `    Fix: ${f.fix}`)
  return lines
}

export function init(options: InitOptions): InitResult {
  const { cwd } = options
  const lines: string[] = []
  const refuse = (...why: string[]): InitResult => ({
    code: 1,
    lines: [...lines, ...why, 'Nothing was changed.'],
  })

  if (!existsSync(path.join(cwd, 'package.json'))) {
    return refuse(`No package.json in ${cwd}. Run init in the site's folder.`)
  }
  const ts = loadTypeScript(cwd)
  const configPath = findConfig(ts, cwd)
  if (!configPath) {
    return refuse(
      'No Payload config found (tsconfig @payload-config, src/payload.config.ts or payload.config.ts).',
    )
  }
  const layouts = findLayouts(cwd)
  const importMap = findImportMap(cwd)

  const edits: { edit: (ts: TypeScript, f: string, t: string) => EditResult; file: string }[] = [
    { edit: addPluginToConfig, file: configPath },
  ]
  const notes: string[] = []
  if (layouts.length === 1) {
    edits.push({ edit: addScriptToLayout, file: layouts[0]! })
  } else {
    notes.push(
      layouts.length === 0
        ? 'No layout renders <body> outside (payload), so <VisualEditorScript /> was not added.'
        : `${layouts.length} layouts render <body> (${layouts.map((l) => rel(cwd, l)).join(', ')}), so <VisualEditorScript /> was not added.`,
      `  Add it by hand to the one the site's pages use, as the last child of <body>:`,
      `  import { VisualEditorScript } from '@strangetech/visual-editor/editable'`,
      `  <VisualEditorScript />`,
    )
  }

  // The sections: <EditableBlocks> around the site's own blocks, where the route has the
  // website template's shape; elsewhere init prints the lines to add
  const blocksRoutes = findBlocksRoutes(cwd)
  for (const file of blocksRoutes) edits.push({ edit: wrapRenderBlocks, file })
  if (blocksRoutes.length === 0) {
    notes.push(`No route renders <RenderBlocks>. ${EDITABLE_BLOCKS_SNIPPET}`)
  }

  for (const { file } of edits) {
    const errors = syntaxErrors(ts, file, readFileSync(file, 'utf8'))
    if (errors.length > 0) {
      return refuse(`${rel(cwd, file)} doesn't parse:`, ...errors.slice(0, 5).map((e) => `  ${e}`))
    }
  }

  const changes: Change[] = []
  const unchanged: string[] = []
  for (const { edit, file } of edits) {
    const before = readFileSync(file, 'utf8')
    let result: EditResult
    try {
      result = edit(ts, file, before)
    } catch (error) {
      return refuse((error as Error).message.replace(`${cwd}${path.sep}`, ''))
    }
    if (result.changed) {
      const errors = syntaxErrors(ts, file, result.text)
      if (errors.length > 0) {
        return refuse(
          `The edit to ${rel(cwd, file)} wouldn't parse (a bug in init):`,
          ...errors.map((e) => `  ${e}`),
        )
      }
      changes.push({ after: result.text, before, file, message: result.message })
      if (result.note) notes.push(`${rel(cwd, file)}: ${result.note}`)
    } else {
      unchanged.push(`  ${rel(cwd, file)}: ${result.message}`)
    }
  }
  // The site's own Payload reads the config at most once per state of it: before the edits for
  // a run with nothing to edit, after them for a run that regenerates the map
  let summary: ConfigSummary | Error | undefined
  const readSummary = (): ConfigSummary | Error => {
    if (summary === undefined) {
      try {
        summary = readConfigSummary(cwd, configPath)
      } catch (error) {
        summary = error instanceof Error ? error : new Error(String(error))
      }
    }
    return summary
  }
  const required = (): string[] => {
    const read = readSummary()
    return requiredAdminPaths(read instanceof Error ? null : read)
  }

  const mapText = existsSync(importMap) ? readFileSync(importMap, 'utf8') : ''
  const mapCurrent =
    changes.length === 0 && mapText.includes(CONTROLLER_PATH)
      ? required().every((entry) => mapText.includes(entry))
      : false
  const regenerate = changes.length > 0 || !mapCurrent

  const targets = [
    ...edits.map((e) => e.file),
    ...(regenerate && existsSync(importMap) ? [importMap] : []),
  ]
  const dirty = dirtyFiles(
    cwd,
    targets.map((f) => rel(cwd, f)),
  )
  if (!options.force && !options.dryRun && regenerate) {
    if (dirty === null) {
      return refuse(
        `${cwd} is not in a git repository, so init can't tell whether its edits would overwrite your own.`,
        'Commit the site to git first, or run again with --force.',
      )
    }
    if (dirty.length > 0) {
      return refuse(
        'These files have uncommitted changes:',
        ...dirty.map((f) => `  ${f}`),
        'Commit or stash them first, or run again with --force.',
      )
    }
  }

  if (options.dryRun) {
    lines.push(
      changes.length > 0 || regenerate
        ? 'Dry run: nothing written. init would make these changes:'
        : 'Dry run: nothing to change.',
    )
    for (const c of changes) lines.push('', unifiedDiff(rel(cwd, c.file), c.before, c.after))
    if (regenerate)
      lines.push('', `${rel(cwd, importMap)}: regenerated by payload generate:importmap`)
    lines.push(...unchanged, ...notes)
  } else if (!regenerate) {
    lines.push(
      'Nothing to change: the plugin, the script and the import map are already in place.',
      ...unchanged,
      ...notes,
    )
  } else {
    const mapBefore = existsSync(importMap) ? readFileSync(importMap, 'utf8') : null
    const written: Change[] = []
    let stage: 'generate' | 'missing' | 'write' = 'write'
    try {
      for (const c of changes) {
        writeInPlace(c.file, c.after)
        written.push(c)
      }
      stage = 'generate'
      execFileSync(process.execPath, [payloadBin(cwd), 'generate:importmap'], {
        cwd,
        env: { ...process.env, NODE_OPTIONS: '--no-deprecation' },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 120_000,
      })
      stage = 'missing'
      // The config as it now is: the edits may have added the plugin
      summary = undefined
      const map = readFileSync(importMap, 'utf8')
      const missing = required().filter((entry) => !map.includes(entry))
      if (missing.length > 0) {
        throw new Error(`the regenerated import map has no ${missing.join(', ')}`)
      }
    } catch (error) {
      // Every file is put back that can be; one that can't is named, after the first error
      const unrestored: string[] = []
      const putBack = (file: string, restore: () => void): void => {
        try {
          restore()
        } catch (restoreError) {
          unrestored.push(`Couldn't put back ${rel(cwd, file)}: ${firstLine(restoreError)}`)
        }
      }
      for (const c of [...written].reverse()) putBack(c.file, () => writeInPlace(c.file, c.before))
      if (stage !== 'write') {
        putBack(importMap, () =>
          mapBefore !== null ? writeInPlace(importMap, mapBefore) : rmSync(importMap, { force: true }),
        )
      }
      const stderr =
        (error as { stderr?: Buffer }).stderr?.toString().trim().split('\n').slice(-3) ?? []
      const what = {
        generate: 'payload generate:importmap failed',
        missing: 'The import map is incomplete',
        write: 'Writing the edits failed',
      }[stage]
      const why = [
        `${what}, so the edits were undone: ${firstLine(error)}`,
        ...stderr.map((l) => `  ${l}`),
      ]
      if (unrestored.length > 0) {
        return {
          code: 1,
          lines: [
            ...lines,
            ...why,
            ...unrestored,
            'Check those files with git diff: they may hold the edits, or be empty.',
          ],
        }
      }
      return refuse(...why)
    }
    lines.push('visual-editor init changed:')
    for (const c of changes) lines.push(`  ${rel(cwd, c.file)}: ${c.message}`)
    lines.push(
      `  ${rel(cwd, importMap)}: regenerated with the editor's admin components`,
      ...unchanged,
      ...notes,
    )
  }

  if (options.liveCheck !== false) {
    const { error, findings } = liveCheck(cwd, configPath, () => {
      const read = readSummary()
      if (read instanceof Error) throw read
      return read
    })
    lines.push(...findingLines(findings, error))
  }
  return { code: 0, lines }
}
