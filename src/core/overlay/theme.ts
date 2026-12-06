import type { PveTheme } from '../protocol'

/*
 * The overlay's look. It renders inside the page, where the admin's custom properties and
 * fonts don't exist, so the admin sends its brand roles and faces in `hello` (PveTheme) and they
 * land here as custom properties on the layer. Until they arrive, system colours stand in: never
 * a brand colour of our own.
 *
 * Sizes are written in admin pixels. The admin scales the preview down to fit it (`--u` is
 * one over that scale), so borders multiply by `--u` and the tags, markers and chips scale by it,
 * which keeps them the size the admin's own chrome is drawn at.
 */
const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.layer {
  --u: 1;
  --pve-accent: var(--pve-theme-accent, Highlight);
  --pve-on-accent: var(--pve-theme-on-accent, HighlightText);
  --pve-light: var(--pve-theme-light, Canvas);
  --pve-dark: var(--pve-theme-dark, CanvasText);
  --pve-font-ui: var(--pve-theme-font-ui, ui-sans-serif, system-ui, sans-serif);
  --pve-font-mono: var(--pve-theme-font-mono, ui-monospace, monospace);
  --pve-halo: color-mix(in oklab, var(--pve-light) 85%, white);
  --pve-chrome: color-mix(in oklab, var(--pve-light) 38%, white);
  --pve-line-strong: color-mix(in oklab, var(--pve-dark) 30%, transparent);
  --pve-on-line: color-mix(in oklab, var(--pve-on-accent) 24%, transparent);
  --pve-tint: color-mix(in oklab, var(--pve-accent) 7%, transparent);
  /* A field's validation error while it is typed on the page: Payload's own error red */
  --pve-error: #c02e1b;
  position: fixed;
  inset: 0;
  pointer-events: none;
  font-family: var(--pve-font-ui);
  -webkit-font-smoothing: antialiased;
}
/* Holding Alt shows the page as visitors see it; a field being typed stays as it is. */
.layer.browsing > :not(.inline) { visibility: hidden !important; }

.box {
  position: fixed;
  display: none;
  pointer-events: none;
  border-radius: calc(2px * var(--u));
}
[data-pve-hover-box] {
  border: calc(1.5px * var(--u)) solid var(--pve-accent);
  background: var(--pve-tint);
}
[data-pve-locked-box] {
  border: calc(1.5px * var(--u)) solid var(--pve-accent);
}
[data-pve-locked-box].is-section {
  border-width: calc(2px * var(--u));
  border-radius: 0;
  box-shadow:
    inset 0 0 0 calc(1px * var(--u)) var(--pve-halo),
    0 0 0 calc(1px * var(--u)) var(--pve-halo);
}
[data-pve-flash-box] {
  border: calc(2px * var(--u)) solid var(--pve-accent);
  background: var(--pve-tint);
}
[data-pve-outline] {
  border: calc(1px * var(--u)) dashed var(--pve-accent);
}

/* Tags: the field's name, the section's number and name. Admin-sized, so they scale by --u. */
.tag {
  position: fixed;
  display: none;
  align-items: center;
  gap: 7px;
  height: 24px;
  max-width: 480px;
  padding: 0 9px;
  border-radius: 3px 3px 0 0;
  background: var(--pve-accent);
  color: var(--pve-on-accent);
  font: 500 12px/1 var(--pve-font-ui);
  white-space: nowrap;
  pointer-events: none;
  transform: scale(var(--u));
  transform-origin: 0 0;
}
.tag.inside { border-radius: 0 0 3px 0; }
.tag .name { overflow: hidden; text-overflow: ellipsis; }
.tag svg { flex: none; width: 13px; height: 13px; }
.num {
  font: 400 11px/1 var(--pve-font-mono);
  font-feature-settings: 'tnum';
}
.tag.hover { opacity: 0.85; }

/* The section tag is a control: it selects its section, and in the edit view carries its actions. */
[data-pve-chip] { pointer-events: auto; padding: 0; gap: 0; max-width: none; }
[data-pve-chip] button {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 24px;
  padding: 0 9px;
  color: var(--pve-on-accent);
  font: 500 12px/1 var(--pve-font-ui);
  cursor: pointer;
  white-space: nowrap;
}
[data-pve-chip] button[data-pve-chip-action='drag'] { order: -1; padding: 0 2px 0 7px; cursor: grab; }
[data-pve-chip] button[data-pve-chip-action='select'] { cursor: default; }
[data-pve-chip] .label {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 24px;
  padding: 0 10px 0 9px;
}
[data-pve-chip] .vr { flex: none; width: 1px; height: 14px; background: var(--pve-on-line); }
[data-pve-chip] button:focus-visible,
.seam:focus-visible,
[data-pve-empty-add]:focus-visible {
  outline: 2px solid var(--pve-on-accent);
  outline-offset: -4px;
}
@media (hover: hover) {
  [data-pve-chip] button:not([data-pve-chip-action='select']):hover {
    background: color-mix(in oklab, var(--pve-on-accent) 15%, transparent);
  }
}

/* One "Add section" per gap: every gap keeps one for the keyboard, drawn only for the gap
   under the pointer, holding focus, or pointed at from the panel. */
.seam {
  all: unset;
  box-sizing: border-box;
  position: fixed;
  display: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 26px;
  padding: 0 11px 0 8px;
  border-radius: 3px;
  background: var(--pve-accent);
  color: var(--pve-on-accent);
  box-shadow: 0 0 0 2px var(--pve-halo);
  font: 500 12px/1 var(--pve-font-ui);
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
  transform: scale(var(--u));
  transform-origin: 0 0;
}
.seam svg { flex: none; width: 13px; height: 13px; }
.seam.idle { opacity: 0; pointer-events: none; }

/* Waiting for the page: an edited field or a section op whose result hasn't rendered yet. */
.pending {
  position: fixed;
  pointer-events: none;
  border: calc(1.5px * var(--u)) solid var(--pve-accent);
  border-radius: calc(2px * var(--u));
  background-color: var(--pve-tint);
  background-image: linear-gradient(
    100deg,
    transparent 35%,
    color-mix(in oklab, var(--pve-accent) 16%, transparent) 50%,
    transparent 65%
  );
  background-size: 250% 100%;
  background-repeat: no-repeat;
  animation: pve-sweep 1.8s ease-in-out infinite;
}
@keyframes pve-sweep {
  from { background-position: 120% 0; }
  to { background-position: -20% 0; }
}
.pending-tag { display: flex; }
.pending-tag .dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pve-breathe 1.8s ease-in-out infinite;
}
@keyframes pve-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
@media (prefers-reduced-motion: reduce) {
  .pending { animation: none; background-image: none; }
  .pending-tag .dot { animation: none; }
}

[data-pve-drop-indicator] {
  position: fixed;
  display: none;
  background: var(--pve-accent);
  box-shadow: 0 0 0 calc(1px * var(--u)) var(--pve-halo);
}

/* An empty list while editing: a dashed box over it with the list's own Add, and for a list
   inside a section a note. The box takes no clicks; its button does. */
[data-pve-empty] {
  box-sizing: border-box;
  position: fixed;
  display: flex;
  align-items: center;
  justify-content: center;
  border: calc(1px * var(--u)) dashed var(--pve-accent);
  border-radius: calc(3px * var(--u));
  background: var(--pve-tint);
  pointer-events: none;
}
[data-pve-empty] .empty-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  transform: scale(var(--u));
}
/* On a light chip, so it reads on a dark section as well as a light one */
[data-pve-empty] .empty-note {
  margin: 0;
  padding: 4px 8px;
  border-radius: 3px;
  background: var(--pve-halo);
  color: var(--pve-dark);
  font: 400 13px/1.3 var(--pve-font-ui);
}
[data-pve-empty] .empty-note[hidden] { display: none; }
[data-pve-empty-add] {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px 0 9px;
  border-radius: 3px;
  background: var(--pve-accent);
  color: var(--pve-on-accent);
  font: 500 12.5px/1 var(--pve-font-ui);
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto;
}
[data-pve-empty-add] svg { flex: none; width: 13px; height: 13px; }

/* Typing on the page: the field's source laid over it, in the page's own type (copied onto
   the editor), the marks faint, a frame and tag in the admin's accent, chips under it. */
.inline-editor {
  position: fixed;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  box-sizing: content-box;
  white-space: pre-wrap;
  pointer-events: auto;
  caret-color: currentColor;
  cursor: text;
}
.inline-editor.is-inline { white-space: pre; min-width: 1px; }
.inline-editor::highlight(pve-inline-mark) {
  color: color-mix(in oklab, var(--pve-accent) 48%, transparent);
}
.inline-editor::highlight(pve-inline-emph) { color: var(--pve-inline-emph, inherit); }
.inline-editor::selection {
  background: color-mix(in oklab, var(--pve-accent) 22%, transparent);
}
.inline-break {
  position: fixed;
  display: none;
  color: color-mix(in oklab, var(--pve-accent) 55%, transparent);
  font-family: var(--pve-font-ui);
  font-weight: 400;
  line-height: 1;
  pointer-events: none;
}
.inline-frame {
  position: fixed;
  pointer-events: none;
  border: calc(1.5px * var(--u)) solid var(--pve-accent);
  border-radius: calc(2px * var(--u));
}
.inline-frame.is-invalid { border-color: var(--pve-error); }
.inline-tag { display: flex; }
.inline-tag .state { font-weight: 400; }
.inline-foot {
  position: fixed;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  pointer-events: none;
  transform: scale(var(--u));
  transform-origin: 0 0;
}
.inline-foot-start { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.inline-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 0 9px;
  border-radius: 3px;
  background: var(--pve-dark);
  color: var(--pve-light);
  font: 500 11.5px/1.3 var(--pve-font-ui);
  white-space: nowrap;
}
.inline-chip kbd {
  padding: 1px 5px;
  border: 1px solid color-mix(in oklab, var(--pve-light) 30%, transparent);
  border-radius: 3px;
  background: color-mix(in oklab, var(--pve-light) 14%, transparent);
  color: var(--pve-light);
  font: 500 10.5px/1.3 var(--pve-font-mono);
}
.inline-chip .dot { opacity: 0.5; }
.inline-counter {
  flex: none;
  background: var(--pve-light);
  color: var(--pve-dark);
  box-shadow: 0 0 0 1px var(--pve-line-strong);
  font: 500 11px/1.3 var(--pve-font-mono);
}
.inline-counter.is-over { box-shadow: 0 0 0 1.5px var(--pve-error); color: var(--pve-error); }
.inline-error {
  white-space: normal;
  background: var(--pve-error);
  color: #fff;
}
`

/**
 * Puts the overlay's stylesheet into its shadow root: a constructed sheet where the browser has
 * them, which a strict style-src policy doesn't block, else a <style> element.
 */
export const installOverlayStyles = (root: ShadowRoot): void => {
  const doc = root.ownerDocument
  const win = doc.defaultView as (Window & typeof globalThis) | null
  if (win && 'adoptedStyleSheets' in root && typeof win.CSSStyleSheet === 'function') {
    try {
      const sheet = new win.CSSStyleSheet()
      sheet.replaceSync(CSS)
      root.adoptedStyleSheets = [sheet]
      return
    } catch {
      // Fall through to a <style> element
    }
  }
  const style = doc.createElement('style')
  style.textContent = CSS
  root.appendChild(style)
}

// A colour or font stack from the admin, written into a custom property: nothing that could end
// the declaration.
const SAFE_VALUE = /^[^;{}<>\\]*$/

const THEME_PROPERTIES: [keyof PveTheme, string][] = [
  ['accent', '--pve-theme-accent'],
  ['onAccent', '--pve-theme-on-accent'],
  ['light', '--pve-theme-light'],
  ['dark', '--pve-theme-dark'],
  ['fontBody', '--pve-theme-font-ui'],
  ['fontMono', '--pve-theme-font-mono'],
]

/** Writes the admin's roles and faces onto the layer. Missing ones keep the system fallbacks. */
export const applyTheme = (layer: HTMLElement, theme: PveTheme | undefined): void => {
  for (const [key, property] of THEME_PROPERTIES) {
    const value = theme?.[key]
    if (typeof value === 'string' && value.trim() && SAFE_VALUE.test(value)) {
      layer.style.setProperty(property, value.trim())
    } else {
      layer.style.removeProperty(property)
    }
  }
}

/** One over the preview's scale, so admin-sized chrome stays admin-sized. */
export const applyScale = (layer: HTMLElement, scale: number): void => {
  layer.style.setProperty('--u', String(unitFor(scale)))
}

export const unitFor = (scale: number): number =>
  Number.isFinite(scale) && scale > 0.05 && scale < 20 ? 1 / scale : 1

const FONT_SRC =
  /^url\(\s*["']?(https?:\/\/|\/)[^"')\s]+["']?\s*\)(\s*format\(\s*["'][a-z0-9-]+["']\s*\))?$/i

/**
 * Adds the admin's body and mono faces to the page's font set, unless the page already has a face
 * of that family. FontFace objects need no <style> in the page and reach the overlay's shadow tree.
 * Returns a function that takes them out again.
 */
export const loadThemeFonts = (doc: Document, theme: PveTheme | undefined): (() => void) => {
  const fontSet = doc.fonts as FontFaceSet | undefined
  const FontFaceCtor = (doc.defaultView as (Window & typeof globalThis) | null)?.FontFace
  if (!fontSet || typeof FontFaceCtor !== 'function' || !theme?.fonts?.length) {
    return () => {}
  }
  const existing = new Set<string>()
  fontSet.forEach((face) => existing.add(face.family.replace(/^["']|["']$/g, '')))
  const added: FontFace[] = []
  for (const font of theme.fonts.slice(0, 6)) {
    const family = font.family?.trim()
    const src = font.src?.trim()
    if (!family || !src || !SAFE_VALUE.test(family) || existing.has(family)) {
      continue
    }
    // A src list: take the first url() it names
    const first = src.split(/,(?=\s*url\()/)[0]!.trim()
    if (!FONT_SRC.test(first)) {
      continue
    }
    try {
      const face = new FontFaceCtor(family, first, {
        display: 'swap',
        ...(font.style ? { style: font.style } : {}),
        ...(font.weight ? { weight: font.weight } : {}),
      })
      fontSet.add(face)
      void face.load().catch(() => {})
      added.push(face)
    } catch {
      // An invalid descriptor leaves the fallback stack in place
    }
  }
  return () => {
    for (const face of added) {
      fontSet.delete(face)
    }
  }
}
