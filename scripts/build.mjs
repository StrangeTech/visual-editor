/**
 * Builds the installable package into dist/, and packs it for a release tag.
 *
 *   node scripts/build.mjs                    build dist/
 *   node scripts/build.mjs --pack <dir>       build, then write the release package into <dir>
 *   node scripts/build.mjs --tarball <file>   build, then write the release package as a .tgz
 *
 * tsc emits one ES module and one declaration per source file, so each file keeps its own
 * 'use client'. The sources import without extensions (bundler resolution); Node's ESM loader
 * needs them, so relative specifiers in the output get `.js` or `/index.js`. The sources stay
 * as they are.
 */
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'src')
const dist = path.join(root, 'dist')
const require = createRequire(import.meta.url)

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\2/g

/** `./foo` → `./foo.js` or `./foo/index.js`, checked against the emitted files. */
export const withExtension = (file, specifier) => {
  if (/\.(c|m)?js$|\.css$|\.json$/.test(specifier)) {
    return specifier
  }
  const target = path.resolve(path.dirname(file), specifier)
  if (existsSync(`${target}.js`)) {
    return `${specifier}.js`
  }
  if (existsSync(path.join(target, 'index.js'))) {
    return `${specifier}/index.js`
  }
  throw new Error(`Can't resolve ${specifier} from ${path.relative(root, file)}`)
}

const rewriteSpecifiers = () => {
  for (const file of walk(dist).filter((f) => f.endsWith('.js') || f.endsWith('.d.ts'))) {
    const before = readFileSync(file, 'utf8')
    const after = before.replace(
      SPECIFIER,
      (_, lead, quote, specifier) => `${lead}${quote}${withExtension(file, specifier)}${quote}`,
    )
    if (after !== before) {
      writeFileSync(file, after)
    }
  }
}

const copyStylesheets = () => {
  for (const file of walk(src).filter((f) => f.endsWith('.css'))) {
    const out = path.join(dist, path.relative(src, file))
    mkdirSync(path.dirname(out), { recursive: true })
    cpSync(file, out)
  }
}

/**
 * The page SDK as one script for <VisualEditorScript />, kept as a string module so it goes
 * wherever the plugin goes: dist/sdk/script.js replaces the stand-in tsc emits from src/sdk/script.ts.
 */
const bundleSdk = () => {
  const { buildSync } = require('esbuild')
  const result = buildSync({
    bundle: true,
    entryPoints: [path.join(src, 'sdk', 'entry.ts')],
    format: 'iife',
    minify: true,
    platform: 'browser',
    target: ['es2020'],
    write: false,
  })
  const code = result.outputFiles[0].text
  writeFileSync(path.join(dist, 'sdk', 'script.js'), `export const sdkScript = ${JSON.stringify(code)}\n`)
  rmSync(path.join(dist, 'sdk', 'entry.js'))
  rmSync(path.join(dist, 'sdk', 'entry.d.ts'))
}

export function build() {
  rmSync(dist, { force: true, recursive: true })
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.build.json'], {
    cwd: root,
    stdio: 'inherit',
  })
  rewriteSpecifiers()
  copyStylesheets()
  bundleSdk()
}

/** What the build reads: the sources, this script and the TypeScript settings. */
const BUILD_INPUTS = [src, fileURLToPath(import.meta.url), path.join(root, 'tsconfig.json'), path.join(root, 'tsconfig.build.json')]

/** The newest change under a path. Folders count too: adding or removing a file changes its folder's time. */
const newestChange = (target) => {
  const stat = statSync(target)
  if (!stat.isDirectory()) {
    return stat.mtimeMs
  }
  return readdirSync(target).reduce((newest, name) => Math.max(newest, newestChange(path.join(target, name))), stat.mtimeMs)
}

/**
 * Whether `dist` is missing, or older than anything the build reads: a merge or a checkout
 * that changed the sources after the last build. Compared with the oldest built file.
 */
export function distIsStale({ dist: distDir = dist, inputs = BUILD_INPUTS } = {}) {
  const built = existsSync(distDir) ? walk(distDir) : []
  if (built.length === 0) {
    return true
  }
  const oldestBuilt = Math.min(...built.map((file) => statSync(file).mtimeMs))
  return inputs.some((input) => existsSync(input) && newestChange(input) > oldestBuilt)
}

/**
 * The package as a release tag holds it: `pnpm pack` (which applies `files` and
 * `publishConfig.exports`), unpacked, with `scripts` and `devDependencies` removed. With any of
 * `build`, `prepare`, `prepack` or an install script, npm runs `npm install` inside its git
 * clone before packing it, and pnpm runs `prepare`.
 * Writes into `outDir`, which must not exist or be empty. Returns the release manifest.
 */
export function packRelease({ outDir }) {
  if (!existsSync(path.join(dist, 'index.js'))) {
    throw new Error('No dist/: build first')
  }
  if (existsSync(outDir) && readdirSync(outDir).length > 0) {
    throw new Error(`${outDir} is not empty`)
  }
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'visual-editor-pack-'))
  try {
    execFileSync('pnpm', ['pack', '--pack-destination', tmp], { cwd: root, stdio: 'pipe' })
    const tarball = readdirSync(tmp).find((f) => f.endsWith('.tgz'))
    if (!tarball) {
      throw new Error('pnpm pack wrote no tarball')
    }
    execFileSync('tar', ['-xzf', path.join(tmp, tarball), '-C', tmp])
    const manifestPath = path.join(tmp, 'package', 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    delete manifest.scripts
    delete manifest.devDependencies
    delete manifest.publishConfig
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
    rmSync(outDir, { force: true, recursive: true })
    mkdirSync(path.dirname(outDir), { recursive: true })
    try {
      renameSync(path.join(tmp, 'package'), outDir)
    } catch {
      cpSync(path.join(tmp, 'package'), outDir, { recursive: true })
    }
    return manifest
  } finally {
    rmSync(tmp, { force: true, recursive: true })
  }
}

/** The release package as a tarball, for installing it with `pnpm add <file>.tgz`. */
export function packTarball({ outFile }) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'visual-editor-tgz-'))
  try {
    const manifest = packRelease({ outDir: path.join(tmp, 'package') })
    mkdirSync(path.dirname(outFile), { recursive: true })
    execFileSync('tar', ['-czf', outFile, '-C', tmp, 'package'])
    return manifest
  } finally {
    rmSync(tmp, { force: true, recursive: true })
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [flag, target] = process.argv.slice(2)
  build()
  if (flag === '--pack' && target) {
    packRelease({ outDir: path.resolve(target) })
  } else if (flag === '--tarball' && target) {
    packTarball({ outFile: path.resolve(target) })
  } else if (flag) {
    throw new Error(`Unknown option ${flag}`)
  }
  console.log(`Built ${path.relative(process.cwd(), dist) || 'dist'}${target ? `, packed to ${target}` : ''}`)
}
