/*
 * `@strangetech/visual-editor/editable`: what a server component on a public route may import.
 * No client components, so nothing here reaches a visitor's browser. `/react` re-exports
 * `<VisualEditing>` and is imported by client components, so <VisualEditorScript>, which reads
 * `next/headers`, stays out of it.
 */
export { createEditable } from './editable'
export type { EditAttrs, Editable } from './editable'
export { EditableBlocks } from './EditableBlocks'
export type { EditableBlocksProps } from './EditableBlocks'
export { VISUAL_EDITOR_SCRIPT_SRC, VisualEditorScript } from './VisualEditorScript'
export type { VisualEditorScriptProps } from './VisualEditorScript'
