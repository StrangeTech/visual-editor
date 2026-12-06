#!/usr/bin/env node
/**
 * The `visual-editor` command: `init` and `check`.
 */
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { check } from './check'
import { init } from './init'

const USAGE = `Usage: visual-editor init [--dry-run] [--force] [--cwd <dir>]
       visual-editor check --url <address> [--email <email>] [--json] [--cwd <dir>]

  init        Add the Strange Tech Visual Editor to this Payload site: the plugin in the
              Payload config, <VisualEditorScript /> in the frontend layout, <EditableBlocks>
              around the page's blocks, and the import map. Then checks Live Preview.
  --dry-run   Print the changes as a diff and write nothing.
  --force     Edit files that have uncommitted changes.

  check       List each page's fields by whether an editor can click them on the page:
              marked by hand, marked automatically, not marked, or not shown. Exits with 1
              when a field is shown but not marked. Needs the site running at --url, and
              signs in as --email (or VISUAL_EDITOR_EMAIL) with VISUAL_EDITOR_PASSWORD.
  --json      Print the result as JSON.

  --cwd       The site's folder, if not this one.`

export function main(argv: string[]): number {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    console.log(USAGE)
    return command ? 0 : 2
  }
  if (command !== 'init' && command !== 'check') {
    console.error(`Unknown command "${command}".\n\n${USAGE}`)
    return 2
  }
  let cwd = process.cwd()
  let dryRun = false
  let force = false
  let json = false
  let url: string | undefined
  let email: string | undefined
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (command === 'init' && arg === '--dry-run') dryRun = true
    else if (command === 'init' && arg === '--force') force = true
    else if (command === 'check' && arg === '--json') json = true
    else if (command === 'check' && arg === '--url' && rest[i + 1]) url = rest[++i]
    else if (command === 'check' && arg === '--email' && rest[i + 1]) email = rest[++i]
    else if (arg === '--cwd' && rest[i + 1]) cwd = path.resolve(rest[++i]!)
    else {
      console.error(`Unknown option "${arg}".\n\n${USAGE}`)
      return 2
    }
  }
  try {
    const result = command === 'init' ? init({ cwd, dryRun, force }) : check({ cwd, email, json, url })
    const out = result.code === 0 || (command === 'check' && result.code === 1) ? console.log : console.error
    out(result.lines.join('\n'))
    return result.code
  } catch (error) {
    console.error((error as Error).message)
    return 1
  }
}

// Run as the bin (npm links it, pnpm writes a shim that runs this file), not when imported
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2))
}
