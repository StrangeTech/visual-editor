// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PVE_RENDERED_EVENT, scanRegions } from '../src/core'
import { createPendingFields, SHOW_DELAY_MS } from '../src/core/editor/pendingFields'
import { notifyRendered } from '../src/react'

// The Updating cue shows only while a change is still on its way, after a short delay, and
// never flickers. Each test drives the cue by hand: `mark` as the admin's reports arrive, the page
// changed by hand, then `check` as the SDK's observer would.

const HEADING = 'layout.0.heading'

let active: ReturnType<typeof createPendingFields> | undefined

const setup = () => {
  const shown: string[][] = []
  const fields = createPendingFields({
    access: { matchesDoc: () => true },
    getRegions: () => scanRegions(document),
    pending: { setFields: (marked) => shown.push([...marked.values()]) },
    refresh: () => {},
  })
  active = fields
  /** The paths drawn as updating right now. */
  const cue = (): string[] => shown.at(-1) ?? []
  return { cue, fields }
}

const heading = (): Element => document.querySelector(`[data-pve-field="${HEADING}"]`)!

describe('the Updating cue', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    document.body.innerHTML = `
      <main data-pve-scope="collection:pages;id:abc">
        <section data-pve-field="layout.0" data-pve-row="row1" data-pve-block-type="hero">
          <h1 data-pve-field="${HEADING}">Hello</h1>
        </section>
      </main>
    `
  })

  afterEach(() => {
    // Stops the cue's page observer before the DOM goes away
    active?.clear()
    vi.useRealTimers()
  })

  it('never shows for a change the page shows within the show delay', () => {
    const { cue, fields } = setup()
    fields.mark([{ path: HEADING, text: 'Hello!' }])
    vi.advanceTimersByTime(SHOW_DELAY_MS - 100)
    heading().textContent = 'Hello!'
    fields.check()
    vi.advanceTimersByTime(1_000)
    expect(cue()).toEqual([])
  })

  it('shows a change still on its way after the delay, and clears the moment it lands', () => {
    const { cue, fields } = setup()
    fields.mark([{ path: HEADING, text: 'Hello!' }])
    vi.advanceTimersByTime(SHOW_DELAY_MS - 1)
    expect(cue()).toEqual([])
    vi.advanceTimersByTime(1)
    expect(cue()).toEqual([HEADING])
    heading().textContent = 'Hello!'
    fields.check()
    expect(cue()).toEqual([])
  })

  it('keeps fast typing that lands keystroke by keystroke off the page', () => {
    const { cue, fields } = setup()
    let text = 'Hello'
    for (const char of 'there') {
      text += char
      fields.mark([{ path: HEADING, text }])
      vi.advanceTimersByTime(40)
      // Each keystroke lands 60 ms after it was typed: after the next one was already sent
      const landedText = text
      setTimeout(() => {
        heading().textContent = landedText
        fields.check()
      }, 20)
    }
    vi.advanceTimersByTime(1_000)
    expect(heading().textContent).toBe('Hellothere')
    expect(cue()).toEqual([])
  })

  it('stays on in one piece while a slow update catches up, then clears once', () => {
    const { cue, fields } = setup()
    const states: boolean[] = []
    const record = () => states.at(-1) !== cue().length > 0 && states.push(cue().length > 0)
    let text = 'Hello'
    for (const char of 'there') {
      text += char
      fields.mark([{ path: HEADING, text }])
      vi.advanceTimersByTime(40)
      record()
    }
    // The first keystrokes land 800 ms on, one at a time, then the last
    for (const landed of ['Hellot', 'Hellothe', 'Hellothere']) {
      vi.advanceTimersByTime(200)
      record()
      heading().textContent = landed
      fields.check()
      record()
    }
    expect(states).toEqual([false, true, false])
  })

  it('shows nothing for a change undone before it lands', () => {
    const { cue, fields } = setup()
    fields.mark([{ path: HEADING, text: 'Hellox' }])
    vi.advanceTimersByTime(100)
    fields.mark([{ path: HEADING, text: 'Hello' }])
    vi.advanceTimersByTime(1_000)
    expect(cue()).toEqual([])
  })

  it('takes the page rendering the section as landed, for a change that shows nothing', () => {
    const { cue, fields } = setup()
    // Ticking "Add a jump link" with no name: the section renders the same as before
    fields.mark([{ path: 'layout.0.jumpLink' }])
    vi.advanceTimersByTime(60)
    notifyRendered('layout.0')
    vi.advanceTimersByTime(1_000)
    expect(cue()).toEqual([])
  })

  it('ignores a render of another section, and leaves plain text to the page text', () => {
    const { cue, fields } = setup()
    fields.mark([{ path: 'layout.0.jumpLink' }, { path: HEADING, text: 'Hello!' }])
    window.dispatchEvent(new CustomEvent(PVE_RENDERED_EVENT, { detail: { path: 'layout.1' } }))
    notifyRendered('layout.0')
    vi.advanceTimersByTime(SHOW_DELAY_MS)
    expect(cue(), 'the heading still waits for its text').toEqual([HEADING])
  })
})
