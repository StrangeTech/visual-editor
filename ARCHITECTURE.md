# How the editor works

How each part of the editor behaves, and why. For contributors: npm doesn't ship it (`files` in package.json leaves it out). Users read [README.md](README.md) and [INSTALL.md](INSTALL.md); setup and commands are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Entries

| Import | What | Loads in |
|---|---|---|
| `@strangetech/visual-editor` | `visualEditor(options)`, the Payload plugin | Plain Node: the Payload config, the CLI, Vitest. Imports no CSS and no `@payloadcms/ui` |
| `@strangetech/visual-editor/react` | `createEditable`, `<VisualEditing>`, `notifyRendered` | The site, server or client components |
| `@strangetech/visual-editor/editable` | `createEditable`, `<VisualEditorScript />`, `<EditableBlocks>` | Server components on routes the public also loads, such as a layout's header and footer |
| `@strangetech/visual-editor/client` | `VisualEditorController`, `VisualEditorView` | The admin, registered by path as `'@strangetech/visual-editor/client#Name'` |

Next ships every client component a route imports, rendered or not, and `/react` re-exports `<VisualEditing>`. A component on a public route takes `createEditable` from `/editable`, so the public page loads none of the editor.

A site regenerates its import map (`payload generate:importmap`) after the plugin is added or its components move. `visual-editor init` does it on install.

## On another site

A site installs the package from npm and runs `visual-editor init`: [INSTALL.md](INSTALL.md). Installs read `dist`, while the unit tests here read `src`.

Such a site loads the page SDK with `<VisualEditorScript />` in its root layout, a server component that renders a script tag for `/api/visual-editor/sdk.js` in draft mode only. The plugin serves that script, which the build bundles with esbuild. From `src` the endpoint answers 404: a site that uses the sources loads the SDK through `<VisualEditing>` instead. With both on a page, the first to start runs and the other waits, and takes over if the first is torn down (`src/core/onePerPage.ts`). That holds for starts with the same admin address. One given another `serverURL` runs beside it, since only the one with the right address ever connects.

## Marking up a page

Make one `Editable` per request from that request's draft state, and pass it down. Never keep it in module state: parallel renders would share it.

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

`VisualEditing` answers only the admin frame on the page's own origin, read in the browser. Pass `serverURL` only when the admin runs on another origin. A server component can't know the browser's origin: on Vercel previews or a www host, a server-built URL names the wrong one and the editor never connects.

`Editable` methods:

- `scope(doc)`: the document a region belongs to, `{ collection, id }` or `{ global }`.
- `container(path)`: a blocks or array field, so rows can be added and dropped into it.
- `row(path, { id, blockType })`: one row of that field. Without an `id` it marks a plain field.
- `field(path)`: one field.
- `at(prefix)`: an `Editable` whose paths start at `prefix`, joined with `.`. `at('')` returns the same `Editable`.
- `enabled`: the flag it was made with.

`createEditable(false)` returns `{}` from every method, so public HTML carries no `data-pve-*` attributes.

## Automatic markup

A page with no `edit.field` written by hand is still clickable. While editing, the admin sends the page what the document holds (`auto-values`: text, textarea and rich text, each link's label, each upload's file URLs, each blocks field's rows), and the page script gives `data-pve-field` and `data-pve-auto` to the one element that shows each value:

- text: the smallest element whose words equal the value, whitespace normalised;
- rich text: the deepest container (`div`, `section` and the like) whose text equals it, compared without whitespace;
- a link's label: the `<a>` it is in, for the link group;
- an image: the `<img>` whose `currentSrc`, `src` or `srcset` names one of the upload's files (`/_next/image` unwrapped);
- sections: the element children of `<EditableBlocks>`, in order, refused when their count differs from the form's rows.

It refuses rather than guesses: a value shown twice, an element that shows two values, and anything inside or around a hand mark get no mark, and a field marked by hand is never marked again. It looks only inside the document's own `edit.scope` elements or, with none, its `<EditableBlocks>` and the page's one `<article>`, so a page's words are never matched to the header or footer. Once sections are marked, a section's values are matched inside its own section only, as payload-canvas maps each block (the mapper is adapted from payload-canvas, MIT; see LICENSE).

On by default for every enabled collection. `visualEditor({ auto: false })` turns it off for the site, and `collections: { pages: { auto: false } }` for one collection. Globals keep their hand markup.

```tsx
import { EditableBlocks } from '@strangetech/visual-editor/editable'

<EditableBlocks doc={page} path="layout">
  <RenderBlocks blocks={page.layout} />
</EditableBlocks>
```

`<EditableBlocks>` renders a `display: contents` element in draft mode with the editor on, and the children unchanged otherwise. A site whose CSS picks its blocks as direct children of the article (`article > div`, Tailwind `space-y-*`) can look different in the editor. `visual-editor init` adds it to a route shaped like Payload's website template, and prints the lines to add by hand otherwise. `collection` defaults to `pages`; `init` follows the document back to its `payload.find` or `findByID` in the file (`src/cli/documentCollection.ts`) and writes any other collection it is certain of, or prints a line asking for it.

## `visual-editor check`

```
VISUAL_EDITOR_PASSWORD=… pnpm exec visual-editor check --url http://localhost:3000 --email you@example.com [--json]
```

With the site running, it lists each page's fields: marked by hand, marked automatically, not marked (shown on the page but an editor can't click it), or not shown, and each section. It exits with 1 when anything is not marked. It runs under the site's own `payload run`, reads each draft, opens its Live Preview URL signed in, and runs the same automatic markup over the HTML with jsdom (an optional peer: add it to the site to use `check`). jsdom has no layout, so an element counts as shown unless it, or one around it, is hidden by an attribute or an inline style. The field walk is `markupContract` in `src/check/contract.ts`, which `test/auto-values.spec.ts` also uses.

## On the page, in edit mode

- One click on a marked field opens it: a popover under the field in the full-screen view, the field focused in the side form in the edit view (its row expanded).
- One click on a section's own space selects it, and in the full-screen view opens it in the panel. Focus stays on the page, so its shortcuts act on that section. The arrow keys step through the page's fields and sections, and a section they reach opens the same way. Enter opens the selected section in the panel, in place of any row of it that is open there, and moves focus to the section's first field.
- A double-click on a plain text field types it on the page; rich text opens its popover.
- Links and buttons never act. A click on a link inside a marked region opens the link's field.
- Alt/Option + click goes through to the page. Chromium downloads the target of a plain Alt+click, so the SDK cancels that and follows the link itself: a same-origin address loads in the preview frame, an external one opens in a new tab (most sites refuse to be framed, and leaving would end the editing session). Other schemes (`mailto:`, `tel:`) go to the browser.
- Holding Alt hides the editor's marks, so the page reads as visitors see it.
- A click on another document's region (a header or footer global) opens that document in a drawer.

The page's marks draw inside the preview in a shadow root, in the kit's brand roles and the admin's faces, which the admin sends in `hello` (`theme`). The admin also sends its preview scale (`chrome`), so tags and markers keep the admin's own size however far the preview is scaled down: the selected section's outline and its tag ("02 Selected projects"), a field's tag ("Headline"), "Add section" on the selected section's edges and a plain "+" in the other gaps between sections.

## The full-screen view

`/admin/visual-editor/pages/:id`. Two modes, switched by "Outline" in the top bar:

- **Outline on:** a rail beside the page lists every section, each level with where it sits; sections out of view stack at the top or bottom, and a stack with too little room scrolls, so every section stays reachable. The selected section opens into a panel as tall as the section, with its actions, the fields in it and "Show in form". Entries drag to reorder.
- **Outline off:** the page fills the width, and a dock at the bottom holds the selected section's actions. It steps aside while a field's popover is open, and the page keeps room under its end to scroll clear of it.

Both list the same actions in the same order: Edit, Add above, Add below, Duplicate, Move, Remove, Show in form. Each editor's choice is a Payload preference (`strangetech-visual-editor`), read on the server so the view opens in it; a new editor starts with the outline on. The switch eases in about 300 ms; with reduced motion the rail and dock cross-fade and nothing moves.

The edit view has no rail or dock, so there the section tag on the page carries the section's actions.

## Fields to fix

When a save or publish fails validation, the full-screen view lists every broken field by section and field label, with Payload's message under it: "01 Hero · Headline: This field is required." A field in a list names the list and its row ("03 Testimonials · Quotes 1 / Name"). The list sits under the rail's head with the outline on, and in a panel above the dock with it off.

One click on an entry opens the field as a click on the page would: the page scrolls to it and its popover opens with focus in the field. A field the page doesn't draw opens from its section; one outside the sections opens in the side form. The list follows Payload's checks as fields are fixed and closes when none are left.

Payload forgets every error after any save that goes through, autosave included. While the list is open, a save like that holds the list, asks the server to check the form again (`getFormState`, merging only each field's validity) and turns Payload's checking back on, so the list closes only when the fields are fixed. Payload leaves `hidden` and `admin.disabled` fields out of the form, so that check can't say whether an error on one is fixed: it stays listed until a save the server validates goes through (a publish, or any save where drafts are off or validated). The edit view keeps Payload's own error marks and has no list.

## Updating

A change shows as updating only once it has waited 300 ms (`SHOW_DELAY_MS`) on its way to the page, and then stays until it lands, so typing never draws it and a slow update draws one steady cue: the field's element on the page gets its outline in the accent with a slow sweep, and an "Updating" tag in place of its own. Plain text has landed when the page shows the typed text; anything else when the element shows something new, or when its section re-renders (`notifyRendered`), which covers a change that shows nothing. 10 seconds at most. Section ops use the same delay. With reduced motion the cue holds still.

A site that renders the page on the client as the editor types calls `notifyRendered(path)` from `@strangetech/visual-editor/react` after each section commits, in an effect, with the section's form path (`layout.2`). Without it, a change that alters nothing the page shows, such as a field the section doesn't draw, keeps the cue for the full 10 seconds. A page rendered on the server has no such moment to report, so there a change like that runs out the 10 seconds.

```tsx
import { notifyRendered } from '@strangetech/visual-editor/react'

useEffect(() => {
  if (edit.enabled) notifyRendered(`layout.${index}`)
})
```

## Copy and paste a section

Copy a section and paste it into the draft of the same page or another: Copy and Paste below in a section's More menu (the panel) or on its tag (the edit view), "Paste Testimonials" beside each Add section, and Cmd/Ctrl+C and V with a section selected and focus outside any field. Selected words still copy as words. With no section selected, Cmd/Ctrl+V pastes at the end of the page.

The copy is kept in the browser's localStorage under `strangetech-ve-clipboard:v1:<userId>` for 24 hours, never in the system clipboard, as Payload keeps its own row clipboard. Paste gives the section and every row inside it a new id, and is one undo step. It refuses, with a message, a read-only page, an editor who can't change the sections, Add turned off in `blockOps`, a block the field doesn't allow, a block whose fields changed since the copy, and a field at its `maxRows`.

```ts
visualEditor({ collections: { pages: true }, jumpLinkField: 'anchor' })
```

`jumpLinkField` names a section's jump link field, as a path inside the section's row. A section pasted or duplicated onto a page where another section already uses its name gets `-2`, `-3` and so on. Unset, names are copied as they are.

## Kill switch

`visualEditor({ enabled: false })`, or `VISUAL_EDITOR=off` in the server's environment, returns the Payload config untouched: no controller in the edit view, no "Edit on page" or "Open editor" buttons, and `/admin/visual-editor/...` is a 404. The env var wins over `enabled: true`. The import map can keep the editor's entries; nothing loads them.

With the editor on, the admin controller sits behind an error boundary. A crash renders nothing and logs once, and Payload's edit form keeps working and saving. In the full-screen view it also opens the fields panel. Outside production, `globalThis.__ST_VE_CRASH__ = true` in the admin window makes the controller throw, for testing that path.

## Tests

The commands, the test site and what CI runs are in [CONTRIBUTING.md](CONTRIBUTING.md).
