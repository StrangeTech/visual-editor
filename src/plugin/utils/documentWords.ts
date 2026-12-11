import type { PveTranslate } from '../hooks/usePveTranslation'

/** The collection whose documents the editor's own words already name: "Page", "Page settings". */
const PAGES_SLUG = 'pages'

export type DocumentWords = {
  /** The document, as the way back to it: "Post". */
  name: string
  /** What the panel holds, for a screen reader: "Post and its sections". */
  panel: string
  /** Its fields outside the sections: "Post settings". */
  settings: string
}

/** A label in the admin's language, then its fallback, then its first, as Payload picks one. */
const labelIn = (label: unknown, i18n: { fallbackLanguage?: string; language: string }): string => {
  if (typeof label === 'string') {
    return label
  }
  const words = (label && typeof label === 'object' ? label : {}) as Record<string, unknown>
  const picked =
    words[i18n.language] || words[i18n.fallbackLanguage ?? ''] || Object.values(words)[0]
  return typeof picked === 'string' ? picked : ''
}

/**
 * What the panel calls the document being edited: a page by the editor's own words, anything else
 * by its collection's singular label or its global's label, and by its slug when that has no words.
 */
export const documentWords = ({
  hasSections,
  i18n,
  label,
  slug,
  t,
}: {
  hasSections: boolean
  i18n: { fallbackLanguage?: string; language: string }
  label: unknown
  slug: string
  t: PveTranslate
}): DocumentWords => {
  if (slug === PAGES_SLUG) {
    return {
      name: t('pluginVisualEditor:page'),
      panel: t('pluginVisualEditor:panel'),
      settings: t('pluginVisualEditor:pageSettings'),
    }
  }
  const name = labelIn(label, i18n) || slug
  return {
    name,
    panel: hasSections ? t('pluginVisualEditor:documentPanel', { label: name }) : name,
    settings: t('pluginVisualEditor:documentSettings', { label: name }),
  }
}
