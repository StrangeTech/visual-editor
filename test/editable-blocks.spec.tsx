/**
 * <EditableBlocks>: in draft mode with the editor on, a `display: contents` element
 * around the site's blocks carrying the page's scope, the container mark and the blocks marker;
 * otherwise the children exactly as they were. `next/headers` needs a request, so draftMode is
 * stubbed.
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const draft = vi.hoisted(() => ({ isEnabled: false }))
vi.mock('next/headers.js', () => ({ draftMode: async () => draft }))

import { EditableBlocks } from '../src/react/EditableBlocks'

const blocks = (
  <>
    <div className="my-16">One</div>
    <div className="my-16">Two</div>
  </>
)
const PLAIN = '<div class="my-16">One</div><div class="my-16">Two</div>'

const render = async (props: Omit<Parameters<typeof EditableBlocks>[0], 'children'>) =>
  renderToStaticMarkup(await EditableBlocks({ ...props, children: blocks }))

afterEach(() => {
  draft.isEnabled = false
  vi.unstubAllEnvs()
})

describe('EditableBlocks', () => {
  it('renders the blocks unchanged outside draft mode', async () => {
    expect(await render({ doc: { id: 4 }, path: 'layout' })).toBe(PLAIN)
  })

  it('wraps them in draft mode, with the scope, the container and the blocks marker', async () => {
    draft.isEnabled = true
    expect(await render({ doc: { id: 4 }, path: 'layout' })).toBe(
      `<div data-pve-scope="collection:pages;id:4" data-pve-container="layout" data-pve-blocks="layout" style="display:contents">${PLAIN}</div>`,
    )
  })

  it('takes another collection', async () => {
    draft.isEnabled = true
    expect(await render({ collection: 'posts', doc: { id: 'a1' }, path: 'blocks' })).toContain(
      'data-pve-scope="collection:posts;id:a1"',
    )
  })

  it('renders the blocks unchanged for a page with no id (the template before its seed) or no doc', async () => {
    draft.isEnabled = true
    expect(await render({ doc: {}, path: 'layout' })).toBe(PLAIN)
    expect(await render({ doc: null, path: 'layout' })).toBe(PLAIN)
  })

  it('renders the blocks unchanged with VISUAL_EDITOR=off, even in draft mode', async () => {
    draft.isEnabled = true
    vi.stubEnv('VISUAL_EDITOR', 'off')
    expect(await render({ doc: { id: 4 }, path: 'layout' })).toBe(PLAIN)
  })
})
