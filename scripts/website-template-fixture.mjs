#!/usr/bin/env node
/**
 * A fresh Payload website template with the visual editor installed, for the CLI tests and the
 * e2e suite.
 *
 *   node scripts/website-template-fixture.mjs
 *     Makes .fixtures/website from nothing, database included: create-payload-app 3.96.0's
 *     (FIXTURE_PAYLOAD_VERSION picks another) website template on Postgres, installed with pnpm,
 *     then the packed package from a tarball,
 *     `visual-editor init`, a production build and the template's own seed. Each step is a
 *     commit in the fixture's own git repo; the tag `installed` is the state before init, which
 *     the CLI tests copy.
 *
 * The database is FIXTURE_DATABASE_URI, by default visual_editor_fixture on the repo's
 * Docker Postgres (docker-compose.yml's development credentials). The script drops and recreates
 * it, so it refuses a name that doesn't end in `_fixture` unless FIXTURE_DROP_ANY_DATABASE=1.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { packTarball } from './build.mjs'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixtures = path.join(repo, '.fixtures')
const site = path.join(fixtures, 'website')
// FIXTURE_PAYLOAD_VERSION tries another Payload release: the weekly watch sets it
const PAYLOAD_VERSION = process.env.FIXTURE_PAYLOAD_VERSION ?? '3.96.0'
const CREATE_PAYLOAD_APP = `create-payload-app@${PAYLOAD_VERSION}`
// The Postgres container psql runs in; empty runs the psql on PATH instead, as on GitHub's runners
const POSTGRES_CONTAINER = process.env.FIXTURE_POSTGRES_CONTAINER ?? 'visual-editor-postgres-1'
const DATABASE_URI =
  process.env.FIXTURE_DATABASE_URI ?? 'postgres://postgres:postgres@127.0.0.1:5435/visual_editor_fixture'
const PORT = process.env.E2E_FIXTURE_PORT ?? process.env.E2E_PORT ?? '5900'
export const FIXTURE_EDITOR = { email: 'editor@fixture.test', password: 'fixture-editor-20' }

const step = (message) => console.log(`\n# ${message}`)

const run = (command, args, opts = {}) => {
  const result = spawnSync(command, args, { encoding: 'utf8', stdio: opts.capture ? 'pipe' : 'inherit', ...opts })
  if (result.status !== 0) {
    if (opts.capture) process.stderr.write(`${result.stdout ?? ''}${result.stderr ?? ''}`)
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`)
  }
  return opts.capture ? `${result.stdout ?? ''}${result.stderr ?? ''}` : ''
}

const git = (args, cwd = site) => run('git', args, { capture: true, cwd }).trim()

/** Commits everything in the fixture's own repo, if anything changed. */
const commit = (message) => {
  git(['add', '-A'])
  if (git(['status', '--porcelain'])) git(['commit', '-qm', message, '--no-verify'])
}

/** The checkout's path and the home folder out of command output kept in a log. */
const scrub = (text) =>
  text.split(repo).join('<repo>').split(process.env.HOME ?? '\u0000').join('~')

/**
 * Sets Payload and every package released with it to `version`. create-payload-app puts in the
 * newest release whatever its own version is, so an older one would go untested unnoticed.
 */
export const pinPayload = (pkg, version) => {
  for (const deps of [pkg.dependencies, pkg.devDependencies]) {
    for (const name of Object.keys(deps ?? {})) {
      if (name === 'payload' || name.startsWith('@payloadcms/')) {
        deps[name] = version
      }
    }
  }
  return pkg
}

const createTemplate = (parent, name) => {
  mkdirSync(parent, { recursive: true })
  run(
    'npx',
    [
      '-y',
      CREATE_PAYLOAD_APP,
      '-n',
      name,
      '-t',
      'website',
      '--db',
      'postgres',
      '--db-connection-string',
      DATABASE_URI,
      '--no-deps',
      '--no-agent',
      '--no-git',
    ],
    { capture: true, cwd: parent },
  )
  const dir = path.join(parent, name)
  // The pnpm this repo uses (package.json packageManager), so pnpm 10 switches to it here too
  const pkg = pinPayload(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')), PAYLOAD_VERSION)
  pkg.packageManager = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')).packageManager
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
  return dir
}

/**
 * The database the script may drop: its name ends in `_fixture`, or FIXTURE_DROP_ANY_DATABASE=1
 * says another is meant. Only letters, digits and underscores, since the name goes into SQL.
 */
export function fixtureDatabaseName(uri, env = process.env) {
  const name = decodeURIComponent(new URL(uri).pathname.slice(1))
  if (!/^[A-Za-z0-9_]+$/.test(name)) {
    throw new Error(`FIXTURE_DATABASE_URI names the database "${name}". Use letters, digits and underscores only.`)
  }
  if (!name.endsWith('_fixture') && env.FIXTURE_DROP_ANY_DATABASE !== '1') {
    throw new Error(
      `FIXTURE_DATABASE_URI names the database "${name}", which doesn't end in _fixture. ` +
        'The fixture script drops and recreates it, so it refuses. ' +
        'Name a database ending in _fixture, or set FIXTURE_DROP_ANY_DATABASE=1 if you mean to drop this one.',
    )
  }
  return name
}

const resetDatabase = () => {
  const url = new URL(DATABASE_URI)
  const name = fixtureDatabaseName(DATABASE_URI)
  // psql from the repo's Postgres container, so nothing needs installing locally
  const sql = (q) =>
    POSTGRES_CONTAINER
      ? run('docker', ['exec', POSTGRES_CONTAINER, 'psql', '-U', url.username, '-d', 'postgres', '-c', q], { capture: true })
      : run('psql', ['-h', url.hostname, '-p', url.port || '5432', '-U', url.username, '-d', 'postgres', '-c', q], {
          capture: true,
          env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
        })
  sql(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  sql(`CREATE DATABASE "${name}"`)
}

const EDITOR_SCRIPT = `// Written by the visual editor's scripts/website-template-fixture.mjs: the editor the tests sign in as.
import config from '@payload-config'
import { getPayload } from 'payload'

const payload = await getPayload({ config })
const email = '${FIXTURE_EDITOR.email}'
// overrideAccess: 4.0.0-beta.12 refused this script's create without it ("You are not allowed")
const found = await payload.find({ collection: 'users', limit: 1, overrideAccess: true, where: { email: { equals: email } } })
if (found.docs.length === 0) {
  await payload.create({
    collection: 'users',
    data: { email, name: 'Fixture Editor', password: '${FIXTURE_EDITOR.password}' },
    overrideAccess: true,
  })
}
process.exit(0)
`

/**
 * The template's own seed runs inside a request (POST /next/seed, signed in): its hooks
 * revalidate pages, which Next allows only there. So it runs against the built site.
 */
async function seedThroughSite() {
  const base = `http://localhost:${PORT}`
  // Its own process group, so stopping it stops next-server too
  const server = spawn('pnpm', ['start', '--port', PORT], { cwd: site, detached: true, stdio: 'ignore' })
  try {
    const deadline = Date.now() + 120_000
    for (;;) {
      try {
        if ((await fetch(`${base}/admin`)).status < 500) break
      } catch {
        // not listening yet
      }
      if (Date.now() > deadline) throw new Error(`The fixture didn't start on ${base}`)
      await new Promise((r) => setTimeout(r, 1000))
    }
    const login = await fetch(`${base}/api/users/login`, {
      body: JSON.stringify(FIXTURE_EDITOR),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    })
    const { token } = await login.json()
    if (!token) throw new Error(`Sign-in failed: ${login.status}`)
    const seeded = await fetch(`${base}/next/seed`, {
      headers: { Authorization: `JWT ${token}`, Origin: base },
      method: 'POST',
    })
    if (!seeded.ok) throw new Error(`POST /next/seed answered ${seeded.status}: ${await seeded.text()}`)
    console.log('Seeded through POST /next/seed')
  } finally {
    process.kill(-server.pid, 'SIGTERM')
  }
}

async function prepare() {
  // Before anything is removed: a database this script may not drop stops it here
  fixtureDatabaseName(DATABASE_URI)
  step(`Creating the website template (${CREATE_PAYLOAD_APP}), with an empty database`)
  rmSync(site, { force: true, recursive: true })
  resetDatabase()
  createTemplate(fixtures, 'website')
  git(['init', '-q', '-b', 'main'])
  commit('fixture: create-payload-app website template')

  // The address the tests serve it on; .env is untracked, so this never shows as a change
  const envFile = path.join(site, '.env')
  writeFileSync(
    envFile,
    readFileSync(envFile, 'utf8').replace(/^NEXT_PUBLIC_SERVER_URL=.*$/m, `NEXT_PUBLIC_SERVER_URL=http://localhost:${PORT}`),
  )

  step('Installing the template with pnpm')
  run('pnpm', ['install', '--ignore-workspace', '--reporter=append-only'], { cwd: site })
  commit('fixture: pnpm install')

  step('Building and packing @strangetech/visual-editor')
  run('pnpm', ['build'], { cwd: repo })
  const tarball = path.join(fixtures, 'strangetech-visual-editor.tgz')
  rmSync(tarball, { force: true })
  packTarball({ outFile: tarball })

  step('Installing the packed package')
  const log = run('pnpm', ['add', `file:${tarball}`, '--ignore-workspace', '--reporter=append-only'], { capture: true, cwd: site })
  writeFileSync(path.join(fixtures, 'fixture-install-tarball.log'), scrub(log))
  commit('fixture: install @strangetech/visual-editor')
  git(['tag', 'installed'])

  step('visual-editor init')
  // The template ships its own import map; init regenerates it with the editor's components
  const init = run('pnpm', ['exec', 'visual-editor', 'init'], { capture: true, cwd: site })
  process.stdout.write(init)
  commit('fixture: visual-editor init')

  step('Adding the editor the tests sign in as')
  writeFileSync(path.join(site, 'fixture-editor.ts'), EDITOR_SCRIPT)
  run('pnpm', ['payload', 'run', 'fixture-editor.ts'], { cwd: site })
  commit('fixture: editor script')

  step(`Building for production (served on port ${PORT})`)
  run('pnpm', ['build'], { cwd: site, env: { ...process.env, NEXT_PUBLIC_SERVER_URL: `http://localhost:${PORT}` } })

  step('Seeding')
  await seedThroughSite()
  console.log(`\nReady: ${path.relative(repo, site)}. Serve it with: pnpm --dir ${path.relative(repo, site)} start --port ${PORT}`)
}

// Run as a script, not when a test imports it
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [command] = process.argv.slice(2)
  if (!command) {
    await prepare()
  } else {
    console.error(`Unknown command ${command}`)
    process.exit(2)
  }
}
