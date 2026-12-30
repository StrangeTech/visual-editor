# Installing the Strange Tech Visual Editor

For a developer adding the editor to a Payload 3 site. It takes about 20 minutes on a fresh Payload website template, most of it installing.

## What you need

- Node 22.23.5 or later in 22, 24.22.3 or later in 24, or 26.13.1 or later: Payload's own minimums. Check with `node --version`.
- pnpm 10, or npm (see "With npm").
- A Payload 3.94, 3.95, 3.96 or 3.97 site on Next 16 and React 19. To start from nothing, see "A fresh website template" at the end, then come back.

## 1. Install the package

Commit your work first, so the next steps show you exactly what changed. Then:

```
pnpm add @strangetech/visual-editor
```

Nothing builds during the install: the package holds the built files, with no install scripts. You may see peer dependency warnings if your Payload is older than 3.94.1 or newer than 3.97; the editor is tested on 3.94 to 3.97 only.

## 2. Run `init`

```
pnpm exec visual-editor init
```

It changes four files and prints each one:

- **The Payload config** (`src/payload.config.ts`): imports `visualEditor` and adds `visualEditor()` to `plugins`. With no options the editor turns on for every collection and global that has a Live Preview URL.
- **The frontend layout** (`src/app/(frontend)/layout.tsx`): imports `VisualEditorScript` and adds `<VisualEditorScript />` as the last child of `<body>`. It renders a script tag only in draft mode, so public pages load none of the editor.
- **The page route** (`src/app/(frontend)/[slug]/page.tsx`): wraps `<RenderBlocks>` in `<EditableBlocks doc={page} path="layout">`, so editors can add, move and remove sections on the page. In draft mode it renders an element with `display: contents` around the blocks; public pages get the blocks unchanged.
- **The import map** (`src/app/(payload)/admin/importMap.js`): regenerated with Payload's `generate:importmap`, so the admin can find the editor's components.

Then it runs the Live Preview check and lists anything that would stop the editor working, each with a fix: a collection with drafts but no Live Preview URL, a previewed collection with drafts off, no route that turns on draft mode, or a header that stops the admin framing your pages (`X-Frame-Options: DENY`, `frame-ancestors 'none'`).

Useful to know:

- `--dry-run` prints the changes as a diff and writes nothing.
- `init` refuses to touch a file with uncommitted changes, and says which. Commit them, or add `--force`.
- It refuses a file that doesn't parse, and writes nothing.
- Running it again changes nothing and says so.
- If your layout or config is laid out differently from the website template, `init` says what it couldn't do and prints the line to add by hand.

## 3. Try it

```
pnpm dev
```

1. Open `http://localhost:3000/admin` and sign in.
2. Open a page in Pages.
3. Turn on Live Preview: the eye icon in the bar with **Publish changes**.
4. When the page shows in the preview, **Edit on page** in the same bar becomes available. Click it. It changes to **Editing on page**.
5. Hover the page: text, images, links and sections outline as you go. One click opens that field in the form beside the preview. Changes save to the draft as you type. **Open editor** in the same bar opens the full-screen view, where a click opens the field next to it and each section has its own actions.

You wrote no markup for this. The editor finds the one element that shows each of the page's values and makes it clickable, and leaves alone anything it can't be sure of: words that show twice, an element that shows two fields' words. To turn that off, use `visualEditor({ auto: false })`, or `collections: { pages: { auto: false } }` for one collection. Mark any element by hand with `createEditable` (README.md) and the editor uses your mark instead.

## Check every page

With the site running, `check` lists each page's fields by whether an editor can click them on the page:

```
pnpm exec visual-editor check --url http://localhost:3000 --email you@example.com
```

It signs in as you to read drafts, with the password in `VISUAL_EDITOR_PASSWORD` (set it in the environment first; there's no flag for it, so it never lands in your shell history as an argument). Each field is marked by hand, marked automatically, not marked (it shows on the page but can't be clicked), or not shown. `--json` prints the same as JSON. It exits with 1 when anything is not marked. It reads each page with jsdom: add it first if the site doesn't have it (`pnpm add -D jsdom`). Payload's website template has it.

On a fresh website template the pages come out clean. Its three posts don't: each post's title and SEO title are the same words, and its hero image is its SEO image, so the editor can't tell which is which and marks neither. Mark the post's title and image by hand with `createEditable` if your editors need them.

## Switching it off

Set `VISUAL_EDITOR=off` in the environment and restart. The plugin then leaves the config untouched, `<VisualEditorScript />` renders nothing and `<EditableBlocks>` renders the blocks as they were. No code change needed.

## Upgrading

```
pnpm update @strangetech/visual-editor --latest
pnpm exec visual-editor init
```

`init` only adds what's missing, and regenerates the import map if the editor's components changed.

## With npm

```
npm install @strangetech/visual-editor
npx visual-editor init
```

npm stops the install when your Payload is outside the peer range (3.94.1 to 3.97). Add `--legacy-peer-deps` to install anyway; the editor is tested on 3.94 to 3.97 only.

## Removing it

1. In the Payload config, remove `visualEditor()` from `plugins` and its import.
2. In the frontend layout, remove `<VisualEditorScript />` and its import.
3. In the page route, replace `<EditableBlocks …>` with the `<RenderBlocks />` it holds, and remove its import.
4. Remove the package and regenerate the import map:

```
pnpm remove @strangetech/visual-editor
pnpm payload generate:importmap
```

## A fresh website template

To try the editor on a clean site. You need a Postgres database; with Docker:

```
docker run -d --name payload-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17
```

Then create the site and install it:

```
npx create-payload-app@3.97.0 --version 3.97.0 -n my-site -t website --db postgres --db-connection-string postgres://postgres:postgres@127.0.0.1:5432/postgres --use-pnpm --no-agent
cd my-site
```

create-payload-app installs the dependencies and makes the first git commit. Start the site once (`pnpm dev`), open `http://localhost:3000/admin`, create your first user, and click **Seed your database** on the dashboard. Stop the server and go back to step 1.
