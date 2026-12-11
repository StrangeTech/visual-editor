// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createDetailsOpener } from '../src/core/editor/details'

/**
 * In edit mode every <details> on the page is open, so an answer in a closed FAQ
 * item can be seen, clicked and typed. A click on its summary opens the question's field instead of
 * toggling it. Leaving edit mode puts each one back as it was, `name` included: an exclusive
 * accordion keeps one item open per name, so the name is lifted while editing. A name the page
 * gives while editing is the page's own, so it stays.
 */

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('every <details> is open while editing', () => {
  let opener: ReturnType<typeof createDetailsOpener>

  beforeEach(() => {
    document.body.innerHTML = `
      <details id="a" name="faq-0"><summary>A</summary><p>Answer A</p></details>
      <details id="b" name="faq-0" open><summary>B</summary><p>Answer B</p></details>
      <details id="c"><summary>C</summary><p>Answer C</p></details>`
    opener = createDetailsOpener(document)
  })

  afterEach(() => {
    opener.restore()
    document.body.innerHTML = ''
  })

  const el = (id: string) => document.getElementById(id) as HTMLDetailsElement

  it('opens every closed one and lifts the accordion names', () => {
    opener.open()
    expect([el('a').open, el('b').open, el('c').open]).toEqual([true, true, true])
    expect([el('a').getAttribute('name'), el('b').getAttribute('name')]).toEqual([null, null])
  })

  it('puts each back as it was, closed or open, with its name', () => {
    opener.open()
    opener.restore()
    expect([el('a').open, el('b').open, el('c').open]).toEqual([false, true, false])
    expect([el('a').getAttribute('name'), el('b').getAttribute('name')]).toEqual(['faq-0', 'faq-0'])
    expect(el('c').hasAttribute('name')).toBe(false)
  })

  it('opens one the page draws while editing, and puts it back after', async () => {
    opener.open()
    document.body.insertAdjacentHTML(
      'beforeend',
      '<details id="d" name="faq-1"><summary>D</summary><p>Answer D</p></details>',
    )
    await flush()
    expect(el('d').open).toBe(true)
    expect(el('d').getAttribute('name')).toBeNull()
    opener.restore()
    expect(el('d').open).toBe(false)
    expect(el('d').getAttribute('name')).toBe('faq-1')
  })

  it('stops watching once restored, and restoring twice changes nothing', async () => {
    opener.open()
    opener.restore()
    opener.restore()
    document.body.insertAdjacentHTML('beforeend', '<details id="e"><summary>E</summary></details>')
    await flush()
    expect(el('e').open).toBe(false)
    expect(el('b').open).toBe(true)
  })

  it('keeps a name the page gave one while editing, whether it was closed, open or had another', () => {
    document.body.insertAdjacentHTML('beforeend', '<details id="f" open><summary>F</summary></details>')
    opener.open()
    for (const id of ['a', 'c', 'f']) {
      el(id).setAttribute('name', `new-${id}`)
    }
    opener.restore()
    expect(['a', 'c', 'f'].map((id) => el(id).getAttribute('name'))).toEqual(['new-a', 'new-c', 'new-f'])
    expect(['a', 'c', 'f'].map((id) => el(id).open)).toEqual([false, false, true])
  })

  it('copes with one the page removed while editing', () => {
    opener.open()
    el('a').remove()
    expect(() => opener.restore()).not.toThrow()
  })
})
