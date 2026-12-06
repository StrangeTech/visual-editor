import { describe, expect, it } from 'vitest'

import { createEditable } from '../src/react'

describe('createEditable', () => {
  it('spreads field, row, container and scope attributes when enabled', () => {
    const edit = createEditable(true)
    expect(edit.enabled).toBe(true)
    expect(edit.field('layout.0.heading')).toEqual({ 'data-pve-field': 'layout.0.heading' })
    expect(edit.row('layout.0', { blockType: 'hero', id: 'abc' })).toEqual({
      'data-pve-block-type': 'hero',
      'data-pve-field': 'layout.0',
      'data-pve-row': 'abc',
    })
    expect(edit.container('layout')).toEqual({ 'data-pve-container': 'layout' })
    expect(edit.scope({ collection: 'pages', id: '1' })).toEqual({ 'data-pve-scope': 'collection:pages;id:1' })
    expect(edit.scope({ collection: 'pages', id: 7 })).toEqual({ 'data-pve-scope': 'collection:pages;id:7' })
    expect(edit.scope({ global: 'header' })).toEqual({ 'data-pve-scope': 'global:header' })
  })

  it('returns {} from every method when disabled (public HTML stays clean)', () => {
    const edit = createEditable(false)
    expect(edit.enabled).toBe(false)
    expect(edit.scope({ collection: 'pages', id: 1 })).toEqual({})
    expect(edit.scope({ global: 'header' })).toEqual({})
    expect(edit.container('layout')).toEqual({})
    expect(edit.row('layout.0', { blockType: 'hero', id: 'abc' })).toEqual({})
    expect(edit.field('layout.0.heading')).toEqual({})

    const nested = edit.at('layout.0')
    expect(nested.enabled).toBe(false)
    expect(nested.field('heading')).toEqual({})
    expect(nested.row('items.0', { id: 'x' })).toEqual({})
    expect(nested.container('items')).toEqual({})
    expect(nested.scope({ global: 'footer' })).toEqual({})
  })

  it('keeps two Editables independent when used interleaved', () => {
    const draft = createEditable(true)
    const published = createEditable(false)

    for (let i = 0; i < 3; i++) {
      expect(published.field(`layout.${i}.heading`)).toEqual({})
      expect(draft.field(`layout.${i}.heading`)).toEqual({ 'data-pve-field': `layout.${i}.heading` })
      expect(published.at(`layout.${i}`).row('', { id: `r${i}` })).toEqual({})
      expect(draft.at(`layout.${i}`).field('intro')).toEqual({ 'data-pve-field': `layout.${i}.intro` })
    }

    // Creating a new one in either state changes neither existing one
    createEditable(true)
    createEditable(false)
    expect(published.container('layout')).toEqual({})
    expect(draft.container('layout')).toEqual({ 'data-pve-container': 'layout' })
  })

  it('composes at() prefixes with dots', () => {
    const edit = createEditable(true)
    expect(edit.at('layout.0').field('heading')).toEqual({ 'data-pve-field': 'layout.0.heading' })
    expect(edit.at('layout').at('0').at('links').field('0.link')).toEqual({
      'data-pve-field': 'layout.0.links.0.link',
    })
    expect(edit.at('layout.2').row('items.1', { blockType: null, id: 'i1' })).toEqual({
      'data-pve-field': 'layout.2.items.1',
      'data-pve-row': 'i1',
    })
    expect(edit.at('layout.2').container('items')).toEqual({ 'data-pve-container': 'layout.2.items' })
  })

  it("treats at('') as identity and leaves scope unprefixed", () => {
    const edit = createEditable(true)
    expect(edit.at('')).toBe(edit)
    expect(edit.at('').field('title')).toEqual({ 'data-pve-field': 'title' })
    expect(edit.at('layout.0').at('').field('heading')).toEqual({ 'data-pve-field': 'layout.0.heading' })
    expect(edit.at('layout.0').scope({ collection: 'pages', id: 'abc' })).toEqual({
      'data-pve-scope': 'collection:pages;id:abc',
    })
  })

  it('marks the prefix itself when the path is empty', () => {
    const row = createEditable(true).at('layout.3')
    expect(row.row('', { blockType: 'cta', id: 'c3' })).toEqual({
      'data-pve-block-type': 'cta',
      'data-pve-field': 'layout.3',
      'data-pve-row': 'c3',
    })
  })
})
