// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { focusFormField } from '../src/plugin'

/**
 * In WebKit, a field can render while the side form is still scrolling to its row. It was
 * scrolled into view once, then the rows above it rendered and pushed it out of the form's view,
 * and nothing aimed at it again. It is now kept in view for a moment, until the editor acts.
 */

afterEach(() => {
  document.body.innerHTML = ''
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A rendered field whose box the test moves, as rows rendering above it would. */
const field = () => {
  document.body.innerHTML =
    '<div class="field-type upload" id="wrapper"><div id="field-layout__5__image"><button type="button">Choose</button></div></div>'
  const wrapper = document.getElementById('wrapper')!
  let box = { bottom: 400, top: 200 }
  wrapper.getBoundingClientRect = () => ({ ...box, height: box.bottom - box.top }) as DOMRect
  let scrolls = 0
  wrapper.scrollIntoView = () => {
    scrolls++
  }
  return {
    pushedDown: () => {
      box = { bottom: 1700, top: 1500 }
    },
    scrolls: () => scrolls,
  }
}

describe('a field found while the form is still rendering', () => {
  it('is aimed at again when rows rendering above push it out of view', async () => {
    const target = field()
    await focusFormField({ path: 'layout.5.image', pollIntervalMs: 10, timeoutMs: 200 })
    expect(target.scrolls()).toBe(1)
    target.pushedDown()
    await wait(60)
    expect(target.scrolls(), 'the field is scrolled into view again').toBeGreaterThan(1)
  })

  it('is left where it is once the editor scrolls or types', async () => {
    const target = field()
    await focusFormField({ path: 'layout.5.image', pollIntervalMs: 10, timeoutMs: 200 })
    document.dispatchEvent(new WheelEvent('wheel'))
    target.pushedDown()
    await wait(60)
    expect(target.scrolls()).toBe(1)
  })

  it('stops when a newer jump supersedes it', async () => {
    const target = field()
    let current = true
    await focusFormField({
      path: 'layout.5.image',
      pollIntervalMs: 10,
      shouldContinue: () => current,
      timeoutMs: 200,
    })
    current = false
    target.pushedDown()
    await wait(60)
    expect(target.scrolls()).toBe(1)
  })
})

describe('a field found before its controls are drawn', () => {
  it('waits for a control to focus instead of leaving focus where it was', async () => {
    // Payload draws a link group's frame first and its radios and inputs a moment later
    document.body.innerHTML =
      '<button id="elsewhere">Preview</button><div class="field-type group-field" id="field-layout__0__primary__link"><h3>Link</h3></div>'
    document.getElementById('elsewhere')!.focus()
    const pending = focusFormField({ path: 'layout.0.primary.link', pollIntervalMs: 10, timeoutMs: 500 })
    setTimeout(() => {
      document.getElementById('field-layout__0__primary__link')!.insertAdjacentHTML(
        'beforeend',
        '<input type="radio" id="field-layout.0.primary.link.type-reference" /><input id="field-layout__0__primary__link__url" />',
      )
    }, 30)
    expect((await pending)?.id).toBe('field-layout__0__primary__link')
    expect(document.activeElement?.id).toBe('field-layout.0.primary.link.type-reference')
  })

  it('settles for a field with nothing to type in once it stops changing (an empty upload)', async () => {
    document.body.innerHTML =
      '<div class="field-type upload" id="field-layout__5__image"><button type="button">Choose</button></div>'
    const started = Date.now()
    expect((await focusFormField({ path: 'layout.5.image', pollIntervalMs: 10, timeoutMs: 2_000 }))?.id).toBe(
      'field-layout__5__image',
    )
    expect(Date.now() - started, 'well before the timeout').toBeLessThan(500)
  })
})
