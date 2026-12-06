/**
 * `visual-editor check`: against a running site, lists each document's fields by status:
 * marked by hand, marked automatically, not marked (shown on the page but an editor can't click
 * it), or not shown. Exit code 1 when anything is not marked.
 *
 * It runs under the site's own `payload run` (checkRun.ts), which reads each draft and the
 * collection's Live Preview URL, and signs in with an email given here and a password from the
 * environment, never the command line.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { FieldStatus } from '../check/contract'
import type { CheckedDocument } from './checkRun'

import { findConfig, loadTypeScript } from './init'
import { payloadBin } from './liveCheck'

export type CheckOptions = {
  cwd: string
  /** The email to sign in with; else VISUAL_EDITOR_EMAIL. */
  email?: string
  env?: NodeJS.ProcessEnv
  json?: boolean
  /** The running site, e.g. http://localhost:3000. */
  url?: string
}

export type CheckResult = { code: number; lines: string[] }

/** The request factories of the site's `payload` module: Payload 3 has the first, 4 the second. */
export type PayloadRequestFactories = {
  createLocalReq?: (options: { user: unknown }, payload: unknown) => Promise<unknown>
  createPayloadRequest?: (options: { payload: unknown; user: unknown }) => Promise<unknown>
}

/**
 * A Local API request made as `user`, for reading drafts within access control. Payload 4
 * replaced createLocalReq with createPayloadRequest: use whichever the site's Payload has.
 */
export async function localRequest(
  payloadModule: PayloadRequestFactories,
  payload: unknown,
  user: unknown,
): Promise<unknown> {
  const { createLocalReq, createPayloadRequest } = payloadModule
  if (createLocalReq) {
    return createLocalReq({ user }, payload)
  }
  if (createPayloadRequest) {
    return createPayloadRequest({ payload, user })
  }
  throw new Error(
    "This site's Payload has neither createLocalReq nor createPayloadRequest, so check can't read drafts as the signed-in editor.",
  )
}

const runScript = (): string => {
  const here = fileURLToPath(import.meta.url)
  return path.join(path.dirname(here), `checkRun${path.extname(here)}`)
}

const isProblem = (status: FieldStatus): boolean => status === 'not marked'

/** The report in plain words: one line per field, a section list, and what needs doing. */
export function formatCheck(documents: CheckedDocument[]): { code: number; lines: string[] } {
  const lines: string[] = []
  let notMarked = 0
  let unchecked = 0
  for (const doc of documents) {
    lines.push(`${doc.collection} "${doc.title}" (id ${doc.id})${doc.page ? `, ${doc.page}` : ''}`)
    if (doc.problem) {
      unchecked++
      lines.push(`  Not checked: ${doc.problem}.`)
      continue
    }
    for (const field of doc.fields) lines.push(`  ${field.path}: ${field.status}`)
    for (const row of doc.rows) lines.push(`  ${row.path} (section): ${row.status}`)
    notMarked += [...doc.fields, ...doc.rows].filter((f) => isProblem(f.status)).length
  }
  lines.push('')
  if (documents.length === 0) lines.push('No documents to check.')
  else if (notMarked === 0) lines.push('Every field shown on these pages can be clicked.')
  else {
    lines.push(
      `${notMarked} shown on the page but not marked, so an editor can't click ${notMarked === 1 ? 'it' : 'them'}.`,
      '  Fix: mark each with edit.field, or make its words or image appear once on the page.',
    )
  }
  if (unchecked > 0) lines.push(`${unchecked} not checked: see the lines above.`)
  return { code: notMarked > 0 || unchecked > 0 ? 1 : 0, lines }
}

type AnyRecord = Record<string, any>

/**
 * A document's Live Preview URL, as Payload's admin works it out (`handleLivePreview` in
 * @payloadcms/ui 3.94): on when the root `admin.livePreview` lists the collection or the
 * collection has its own; the collection's settings over the root's; a function called with the
 * arguments Payload passes. Null when there is none.
 */
export async function livePreviewURL({
  collection,
  config,
  data,
  req,
}: {
  collection: AnyRecord
  config: AnyRecord
  data: AnyRecord
  req: AnyRecord
}): Promise<null | string> {
  const root = config.admin?.livePreview as AnyRecord | undefined
  const own = collection.admin?.livePreview as AnyRecord | undefined
  if (!root?.collections?.includes(collection.slug) && !own) return null
  const url = { ...root, ...own }.url
  if (typeof url === 'string') return url || null
  if (typeof url !== 'function') return null
  const result = await url({
    collectionConfig: collection,
    data,
    globalConfig: undefined,
    locale: { code: req.locale, label: '' },
    payload: req.payload,
    req,
  })
  return typeof result === 'string' && result ? result : null
}

export function check(options: CheckOptions): CheckResult {
  const env = options.env ?? process.env
  const fail = (...why: string[]): CheckResult => ({ code: 2, lines: why })
  if (!options.url)
    return fail("check needs the running site's address: --url http://localhost:3000")
  try {
    new URL(options.url)
  } catch {
    return fail(
      `--url ${options.url} is not an address. Give the site's, e.g. http://localhost:3000`,
    )
  }
  const email = options.email ?? env.VISUAL_EDITOR_EMAIL
  if (!email)
    return fail('check signs in to read drafts: give --email, or set VISUAL_EDITOR_EMAIL.')
  if (!env.VISUAL_EDITOR_PASSWORD) {
    return fail(
      'check signs in to read drafts: set VISUAL_EDITOR_PASSWORD (never on the command line).',
    )
  }
  const { cwd } = options
  if (!existsSync(path.join(cwd, 'package.json')))
    return fail(`No package.json in ${cwd}. Run check in the site's folder.`)
  const configPath = findConfig(loadTypeScript(cwd), cwd)
  if (!configPath)
    return fail(
      'No Payload config found (tsconfig @payload-config, src/payload.config.ts or payload.config.ts).',
    )

  const tmp = mkdtempSync(path.join(os.tmpdir(), 'visual-editor-check-'))
  const out = path.join(tmp, 'check.json')
  let documents: CheckedDocument[]
  try {
    execFileSync(process.execPath, [payloadBin(cwd), 'run', runScript(), configPath, out], {
      cwd,
      env: {
        ...env,
        NODE_OPTIONS: '--no-deprecation',
        VISUAL_EDITOR_CHECK_URL: options.url,
        VISUAL_EDITOR_EMAIL: email,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 600_000,
    })
    documents = (JSON.parse(readFileSync(out, 'utf8')) as { documents: CheckedDocument[] })
      .documents
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr
      ?.toString()
      .trim()
      .split('\n')
      .filter(Boolean)
      .pop()
    return fail(
      `check couldn't read the site's pages: ${stderr ?? (error as Error).message.split('\n')[0]}`,
    )
  } finally {
    rmSync(tmp, { force: true, recursive: true })
  }

  const report = formatCheck(documents)
  if (options.json) {
    const notMarked = documents.flatMap((d) =>
      [...d.fields, ...d.rows]
        .filter((f) => isProblem(f.status))
        .map((f) => `${d.collection}/${d.id}:${f.path}`),
    )
    return { code: report.code, lines: [JSON.stringify({ documents, notMarked }, null, 2)] }
  }
  return report
}
