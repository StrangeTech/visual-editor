import type { PveScopeRef } from '../../core'

import { parseScope } from '../../core'
import { isValidDataPath } from './formFocus'

export type DocSwitchTarget = PveScopeRef & { focusPath?: string }

/**
 * Which document a doc-switch request from the preview may open. The scope and path come from
 * the page, which anything on it can forge, its own `regions` report included. So the admin's
 * config decides first: a document of a collection the editor edits, or one of the site's globals
 * (the header and footer drawn on every page; render-document still checks access). Being reported
 * by the page is a second check, never the first.
 */
export const docSwitchTarget = ({
  collections,
  globals,
  path,
  regionScopes,
  scope,
}: {
  /** The collections the editor edits, from its runtime config. */
  collections: string[]
  /** The site's globals, from the admin's config. */
  globals: string[]
  path?: string
  /** The scopes the page reports: its regions', and every document it draws. */
  regionScopes: Iterable<string>
  scope: string
}): DocSwitchTarget | null => {
  const parsed = parseScope(scope)
  if (!parsed) {
    return null
  }
  const allowed =
    'global' in parsed
      ? globals.includes(parsed.global)
      : parsed.id != null && parsed.id !== '' && collections.includes(parsed.collection)
  if (!allowed || ![...regionScopes].includes(scope)) {
    return null
  }
  return { ...parsed, focusPath: path && isValidDataPath(path) ? path : undefined }
}
