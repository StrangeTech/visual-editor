/*
 * Run by `visual-editor check` under the site's own `payload run`, which loads the site's .env and
 * transpiles its TypeScript config:
 *   payload run <this file> <config path> <out file>
 * with the site's address, and the email and password to sign in with, in the environment
 * (VISUAL_EDITOR_CHECK_URL, VISUAL_EDITOR_EMAIL, VISUAL_EDITOR_PASSWORD), never on the command line.
 *
 * For each document of each collection the editor is on for, it reads the draft, opens the
 * document's Live Preview URL on the running site signed in (so the site's own preview route
 * turns on draft mode), parses the HTML with jsdom, runs automatic markup over it as the page
 * script would, and writes each field's status as JSON.
 */
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { PageCheck } from '../check/contract'
import type { AutoBlockLike } from '../core/auto/candidates'

import { checkPage } from '../check/contract'
import { livePreviewURL, localRequest } from './check'
import { CONTROLLER_PATH, VISUAL_EDITOR_CONFIG_KEY } from '../plugin'

export type CheckedDocument = PageCheck & {
  collection: string
  id: number | string
  /** The page's path on the site, after the preview route's redirect. */
  page?: string
  /** Why it couldn't be checked. */
  problem?: string
  title: string
}

type AnyRecord = Record<string, any>

/** jsdom has no layout: an element counts as drawn unless it, or an element around it, is hidden. */
const isVisible = (element: Element): boolean =>
  !element.closest(
    '[hidden], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [style*="visibility: hidden"]',
  )

/**
 * The draft page's HTML: follows the preview route's redirects by hand, signed in, keeping the
 * cookies it sets (Next's draft-mode cookie among them). Every request goes to `base`, the site
 * the person named. Errors name the path only: a preview URL can carry a secret in its query.
 */
async function fetchDraft(
  start: string,
  base: URL,
  token: string,
): Promise<{ html: string; url: URL }> {
  const cookies = new Map<string, string>()
  const first = new URL(start, base)
  let url = new URL(`${first.pathname}${first.search}`, base)
  for (let hop = 0; hop < 6; hop++) {
    const response = await fetch(url, {
      headers: {
        Authorization: `JWT ${token}`,
        Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      redirect: 'manual',
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0] ?? ''
      const at = pair.indexOf('=')
      if (at > 0) cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1))
    }
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, url)
      url = new URL(`${next.pathname}${next.search}`, base)
      continue
    }
    if (!response.ok) throw new Error(`${url.pathname} answered ${response.status}`)
    return { html: await response.text(), url }
  }
  throw new Error(`${first.pathname} redirected more than five times`)
}

const [configPath, outFile] = process.argv.slice(2)

try {
  if (!configPath || !outFile)
    throw new Error('usage: payload run checkRun <config path> <out file>')
  const siteRequire = createRequire(path.join(process.cwd(), 'package.json'))
  const payloadModule = (await import(
    pathToFileURL(siteRequire.resolve('payload')).href
  )) as AnyRecord
  const { getPayload } = payloadModule
  let JSDOM: new (html: string, options: { url: string }) => { window: AnyRecord }
  try {
    ;({ JSDOM } = siteRequire('jsdom'))
  } catch {
    throw new Error(
      "check reads each page with jsdom, which this site doesn't have. Add it: pnpm add -D jsdom",
    )
  }

  const base = new URL(process.env.VISUAL_EDITOR_CHECK_URL ?? '')
  const mod = (await import(pathToFileURL(configPath).href)) as { default: unknown }
  const payload = await getPayload({ config: await mod.default })
  const config = payload.config as AnyRecord
  const runtime = config.admin?.custom?.[VISUAL_EDITOR_CONFIG_KEY] as
    undefined | { collections: string[] }
  if (!runtime) {
    throw new Error(
      'The visual editor is not in this Payload config, or VISUAL_EDITOR=off. Run visual-editor init first.',
    )
  }
  const { token, user } = await payload.login({
    collection: config.admin.user,
    data: { email: process.env.VISUAL_EDITOR_EMAIL, password: process.env.VISUAL_EDITOR_PASSWORD },
  })
  const req = (await localRequest(payloadModule, payload, user)) as AnyRecord
  const blocksMap = Object.fromEntries(
    ((config.blocks ?? []) as AutoBlockLike[]).map((block) => [block.slug, block]),
  )

  const documents: CheckedDocument[] = []
  for (const slug of runtime.collections) {
    const collection = payload.collections[slug].config as AnyRecord
    const controller = (
      (collection.admin?.components?.edit?.beforeDocumentControls ?? []) as AnyRecord[]
    ).find((component) => typeof component === 'object' && component?.path === CONTROLLER_PATH)
    const auto = controller?.clientProps?.auto === true
    const titleField = collection.admin?.useAsTitle ?? 'id'
    const { docs } = await payload.find({
      collection: slug,
      depth: 1,
      draft: true,
      // As the signed-in editor: the visual editor never reads past access control
      overrideAccess: false,
      pagination: false,
      user,
    })
    for (const data of docs as AnyRecord[]) {
      const entry: CheckedDocument = {
        collection: slug,
        fields: [],
        id: data.id,
        rows: [],
        title: String(data[titleField] ?? data.id),
      }
      documents.push(entry)
      try {
        const url = await livePreviewURL({ collection, config, data, req })
        if (!url) {
          entry.problem = 'it has no Live Preview URL'
          continue
        }
        const draft = await fetchDraft(url, base, token)
        entry.page = draft.url.pathname
        const dom = new JSDOM(draft.html, { url: draft.url.href })
        Object.assign(
          entry,
          checkPage({
            auto,
            blocksMap,
            data,
            doc: dom.window.document as Document,
            fields: collection.fields,
            isVisible,
            scope: `collection:${slug};id:${data.id}`,
          }),
        )
        dom.window.close()
      } catch (error) {
        entry.problem = error instanceof Error ? error.message : String(error)
      }
    }
  }
  writeFileSync(outFile, JSON.stringify({ documents }))
  process.exit(0)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
