#!/usr/bin/env node
/**
 * Releases @strangetech/visual-editor to npm.
 *
 *   node scripts/release.mjs             dry run: build, pack, npm publish --dry-run
 *   node scripts/release.mjs --publish   publish, then tag the source commit
 *
 * --publish runs only in GitHub Actions, from .github/workflows/release.yml on main, which the
 * maintainer starts by hand. Never publish from a laptop. npm's trusted publisher for the package
 * names that workflow, so the run needs no token (OIDC). The first publish of a new package has no trusted
 * publisher yet, so it reads a one-day token from NPM_BOOTSTRAP_TOKEN; once the package is on npm,
 * a run with that secret still set refuses, so the token can't outlive the first publish.
 *
 * What goes to npm is the folder `packRelease` writes: the pnpm-packed package with publishConfig
 * applied and no scripts. The tag `visual-editor-v<version>` marks the commit it was built from.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The repo root is the package
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** GitHub logins that may publish. Anyone with write access can start the workflow. */
export const RELEASERS = ['LeviStrange']

/** npm's trusted publishing needs this CLI or later. */
export const MIN_NPM = [11, 5, 1]

/** Runs git in the repo and returns its trimmed output; '' when stdio sends the output elsewhere. */
export function runGit(gitArgs, opts = {}) {
  const out = execFileSync('git', gitArgs, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  return (out ?? '').trim()
}

/** True when `version` (x.y.z, any suffix ignored) is at least `min`. */
export function atLeast(version, min) {
  const parts = version.split(/[.-]/).slice(0, 3).map(Number)
  for (let i = 0; i < 3; i++) {
    if (parts[i] !== min[i]) return parts[i] > min[i]
  }
  return true
}

/**
 * Why this release must stop before anything is published, or null to go ahead. The npm and tag
 * checks apply to dry runs too, so a dry run on main says when the version needs a bump.
 */
export function releaseRefusal({ publish, env, headIsOriginMain, npmVersion, onNpm, packageOnNpm, tagExists, name, version }) {
  const tag = `visual-editor-v${version}`
  if (publish) {
    if (env.GITHUB_ACTIONS !== 'true') {
      return 'Publishing runs in GitHub Actions only: start "Release" on main. Without --publish this is a dry run.'
    }
    const starters = [env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR ?? env.GITHUB_ACTOR]
    if (!starters.every((login) => RELEASERS.includes(login))) {
      return `Only ${RELEASERS.join(', ')} can publish, and this run was started by ${env.GITHUB_TRIGGERING_ACTOR ?? env.GITHUB_ACTOR ?? 'no one GitHub named'}. Untick publish for a dry run.`
    }
    if (env.GITHUB_REF !== 'refs/heads/main' || !headIsOriginMain) {
      return `A release is built from main, and this run is on ${env.GITHUB_REF ?? 'an unknown ref'}. Start it on main.`
    }
    if (!atLeast(npmVersion, MIN_NPM)) {
      return `npm ${npmVersion} can't use trusted publishing; it needs ${MIN_NPM.join('.')} or later.`
    }
    if (env.NPM_BOOTSTRAP_TOKEN && packageOnNpm) {
      return `${name} is already on npm, so it publishes through its trusted publisher. Delete the NPM_BOOTSTRAP_TOKEN secret and run again.`
    }
  }
  if (onNpm) {
    return `${name}@${version} is already on npm. Bump the version in package.json.`
  }
  if (tagExists) {
    return `${tag} already exists, but ${version} isn't on npm. Bump the version, or delete the tag if no release used it.`
  }
  return null
}

/**
 * Whether npm has this exact version, or with no version any version of the package. A package npm
 * has never seen answers E404.
 */
export function onNpm(name, version, run = execFileSync) {
  try {
    const out = run('npm', ['view', version ? `${name}@${version}` : name, 'version', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return (out ?? '').trim() !== ''
  } catch (error) {
    if (/E404/.test(`${error.stderr ?? ''}${error.stdout ?? ''}${error.message ?? ''}`)) return false
    throw error
  }
}

/**
 * Tags the source commit and pushes the tag, after npm has the version. Returns null, or what to
 * run on the Mac to finish the release: npm can't be undone, so a failure here only needs the tag.
 */
export function tagSource({ git, tag, head, name, version }) {
  try {
    git(['tag', '--annotate', tag, head, '-m', `${name} ${version}`])
    git(['push', 'origin', `refs/tags/${tag}`], { stdio: 'inherit' })
    return null
  } catch (error) {
    return [
      `${name}@${version} is on npm, but the tag wasn't pushed: ${error.message}`,
      'Tag the release from the Mac, on an up-to-date checkout:',
      `  git fetch origin && git tag -a ${tag} ${head} -m "${name} ${version}" && git push origin ${tag}`,
    ].join('\n')
  }
}

async function main() {
  const args = process.argv.slice(2)
  const publish = args.includes('--publish')
  const unknown = args.filter((a) => a !== '--publish')
  if (unknown.length > 0) {
    console.error(`Unknown option ${unknown[0]}. The only option is --publish.`)
    process.exit(2)
  }

  const git = runGit
  const fail = (message) => {
    console.error(message)
    process.exit(1)
  }

  const { version, name } = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'))
  const tag = `visual-editor-v${version}`
  const head = git(['rev-parse', 'HEAD'])

  if (git(['status', '--porcelain'])) {
    fail('The repo has uncommitted changes. The release is built from the working tree, so commit or discard them first.')
  }

  git(['fetch', 'origin', 'main', '--tags', '--quiet'])
  const npmVersion = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim()
  const refusal = releaseRefusal({
    publish,
    env: process.env,
    headIsOriginMain: head === git(['rev-parse', 'origin/main']),
    npmVersion,
    onNpm: onNpm(name, version),
    packageOnNpm: onNpm(name),
    tagExists: Boolean(git(['tag', '--list', tag]) || git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])),
    name,
    version,
  })
  if (refusal) fail(refusal)

  console.log(`Building ${name} ${version} from ${head.slice(0, 7)}, npm ${npmVersion}`)
  execFileSync('pnpm', ['build'], { cwd: repo, stdio: 'inherit' })
  const { packRelease } = await import('./build.mjs')

  const scratch = mkdtempSync(path.join(os.tmpdir(), 'visual-editor-release-'))
  const packed = path.join(scratch, 'package')
  try {
    packRelease({ outDir: packed })

    const npmArgs = ['publish', packed, '--access', 'public']
    if (!publish) npmArgs.push('--dry-run')
    // The first publish only. npm expands ${NPM_BOOTSTRAP_TOKEN} from the environment when it reads
    // the file, so the token itself is never written out. Later publishes go through the trusted
    // publisher, with no secret set.
    if (publish && process.env.NPM_BOOTSTRAP_TOKEN) {
      const npmrc = path.join(scratch, 'npmrc')
      writeFileSync(npmrc, '//registry.npmjs.org/:_authToken=${NPM_BOOTSTRAP_TOKEN}\n', { mode: 0o600 })
      npmArgs.push('--userconfig', npmrc)
      console.log('Publishing with NPM_BOOTSTRAP_TOKEN. Delete that secret once the trusted publisher is set.')
    }
    execFileSync('npm', npmArgs, { cwd: scratch, stdio: 'inherit' })
  } finally {
    rmSync(scratch, { force: true, recursive: true })
  }

  if (!publish) {
    console.log(`\nDry run: nothing published, no tag made. With --publish, in the release workflow on main, this publishes ${name}@${version} and tags ${head.slice(0, 7)} as ${tag}.`)
    return
  }

  const tagFailure = tagSource({ git, tag, head, name, version })
  if (tagFailure) fail(tagFailure)
  console.log(`\nPublished ${name}@${version} and pushed ${tag} on ${head.slice(0, 7)}.`)
}

// Run as a script, not when a test imports it
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await main()
}
