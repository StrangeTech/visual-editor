import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

import { expect, test } from '@playwright/test'

import { FIXTURE_EDITOR, resultPath } from './helpers/fixture'
import { repoDir } from './helpers/paths'
import { BASE } from './helpers/ports'

// `visual-editor check`, run as the bin the site installed,
// lists every page's fields by status against the running website template, as text and as JSON.

const run = promisify(execFile)
const SITE = path.join(repoDir, '.fixtures/website')
const BIN = path.join(SITE, 'node_modules/.bin/visual-editor')

type Checked = {
  collection: string
  fields: { path: string; status: string }[]
  id: number
  page?: string
  problem?: string
  rows: { path: string; status: string }[]
  title: string
}

/** Runs the bin; check exits 1 when a field is not marked, which is a result here, not a failure. */
async function check(...args: string[]): Promise<{ code: number; stderr: string; stdout: string }> {
  try {
    const { stderr, stdout } = await run(
      BIN,
      ['check', '--url', BASE, '--email', FIXTURE_EDITOR.email, ...args],
      {
        cwd: SITE,
        // A shell's environment, not this process's: the site's own .env (its database, its
        // preview secret) must win over anything set where the tests run
        env: {
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          TMPDIR: process.env.TMPDIR,
          VISUAL_EDITOR_PASSWORD: FIXTURE_EDITOR.password,
          // Next's types make NODE_ENV required on ProcessEnv; this child must not have it
        } as unknown as NodeJS.ProcessEnv,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300_000,
      },
    )
    return { code: 0, stderr, stdout }
  } catch (error) {
    const failed = error as { code?: number; stderr?: string; stdout?: string }
    return {
      code: typeof failed.code === 'number' ? failed.code : -1,
      stderr: failed.stderr ?? '',
      stdout: failed.stdout ?? '',
    }
  }
}

test.describe('check against the website template', () => {
  test.describe.configure({ timeout: 360_000 })

  test("11: every page's fields by status, with --json", async ({ browserName }) => {
    test.skip(browserName !== 'chromium', 'runs the command line; no browser involved')

    const text = await check()
    fs.writeFileSync(
      resultPath('check-fixture.txt'),
      `$ visual-editor check --url ${BASE} --email ${FIXTURE_EDITOR.email}   (the website template fixture)\n${text.stdout}${text.stderr ? `\n${text.stderr}` : ''}\n(exit ${text.code})\n`,
    )
    expect(text.stderr).toBe('')
    expect(text.stdout).toContain('pages "Home"')
    expect(text.stdout).toContain('  hero.richText: marked automatically')
    expect(text.stdout).toContain('  layout.0 (section): marked automatically')

    const json = await check('--json')
    expect(json.stderr).toBe('')
    expect(json.code, 'the same verdict as the text').toBe(text.code)
    const { documents, notMarked } = JSON.parse(json.stdout) as {
      documents: Checked[]
      notMarked: string[]
    }

    // Every page and post the site has, each checked
    const listed = await fetch(`${BASE}/api/pages?depth=0&limit=100`).then((r) => r.json())
    for (const doc of listed.docs as { id: number; title: string }[]) {
      expect(
        documents.find((d) => d.collection === 'pages' && d.id === doc.id),
        `pages "${doc.title}"`,
      ).toBeTruthy()
    }
    expect(documents.filter((d) => d.collection === 'posts').length).toBeGreaterThan(0)
    expect(documents.filter((d) => d.problem).map((d) => `${d.title}: ${d.problem}`)).toEqual([])

    // The home page, as the automatic markup spec clicks it: everything it shows is marked
    const home = documents.find((d) => d.collection === 'pages' && d.page === '/home')!
    const status = (p: string) => home.fields.find((f) => f.path === p)?.status
    for (const p of [
      'hero.richText',
      'hero.media',
      'hero.links.0.link',
      'hero.links.1.link',
      'layout.0.columns.1.richText',
      'layout.1.media',
      'layout.3.richText',
      'layout.3.links.0.link',
    ]) {
      expect(status(p), p).toBe('marked automatically')
    }
    expect(home.rows.map((r) => r.status)).toEqual(Array(4).fill('marked automatically'))
    expect(
      notMarked.filter((p) => p.startsWith('pages/')),
      'no page field shown but not marked',
    ).toEqual([])
    // Each status is one of the four
    for (const doc of documents) {
      for (const field of [...doc.fields, ...doc.rows]) {
        expect(['marked by hand', 'marked automatically', 'not marked', 'not shown']).toContain(
          field.status,
        )
      }
    }
  })
})
