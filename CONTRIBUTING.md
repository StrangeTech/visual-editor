# Contributing

Bug reports and ideas go through the [issue forms](https://github.com/StrangeTech/visual-editor/issues/new/choose). This guide covers changes to the code. [ARCHITECTURE.md](ARCHITECTURE.md) explains how each part of the editor works.

## What you need

- Node, at the version in `.nvmrc`.
- pnpm, through Corepack. Run `corepack enable` once and it uses the version set in `packageManager` in `package.json`.
- Docker, for the Postgres database the test site runs on.

## Set up

```
git clone https://github.com/StrangeTech/visual-editor.git
cd visual-editor
corepack enable
pnpm install
```

## Commands

| Command | What it does |
|---|---|
| `pnpm typecheck` | Type-checks the sources, the tests, the e2e suite and the configs. |
| `pnpm test` | Runs the unit tests with Vitest. |
| `pnpm build` | Builds the package into `dist/`. |
| `pnpm fixture` | Makes the test site in `.fixtures/website`. See below. |
| `pnpm test:fixture` | Runs `visual-editor init` on copies of the test site, and checks the packed package. |
| `pnpm test:e2e` | Runs the Playwright suite against the test site, in Chromium and WebKit. |
| `pnpm release` | A dry run of the release: builds, packs and runs `npm publish --dry-run`. |

`pnpm test` skips the fixture tests when there is no test site. `pnpm test:fixture` fails instead.

## The test site

The CLI tests and the e2e suite run against a fresh Payload website template with the editor installed from its packed tarball, set up by `init`, built for production and seeded. To make it:

```
docker compose up -d
pnpm fixture
pnpm test:fixture
pnpm exec playwright install chromium webkit
pnpm test:e2e
```

`docker compose up -d` starts Postgres 17 on port 5435, in a container named `visual-editor-postgres-1`. `pnpm fixture` drops and recreates its database each time, so it refuses any database whose name doesn't end in `_fixture`.

These variables change the defaults:

| Variable | Default |
|---|---|
| `FIXTURE_DATABASE_URI` | `postgres://postgres:postgres@127.0.0.1:5435/visual_editor_fixture` |
| `FIXTURE_POSTGRES_CONTAINER` | `visual-editor-postgres-1`. Empty runs the `psql` on your `PATH` instead. |
| `FIXTURE_PAYLOAD_VERSION` | `3.96.0`. The Payload release the site runs, and the `create-payload-app` version that makes it. |
| `E2E_FIXTURE_PORT` or `E2E_PORT` | `5900`, the port the site is built for and served on. |

## Pull requests

1. Branch from `main` and open the pull request against `main`.
2. Add or change tests with any change in behaviour.
3. CI runs the type check, the unit tests and the build, then makes the test site and runs the fixture tests and the e2e suite in Chromium. Every check must pass.
4. A maintainer reviews the pull request. Once review comments are resolved and CI passes, a maintainer merges it.

A scheduled workflow also builds the test site on the newest Payload 3.x and 4.0 beta every Monday, and opens an issue when either fails.

## Releases

The maintainer publishes releases to npm from the Release workflow on `main`. Contributors don't publish or tag releases.
