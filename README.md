# Strange Tech Visual Editor

Click-to-edit for [Payload CMS](https://payloadcms.com) Live Preview. Your editors click a heading, a paragraph, a link or an image on the page and edit it there, and add, move, copy or remove whole sections without hunting through the form. On a collection with drafts on, every change goes to the draft and nothing is live until they publish. With drafts off, a save is live at once, and `init` warns you.

Free and MIT licensed. Built by [Strange Tech](https://strange.tech), a product, design and engineering studio in London and Dubai.

> **Beta.** Tested on Payload 3.94 to 3.97 with Next 16, React 19 and Postgres, in Chromium and in WebKit, Safari's engine. Please [open an issue](https://github.com/StrangeTech/visual-editor/issues) for anything that breaks.

## What your editors get

- **One click opens the field.** Hover the preview and text, images, links and sections outline as you go. A click opens that field next to it, or in the form beside the preview.
- **Type on the page.** Double-click a heading, label, button or short text that you've [marked by hand](#marking-up-by-hand) and type in place. Limits and required fields show as you type, paste is plain text, and the whole session is one undo step.
- **Sections on the page.** Add, duplicate, move and remove sections, and copy a section from one page into another.
- **A full-screen view.** The page fills the screen, with an outline of its sections beside it or a dock under it. Each section has its actions in one place: Edit, Add above, Add below, Duplicate, Move, Remove.
- **Fields to fix.** When a save or publish fails validation, the full-screen view lists every broken field by section, and a click goes straight to it.
- **Two people, one page.** A second editor gets Payload's lock notice, as in the normal edit view.
- **Links stay put.** Links and buttons don't act while editing. Alt-click (Option on a Mac) follows one, and holding Alt hides the editor's marks so the page reads as visitors see it.

## What it doesn't do

- It doesn't change your design or your components. It edits the fields your blocks already have.
- Rich text isn't typed on the page. It opens in its field.
- It isn't tested on Payload 2, the Payload 4 beta or Firefox yet (see the roadmap).
- Visitors get none of it. The editor's script loads in draft mode only, and published pages carry none of its markup.

## Install

You need a site on Payload 3.94.1 to 3.97, Next 16 (16.4.6 or later) and React 19 (19.2.9 or later), with Live Preview set up for the collections you want to edit. Then:

```
pnpm add @strangetech/visual-editor
pnpm exec visual-editor init
```

`init` adds the plugin to your Payload config, the page script to your frontend layout and the section wrapper to your page route, and regenerates the import map. Then it checks your Live Preview setup and lists anything that would stop the editor working. `--dry-run` shows the changes without writing them.

The full guide, with npm, upgrading and removing it, is in [INSTALL.md](INSTALL.md).

## No markup needed

On a site built like Payload's website template, the editor finds the one element that shows each field's value and makes it clickable. It marks only what it's sure of: words that show twice, or an element that shows two fields, are left alone. A click opens a field it marked; typing on the page needs a hand mark.

To see what it found, run `check` against the running site. It signs in as you, so give the shell your password first. This line (bash or zsh) reads it without showing it or keeping it in your shell history:

```
read -rs VISUAL_EDITOR_PASSWORD && export VISUAL_EDITOR_PASSWORD
```

Type your password and press Enter, then run the check:

```
pnpm exec visual-editor check --url http://localhost:3000 --email you@example.com
```

It lists each page's fields as marked by hand, marked automatically, not marked (shown but not clickable) or not shown. It exits with 0 when it finds nothing unmarked, 1 when anything is not marked or a page couldn't be checked, and 2 when it can't run, for example with no password. It needs `jsdom` in the site (`pnpm add -D jsdom`).

## Marking up by hand

Where automatic markup can't decide, mark the element yourself. Make one `Editable` per request from that request's draft state and pass it down. Never keep it in module state, because parallel renders would share it.

```tsx
import { draftMode } from 'next/headers'
import { createEditable, VisualEditing } from '@strangetech/visual-editor/react'

const { isEnabled: draft } = await draftMode()
const edit = createEditable(draft)

<article {...edit.scope({ collection: 'pages', id: page.id })}>
  <div {...edit.container('layout')}>
    {page.layout.map((block, i) => {
      const row = edit.at(`layout.${i}`) // the stored index, not the render index
      return (
        <section key={block.id} {...row.row('', block)}>
          <h2 {...row.field('heading')}>{block.heading}</h2>
        </section>
      )
    })}
  </div>
</article>
{draft && <VisualEditing draft />}
```

- `scope(doc)`: the document a region shows, `{ collection, id }` or `{ global }`.
- `container(path)`: a blocks or array field, so sections can be added and dropped into it.
- `row(path, { id, blockType })`: one row of that field.
- `field(path)`: one field.
- `at(prefix)`: an `Editable` whose paths start at `prefix`.

`createEditable(false)` returns `{}` from every method, so public HTML carries no editor attributes. A hand mark always wins over an automatic one.

Automatic markup also leaves alone everything inside an element you mark. Once you mark `layout` as a container, as above, mark the fields in its sections too. `<EditableBlocks>`, which `init` adds, doesn't count as a hand mark.

Rich text with a block inside it, such as a banner in a post, isn't matched automatically when the block shows words. `check` lists it as not marked: mark it by hand.

On routes the public also loads, such as a layout's header and footer, import `createEditable` from `@strangetech/visual-editor/editable` instead, so those pages load none of the editor.

### Pages rendered in the browser

A page that re-renders on the client as the editor types should call `notifyRendered` every time a section commits, with the section's path, so the effect has no dependency array. Without it, a change the page doesn't show keeps the editor's "Updating" cue up for 10 seconds.

```tsx
import { useEffect } from 'react'
import { notifyRendered } from '@strangetech/visual-editor/react'

useEffect(() => {
  if (edit.enabled) notifyRendered(`layout.${index}`)
})
```

### The page script

`init` adds `<VisualEditorScript />` to your frontend layout. It does the same job as `<VisualEditing>`, so a site needs only one of them. With both, one editor runs. It needs no props when the admin and the site are one app.

| Prop | Default | What it does |
|---|---|---|
| `src` | `/api/visual-editor/sdk.js` | Where the plugin serves the script. Change it when Payload's `routes.api` isn't `/api`, or give the full address when Payload runs on another origin |
| `serverURL` | the page's own origin | The admin's address, when it's on another origin |
| `debug` | `false` | Logs the messages the page gets from the admin in the browser console |

### Imports

| Import | What | Loads in |
|---|---|---|
| `@strangetech/visual-editor` | `visualEditor(options)`, the Payload plugin | The Payload config; it imports no CSS or admin UI |
| `@strangetech/visual-editor/react` | `createEditable`, `<VisualEditing>`, `notifyRendered` | Your site's server or client components |
| `@strangetech/visual-editor/editable` | `createEditable`, `<VisualEditorScript />`, `<EditableBlocks>` | Server components on routes the public also loads |
| `@strangetech/visual-editor/client` | `VisualEditorController`, `VisualEditorView` | The admin, through Payload's import map |

## Options

```ts
import { visualEditor } from '@strangetech/visual-editor'

export default buildConfig({
  plugins: [
    visualEditor({
      collections: { pages: { blockOps: { remove: false } }, posts: true },
      jumpLinkField: 'anchor',
    }),
  ],
})
```

With no options, the editor turns on for every collection and global that has a Live Preview URL. Once you list any collection, only the ones you list are on, so the example names `posts` to keep it. `globals` works the same way, on its own list.

| Option | Default | What it does |
|---|---|---|
| `enabled` | `true` | `false` returns your config untouched. The page side stays on: see [Switching it off](#switching-it-off) |
| `auto` | `true` | Automatic markup for every enabled collection. Globals have none: mark them by hand |
| `collections`, `globals` | every one with a Live Preview URL | `true`, or `{ auto, blockOps, url }` for a collection and `{ blockOps, url }` for a global. Listing one that has no Live Preview URL throws an error when Payload starts, unless you give its `url` here |
| `blockOps` | all on | Per collection or global: `{ add, duplicate, move, remove }`, or `false` for none |
| `jumpLinkField` | unset | A section's jump link field. A pasted or duplicated section whose name is taken gets `-2`, `-3` and so on |
| `view` | `{ enabled: true, path: '/visual-editor/:collectionSlug/:id' }` | The full-screen view, under the admin |
| `toolbar` | all on | `{ breakpoint, exit, locale }`: the controls in the editor's bar |
| `debug` | `false` | Logs the messages the admin gets from the page in the browser console |
| `breakpoints` | none | Deprecated: it has no effect and goes in 2.0. Set Payload's own `admin.livePreview.breakpoints` |

## Switching it off

Set `VISUAL_EDITOR=off` in the server's environment and restart. The plugin leaves your config untouched, the page script renders nothing and the section wrapper renders your blocks as they were. It wins over `enabled: true`, so the editor goes off without a code change.

`enabled: false` turns off the admin side only. To turn off the page side too, set `VISUAL_EDITOR=off`.

With the editor on, a crash inside it renders nothing and logs once, and Payload's own edit form keeps working and saving.

## Roadmap

**Next**

- New Payload 3.x releases: each one is tested every week, and the supported range widens as they pass.
- Payload 4: the 4.0 beta already builds and runs most of the editor. Support follows the stable release.
- Firefox in the test suite.
- The edit lock names who has the page open.
- A docs site, and a demo site to try the editor without installing it.

**Considering**

- A developer mode that shows a section's CSS and React from the editor.

[Open an issue](https://github.com/StrangeTech/visual-editor/issues) to ask for something, or to tell us what you'd use it for.

## Licence and credits

MIT. The editor began as a fork of DigitalVantage's `@digitalvantage/payload-visual-editor`, itself a fork of what-digital's `payload-inline-visual-editor`. Automatic markup adapts the block mapper from Eugene Lominos's payload-canvas, and the section clipboard adapts Payload's own. All are MIT, and their copyright lines are in [LICENSE](LICENSE).
