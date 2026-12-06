// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { isValidInboundPayload } from '../src/core'
import { scanScopes } from '../src/core/scanner'

/**
 * The logo comes from the brand file, so a click on it asks for its global by scope alone,
 * and the admin opens a global only when the page reports it. A header with no nav items, or a
 * footer with every field empty, has no marked field, so the page reports every scope it draws as
 * well as its regions.
 */
describe('the scopes on the page', () => {
  it('include a document with no marked field', () => {
    document.body.innerHTML = `
      <header data-pve-scope="global:header"><a href="/">Logo</a></header>
      <main data-pve-scope="collection:pages;id:3">
        <h1 data-pve-field="title">Home</h1>
        <div data-pve-scope="collection:pages;id:3"></div>
      </main>
      <footer data-pve-scope="global:footer"></footer>`
    expect(scanScopes()).toEqual(['global:header', 'collection:pages;id:3', 'global:footer'])
  })

  it('travel with the regions, as strings only', () => {
    const region = { kind: 'field', path: 'title', regionId: 'r', scope: 'global:header' }
    expect(isValidInboundPayload('regions', { regions: [region], scopes: ['global:header'] })).toBe(
      true,
    )
    expect(isValidInboundPayload('regions', { regions: [region], scopes: [7] })).toBe(false)
    expect(isValidInboundPayload('regions', { regions: [region], scopes: 'global:header' })).toBe(
      false,
    )
  })
})
