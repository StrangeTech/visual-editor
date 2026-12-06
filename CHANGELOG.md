# Changelog

## 0.3.0 (unreleased)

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
