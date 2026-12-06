import type { PveTheme } from '../../core'

/** The kit's brand roles (`brandCss` writes them on :root), read as resolved colours. */
const ROLE_PROPERTIES = {
  accent: '--brand-role-accent',
  dark: '--brand-role-dark',
  light: '--brand-role-light',
  onAccent: '--brand-role-on-accent',
} as const

const firstFamily = (stack: string): string =>
  stack
    .split(',')[0]!
    .trim()
    .replace(/^["']|["']$/g, '')

/** `url("../media/x.woff2") format("woff2")` → the same with an absolute URL, resolved against the stylesheet. */
const absoluteSrc = (src: string, base: string): null | string => {
  const match = /url\(\s*["']?([^"')]+)["']?\s*\)(\s*format\([^)]*\))?/.exec(src)
  if (!match) {
    return null
  }
  try {
    return `url("${new URL(match[1]!, base).href}")${match[2] ?? ''}`
  } catch {
    return null
  }
}

/** The admin's own @font-face rules for these families, so the page can load the same files. */
const fontFacesFor = (doc: Document, families: string[]): NonNullable<PveTheme['fonts']> => {
  const wanted = new Set(families.filter(Boolean))
  const faces: NonNullable<PveTheme['fonts']> = []
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      // A cross-origin sheet can't be read; its faces stay the admin's own
      continue
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) {
        continue
      }
      const family = firstFamily(rule.style.getPropertyValue('font-family'))
      if (!wanted.has(family)) {
        continue
      }
      const src = absoluteSrc(rule.style.getPropertyValue('src'), sheet.href ?? doc.baseURI)
      if (src) {
        faces.push({
          family,
          src,
          style: rule.style.getPropertyValue('font-style') || undefined,
          weight: rule.style.getPropertyValue('font-weight') || undefined,
        })
      }
    }
  }
  return faces
}

/**
 * What the overlay inside the page needs to look like the admin: the brand roles and the admin's
 * body and mono faces (with their files, since the page has no @font-face for them).
 */
export const readEditorTheme = (doc: Document = document): PveTheme => {
  const root = doc.defaultView?.getComputedStyle(doc.documentElement)
  const body = doc.body ? doc.defaultView?.getComputedStyle(doc.body) : undefined
  const theme: PveTheme = {}
  if (root) {
    for (const [key, property] of Object.entries(ROLE_PROPERTIES) as [
      keyof typeof ROLE_PROPERTIES,
      string,
    ][]) {
      const value = root.getPropertyValue(property).trim()
      if (value) {
        theme[key] = value
      }
    }
    const mono = root.getPropertyValue('--font-mono').trim()
    if (mono) {
      theme.fontMono = mono
    }
  }
  if (body?.fontFamily) {
    theme.fontBody = body.fontFamily
  }
  theme.fonts = fontFacesFor(doc, [
    firstFamily(theme.fontBody ?? ''),
    firstFamily(theme.fontMono ?? ''),
  ])
  return theme
}
