import { describe, expect, it } from 'vitest'

import { docSwitchTarget } from '../src/plugin/utils/docSwitch'

/**
 * The doc-switch guard trusted the page's own `regions`
 * message. A forged `regions` naming `collection:users;id:1`, then a matching request, passed it.
 * Targets now come from the admin's config first; a region on the page is a second check.
 */
const allowed = {
  // The collections the editor edits, from the plugin's runtime config
  collections: ['pages'],
  // Every global the site configures: the header and footer drawn on each page
  globals: ['header', 'footer'],
}

describe('which documents a doc-switch request may open', () => {
  it('opens a global the site configures, at the clicked field', () => {
    expect(
      docSwitchTarget({ ...allowed, path: 'navItems.0.link', regionScopes: ['global:header'], scope: 'global:header' }),
    ).toEqual({ focusPath: 'navItems.0.link', global: 'header' })
  })

  it('opens a document of a collection the editor edits', () => {
    expect(
      docSwitchTarget({ ...allowed, regionScopes: ['collection:pages;id:7'], scope: 'collection:pages;id:7' }),
    ).toEqual({ collection: 'pages', focusPath: undefined, id: '7' })
  })

  it('refuses a collection the editor does not edit, even when a region on the page names it', () => {
    expect(
      docSwitchTarget({ ...allowed, regionScopes: ['collection:users;id:1'], scope: 'collection:users;id:1' }),
    ).toBeNull()
  })

  it('refuses a global the site does not have, even when a region names it', () => {
    expect(docSwitchTarget({ ...allowed, regionScopes: ['global:secrets'], scope: 'global:secrets' })).toBeNull()
  })

  it('refuses an allowed document no region on the page carries', () => {
    expect(docSwitchTarget({ ...allowed, regionScopes: [], scope: 'global:footer' })).toBeNull()
  })

  it('drops a broken field path but still opens the document', () => {
    expect(
      docSwitchTarget({ ...allowed, path: 'a..b', regionScopes: ['global:footer'], scope: 'global:footer' }),
    ).toEqual({ focusPath: undefined, global: 'footer' })
  })

  it('refuses a collection document with no id, and scopes that do not parse', () => {
    expect(docSwitchTarget({ ...allowed, regionScopes: ['collection:pages'], scope: 'collection:pages' })).toBeNull()
    expect(docSwitchTarget({ ...allowed, regionScopes: ['nonsense'], scope: 'nonsense' })).toBeNull()
  })
})
