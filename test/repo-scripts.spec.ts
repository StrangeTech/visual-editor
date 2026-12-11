/**
 * The repo scripts, imported without running them: the fixture script only drops a
 * database whose name says it is a fixture, and the release script refuses to publish from the wrong
 * place or over a version that already exists.
 */
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

// @ts-expect-error plain ESM script without types
import { distIsStale } from '../scripts/build.mjs'

// @ts-expect-error plain ESM script without types
import { fixtureDatabaseName, pinPayload } from '../scripts/website-template-fixture.mjs'
// @ts-expect-error plain ESM script without types
import { atLeast, onNpm, releaseRefusal, runGit, tagSource } from '../scripts/release.mjs'

const uri = (name: string): string => `postgres://postgres:postgres@127.0.0.1:5435/${name}`

describe('the fixture tests the Payload release it was asked for', () => {
  it('sets Payload and every package released with it, and nothing else', () => {
    expect(
      pinPayload(
        {
          dependencies: { '@payloadcms/ui': '3.96.0', next: '16.4.6', payload: '3.96.0' },
          devDependencies: { '@payloadcms/graphql': 'latest', vitest: '4.0.18' },
        },
        '3.95.0',
      ),
    ).toEqual({
      dependencies: { '@payloadcms/ui': '3.95.0', next: '16.4.6', payload: '3.95.0' },
      devDependencies: { '@payloadcms/graphql': '3.95.0', vitest: '4.0.18' },
    })
  })
})

describe('the fixture script drops only fixture databases', () => {
  it('takes a name that ends in _fixture', () => {
    expect(fixtureDatabaseName(uri('visual_editor_fixture'), {})).toBe(
      'visual_editor_fixture',
    )
  })

  it('refuses any other name, saying how to override', () => {
    for (const name of ['visual_editor_test', 'visual_editor', 'postgres', 'fixture_copy']) {
      expect(() => fixtureDatabaseName(uri(name), {}), name).toThrow(
        /doesn't end in _fixture.*FIXTURE_DROP_ANY_DATABASE=1/s,
      )
    }
  })

  it('takes any plain name with FIXTURE_DROP_ANY_DATABASE=1', () => {
    expect(fixtureDatabaseName(uri('scratch_db'), { FIXTURE_DROP_ANY_DATABASE: '1' })).toBe(
      'scratch_db',
    )
  })

  it('refuses a name it would have to quote, even with the override', () => {
    for (const name of ['a"b_fixture', 'a%20b_fixture', '']) {
      expect(
        () => fixtureDatabaseName(uri(name), { FIXTURE_DROP_ANY_DATABASE: '1' }),
        name,
      ).toThrow()
    }
  })
})

describe('the release script refuses before anything is published', () => {
  const ok = {
    publish: true,
    env: {
      GITHUB_ACTIONS: 'true',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_ACTOR: 'LeviStrange',
      GITHUB_TRIGGERING_ACTOR: 'LeviStrange',
    },
    headIsOriginMain: true,
    npmVersion: '11.6.2',
    onNpm: false,
    packageOnNpm: false,
    tagExists: false,
    name: '@strangetech/visual-editor',
    version: '0.3.0',
  }

  it('goes ahead from the release workflow on main with a new version', () => {
    expect(releaseRefusal(ok)).toBeNull()
  })

  it('refuses to publish outside GitHub Actions, so never from a laptop', () => {
    expect(releaseRefusal({ ...ok, env: { ...ok.env, GITHUB_ACTIONS: undefined } })).toMatch(
      /GitHub Actions only/,
    )
  })

  it('refuses a publish anyone but a releaser started or re-ran', () => {
    expect(releaseRefusal({ ...ok, env: { ...ok.env, GITHUB_ACTOR: 'someone', GITHUB_TRIGGERING_ACTOR: 'someone' } })).toMatch(
      /Only LeviStrange can publish.*started by someone/,
    )
    expect(releaseRefusal({ ...ok, env: { ...ok.env, GITHUB_TRIGGERING_ACTOR: 'someone' } })).toMatch(
      /Only LeviStrange/,
    )
    expect(releaseRefusal({ ...ok, env: { ...ok.env, GITHUB_ACTOR: undefined, GITHUB_TRIGGERING_ACTOR: undefined } })).toMatch(
      /Only LeviStrange/,
    )
  })

  it('refuses a ref other than main, and a main that moved on', () => {
    expect(
      releaseRefusal({ ...ok, env: { ...ok.env, GITHUB_REF: 'refs/heads/feature-branch' } }),
    ).toMatch(/built from main.*feature-branch/)
    expect(releaseRefusal({ ...ok, headIsOriginMain: false })).toMatch(/built from main/)
  })

  it('refuses an npm too old for trusted publishing', () => {
    expect(releaseRefusal({ ...ok, npmVersion: '11.5.0' })).toMatch(/needs 11\.5\.1/)
    expect(releaseRefusal({ ...ok, npmVersion: '10.9.3' })).toMatch(/needs 11\.5\.1/)
  })

  it('refuses a version already on npm, and an existing tag, on dry runs too', () => {
    for (const publish of [true, false]) {
      expect(releaseRefusal({ ...ok, publish, onNpm: true })).toMatch(/already on npm\. Bump/)
      expect(releaseRefusal({ ...ok, publish, tagExists: true })).toMatch(
        /visual-editor-v0\.3\.0 already exists/,
      )
    }
  })

  it('takes the bootstrap token for the first publish only', () => {
    const env = { ...ok.env, NPM_BOOTSTRAP_TOKEN: 'set' }
    expect(releaseRefusal({ ...ok, env })).toBeNull()
    expect(
      releaseRefusal({ ...ok, env, version: '0.3.1', packageOnNpm: true }),
    ).toMatch(/trusted publisher\. Delete the NPM_BOOTSTRAP_TOKEN secret/)
    expect(releaseRefusal({ ...ok, version: '0.3.1', packageOnNpm: true })).toBeNull()
  })

  it('lets a dry run go ahead anywhere', () => {
    expect(
      releaseRefusal({ ...ok, publish: false, env: {}, headIsOriginMain: false, npmVersion: '10.0.0' }),
    ).toBeNull()
  })
})

describe('the release script reads npm for the version', () => {
  const fails = (stderr: string) => () => {
    throw Object.assign(new Error('Command failed: npm view'), { stderr })
  }

  it('is not on npm when npm has never seen the package', () => {
    expect(onNpm('@strangetech/visual-editor', '0.3.0', fails('npm error code E404'))).toBe(false)
  })

  it('is not on npm when the package exists without that version', () => {
    expect(onNpm('@strangetech/visual-editor', '0.4.0', () => '')).toBe(false)
  })

  it('asks npm for the whole package when given no version', () => {
    const seen: string[][] = []
    const run = (_cmd: string, args: string[]) => {
      seen.push(args)
      return '["0.3.0"]'
    }
    expect(onNpm('@strangetech/visual-editor', undefined, run)).toBe(true)
    expect(seen[0][1]).toBe('@strangetech/visual-editor')
  })

  it('is on npm when npm prints the version', () => {
    expect(onNpm('@strangetech/visual-editor', '0.3.0', () => '"0.3.0"\n')).toBe(true)
  })

  it('throws on any other failure, so a network error never reads as "not published"', () => {
    expect(() => onNpm('@strangetech/visual-editor', '0.3.0', fails('npm error code ETIMEDOUT'))).toThrow()
  })

  it('compares npm versions by number', () => {
    expect(atLeast('11.5.1', [11, 5, 1])).toBe(true)
    expect(atLeast('11.10.0', [11, 5, 1])).toBe(true)
    expect(atLeast('12.0.0-pre.1', [11, 5, 1])).toBe(true)
    expect(atLeast('11.4.9', [11, 5, 1])).toBe(false)
  })
})

describe('the release script tags the source commit once npm has the version', () => {
  const release = {
    tag: 'visual-editor-v0.3.0',
    head: 'abc1234def',
    name: '@strangetech/visual-editor',
    version: '0.3.0',
  }
  const gitThatFails = (failing: string) => {
    const calls: string[][] = []
    const git = (args: string[]) => {
      calls.push(args)
      if (args[0] === failing) throw new Error(`git ${failing} failed`)
      return ''
    }
    return { calls, git }
  }

  it('tags the source commit, annotated, then pushes only that tag', () => {
    const { calls, git } = gitThatFails('none')
    expect(tagSource({ git, ...release })).toBeNull()
    expect(calls).toEqual([
      ['tag', '--annotate', 'visual-editor-v0.3.0', 'abc1234def', '-m', '@strangetech/visual-editor 0.3.0'],
      ['push', 'origin', 'refs/tags/visual-editor-v0.3.0'],
    ])
  })

  it('says the version is on npm and how to tag it from the Mac when the push fails', () => {
    const { git } = gitThatFails('push')
    const message = tagSource({ git, ...release })
    expect(message).toMatch(/is on npm, but the tag wasn't pushed: git push failed/)
    expect(message).toContain(
      'git fetch origin && git tag -a visual-editor-v0.3.0 abc1234def -m "@strangetech/visual-editor 0.3.0" && git push origin visual-editor-v0.3.0',
    )
  })

  it('says the same when the tag itself fails, and never pushes', () => {
    const { calls, git } = gitThatFails('tag')
    expect(tagSource({ git, ...release })).toMatch(/git tag failed/)
    expect(calls.map((c) => c[0])).toEqual(['tag'])
  })
})

describe('the release script survives a git call that prints straight to the terminal', () => {
  // The tag push passes stdio 'inherit', so execFileSync returns null; v0.1.0's push crashed on it
  it('returns an empty string instead of throwing', () => {
    expect(runGit(['--version'], { stdio: 'ignore' })).toBe('')
  })

  it('returns the trimmed output of a piped call', () => {
    expect(runGit(['--version'])).toMatch(/^git version \d.*\S$/)
  })
})

describe('a dist older than its sources is stale', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { force: true, recursive: true }))

  /** A package with one source and one built file, each written at the given second. */
  const setUp = (srcAt: number, distAt: number) => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'dist-stale-'))
    const src = path.join(dir, 'src')
    const dist = path.join(dir, 'dist')
    for (const [folder, file, at] of [
      [src, 'index.ts', srcAt],
      [dist, 'index.js', distAt],
    ] as const) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(path.join(folder, file), '')
      utimesSync(path.join(folder, file), at, at)
      utimesSync(folder, at, at)
    }
    return { dist, inputs: [src] }
  }

  it('is fresh when every source is older than the build', () => {
    expect(distIsStale(setUp(1_000, 2_000))).toBe(false)
  })

  it('is stale when a source changed after the build', () => {
    expect(distIsStale(setUp(3_000, 2_000))).toBe(true)
  })

  it('is stale when a source was added or removed after the build: its folder changed', () => {
    const paths = setUp(1_000, 2_000)
    writeFileSync(path.join(paths.inputs[0]!, 'added.ts'), '')
    utimesSync(path.join(paths.inputs[0]!, 'added.ts'), 1_000, 1_000)
    expect(distIsStale(paths)).toBe(true)
  })

  it('is stale with no dist at all', () => {
    const paths = setUp(1_000, 2_000)
    rmSync(paths.dist, { force: true, recursive: true })
    expect(distIsStale(paths)).toBe(true)
  })
})
