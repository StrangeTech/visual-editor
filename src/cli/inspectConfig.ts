/*
 * Run by `visual-editor init` under the site's own `payload run`, which loads the site's .env and
 * transpiles its TypeScript config. Writes what the Live Preview check needs as JSON:
 *   payload run <this file> <config path> <out file>
 */
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import type { CollectionSummary, ConfigSummary } from './liveCheck'

type LivePreview = { collections?: string[]; url?: unknown }
type CollectionLike = {
  admin?: { livePreview?: LivePreview }
  slug: string
  upload?: unknown
  versions?: false | { drafts?: unknown }
}
type ConfigLike = {
  admin?: { custom?: Record<string, unknown>; livePreview?: LivePreview }
  collections?: CollectionLike[]
}

// The plugin's runtime snapshot (plugin/index.ts VISUAL_EDITOR_CONFIG_KEY); not imported, so this
// script loads nothing of the plugin's
const RUNTIME_KEY = '@strangetech/visual-editor'

const [configPath, outFile] = process.argv.slice(2)

try {
  if (!configPath || !outFile) {
    throw new Error('usage: payload run inspectConfig <config path> <out file>')
  }
  const mod = (await import(pathToFileURL(configPath).href)) as { default: ConfigLike | Promise<ConfigLike> }
  const config = await mod.default
  const root = config.admin?.livePreview
  const collections: CollectionSummary[] = (config.collections ?? []).map((c) => ({
    drafts: Boolean(c.versions && c.versions.drafts),
    livePreview: Boolean(c.admin?.livePreview?.url || (root?.url && root.collections?.includes(c.slug))),
    slug: c.slug,
    upload: Boolean(c.upload),
  }))
  // What the plugin turned on, so init knows which admin components the import map needs
  const runtime = config.admin?.custom?.[RUNTIME_KEY] as undefined | { view?: unknown }
  const editor: ConfigSummary['editor'] = runtime ? { view: Boolean(runtime.view) } : null
  writeFileSync(outFile, JSON.stringify({ collections, editor } satisfies ConfigSummary))
  process.exit(0)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
