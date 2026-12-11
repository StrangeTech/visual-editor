import type { PluginTranslationKey, PluginTranslations } from '../translations/index'

import { useTranslation } from '../internal/payload-internals'

/** Payload's own keys the plugin reuses — already translated in every admin language. */
type PayloadTranslationKey =
  | 'fields:addLabel'
  | 'general:close'
  | 'general:locale'
  | 'general:remove'

export type PveTranslate = (
  key: PayloadTranslationKey | PluginTranslationKey,
  vars?: Record<string, number | string>,
) => string

/** Payload's `useTranslation`, narrowed to the keys the plugin uses. */
export const usePveTranslation = (): {
  i18n: { fallbackLanguage?: string; language: string }
  t: PveTranslate
} => {
  const { i18n, t } = useTranslation<PluginTranslations, PluginTranslationKey>()
  return { i18n, t }
}
