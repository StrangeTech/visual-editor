// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { EmptyFieldPlaceholders } from '../src/core/overlay/emptyFields'

/** A field emptied to nothing keeps a placeholder while editing, so it can still be clicked. */
describe('empty field placeholders', () => {
  const placeholders = new EmptyFieldPlaceholders()
  afterEach(() => placeholders.unmount())

  const css = () => document.querySelector('style[data-pve-empty-fields]')?.textContent ?? null

  it('adds one stylesheet while editing, naming each field by its label, and removes it after', () => {
    placeholders.mount()
    placeholders.update({ 'layout.0.heading': { label: 'Headline' } }, 'Empty')
    expect(css()).toContain(
      '[data-pve-field]:not([data-pve-row]):not(img):not(picture):not(video):empty::before{content:"Empty"',
    )
    expect(css()).toContain(
      ':not(video)[data-pve-field="layout.0.heading"]:empty::before{content:"Headline"}',
    )
    placeholders.mount()
    expect(document.querySelectorAll('style[data-pve-empty-fields]')).toHaveLength(1)
    placeholders.unmount()
    expect(css()).toBeNull()
  })

  it('keeps hostile labels and paths out of the stylesheet', () => {
    placeholders.mount()
    placeholders.update(
      {
        'layout.0.heading': { label: 'Say "hi" \\ } body { display:none' },
        'layout.0"] , body [x="': { label: 'Bad path' },
      },
      'Empty',
    )
    const text = css()!
    expect(text).toContain('content:"Say \\"hi\\" \\\\ } body { display:none"')
    expect(text).not.toContain('Bad path')
  })

  // A raw line break of any kind ends a CSS string, and what follows it parses as rules
  it('keeps every kind of line break out of a label', () => {
    placeholders.mount()
    placeholders.update(
      {
        'layout.0.heading': { label: 'One\rtwo\fthree\nfour\r\n} body { display:none }' },
      },
      'Empty\r\f',
    )
    const text = css()!
    expect(text).not.toMatch(/[\r\f]/)
    expect(text.split('\n')).toHaveLength(3)
    expect(text).toContain('content:"One two three four  } body { display:none }"')
    expect(text).toContain('content:"Empty  "')
  })

  it('does nothing until it is mounted', () => {
    placeholders.update({ a: { label: 'A' } }, 'Empty')
    expect(css()).toBeNull()
  })
})
