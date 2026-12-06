import { isValidDataPath, PVE_ATTR } from '../attrs'

/** A CSS string. A raw line break of any kind would end it, so each becomes a space. */
const cssString = (text: string): string =>
  `"${text.replace(/["\\]/g, '\\$&').replace(/[\r\n\f]/g, ' ')}"`

/**
 * Placeholders for fields emptied to nothing, in edit mode only. An empty field draws nothing,
 * so it could not be clicked on the page; while editing, its element shows the field's name, faint,
 * in the field's own type, and stays one line tall. A stylesheet in the page's head: the SDK only
 * runs in draft mode, and only adds it in edit mode, so public HTML never changes. Fields that a
 * block leaves out of the page when empty have no element and get no placeholder.
 */
export class EmptyFieldPlaceholders {
  private style: HTMLStyleElement | null = null
  private last = ''

  mount(doc: Document = document): void {
    if (this.style) {
      return
    }
    const style = doc.createElement('style')
    // Its text changes only when the names do, so the rescan it causes settles at once
    style.setAttribute('data-pve-empty-fields', '')
    doc.head.appendChild(style)
    this.style = style
    this.last = ''
  }

  /** `labels` by path, from the admin's names; `fallback` for a field it has not named. */
  update(labels: Record<string, { label: string } | undefined>, fallback: string): void {
    if (!this.style) {
      return
    }
    const field = `[${PVE_ATTR.field}]:not([${PVE_ATTR.row}]):not(img):not(picture):not(video)`
    const rules = [
      `${field}:empty{min-width:4ch;min-height:1lh}`,
      `${field}:empty::before{content:${cssString(fallback)};opacity:.4;pointer-events:none}`,
    ]
    for (const [path, info] of Object.entries(labels)) {
      if (info?.label && isValidDataPath(path)) {
        // The same chain plus the path, so it outranks the fallback above
        rules.push(`${field}[${PVE_ATTR.field}="${path}"]:empty::before{content:${cssString(info.label)}}`)
      }
    }
    const css = rules.join('\n')
    if (css !== this.last) {
      this.last = css
      this.style.textContent = css
    }
  }

  unmount(): void {
    this.style?.remove()
    this.style = null
    this.last = ''
  }
}
