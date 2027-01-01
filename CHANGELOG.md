# Changelog

## 0.3.3 (1 January 2027)

- **Changed:** in the full-screen view, clicking a section on the page no longer puts the cursor in the panel's first field. The section opens in the panel and the page keeps focus. Press Enter to go to the section's first field. Opening a section from the panel's list still goes straight to that field.
- Cmd/Ctrl+C and V act on the section you clicked. The panel could take focus from the page first, and nothing was copied or pasted. After a paste, click a section on the page before you paste again.
- The arrow keys step through the page's fields and sections without leaving the page, so Cmd/Ctrl+C copies the section they reach. Focus moved to the panel at the first section.
- When you click another section, the panel no longer goes back to the one selected before, or to one you have just pasted.
- `visual-editor init` writes `collection` on `<EditableBlocks>` when a route shows another collection's sections, such as posts, and asks for it when it can't tell. It wrote none, so the editor took the document for a page: its sections couldn't be clicked, and a click could ask to open the page with the same ID. If `init` has already wrapped such a route, add it yourself: `<EditableBlocks collection="posts" doc={post} path="layout">`. Nothing changes for pages.
- A page with both `<VisualEditing>` and `<VisualEditorScript />` starts one editor. It started two, which drew every outline twice and sent each click to the admin twice. You don't need to take either out.
- **Changed:** `visual-editor check` lists rich text that holds a block, such as a banner in a post, as not marked when its own paragraphs are on the page. It said not shown, though nobody could click it, and it could hide another field with the same words. `check` can now exit with 1 on a site where it exited with 0, which fails a CI job that runs it. Mark the rich text by hand to clear it.
- In Safari, a page keeps its section buttons and outlines when the preview moves to another page and back without a full load. The editor connected again but wasn't told what to mark.
- The full-screen view's top bar stays on one row in a window 1024px wide or narrower, such as a tablet. Its buttons stacked up and spilled over the page.
- The rich text toolbar no longer covers the first line in the field popover. In the panel it sat against the text.
- Clicking a section on a post no longer logs `id.startsWith is not a function` in the admin.

## 0.3.2 (30 December 2026)

- Payload 3.97 is supported. npm refused to install the editor beside it.
- The Fields to fix list no longer keeps an error on a hidden field after a publish goes through. It stayed until the page was reloaded.
- When the connection drops for a moment, the Fields to fix list still shows the newest errors from a failed publish, and opens again once the fields can be checked.

## 0.3.1 (11 December 2026)

- Payload 3.95 and 3.96 are supported. npm refused to install the editor beside them.
- The Fields to fix list no longer closes or flickers while its fields are still broken. A check that answered just after a failed publish could do either.
- On a collection that isn't pages, the panel uses the collection's own name ("Post settings") and shows no sections list where there can't be sections.
- A click on the logo of a header that appears after the page loads opens the header.
- Switching the editor off no longer changes a name the page gave an accordion while editing.

## 0.3.0 (7 December 2026)

The first public release, published from this repo.

Click-to-edit for Payload CMS Live Preview. Editors click a heading, a paragraph, a link or an image on the page and edit it there. Every change goes to the draft.

- One click opens a field, next to it or in the form beside the preview.
- Headings, labels, buttons and short text can be typed on the page.
- Sections can be added, duplicated, moved and removed on the page, and copied from one page into another.
- A full-screen view with an outline of the page's sections.
- After a failed save or publish, the full-screen view lists every field to fix.
- Automatic markup on sites built like Payload's website template, so no markup is needed.
- `visual-editor init` sets the editor up, and `visual-editor check` lists what is clickable on each page.
- Visitors get none of it: the editor's script loads in draft mode only.

Tested on Payload 3.94 with Next 16, React 19 and Postgres, in Chromium and WebKit.
