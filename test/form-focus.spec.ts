// @vitest-environment jsdom
import {
  collectRowExpansions,
  collectRowIsolation,
  fieldElementId,
  findFieldElement,
  focusFormField,
  isValidDataPath,
  pathFromFormElement,
} from '../src/plugin'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('fieldElementId / isValidDataPath', () => {
  it('mirrors the admin id convention (dots become __)', () => {
    expect(fieldElementId('layout.0.heading')).toBe('field-layout__0__heading')
    expect(fieldElementId('title')).toBe('field-title')
  })

  it('rejects paths that could break out of a selector', () => {
    expect(isValidDataPath('layout.0.heading')).toBe(true)
    expect(isValidDataPath('layout..heading')).toBe(false)
    expect(isValidDataPath('layout.0"]')).toBe(false)
    expect(isValidDataPath('')).toBe(false)
  })
})

describe('findFieldElement', () => {
  it('finds scalar inputs by id', () => {
    document.body.innerHTML = '<input id="field-layout__0__heading" />'
    expect(findFieldElement(document, 'layout.0.heading')?.id).toBe('field-layout__0__heading')
  })

  it('falls back to data-field-path (Lexical rich text)', () => {
    document.body.innerHTML = '<div data-field-path="layout.1.body"><div contenteditable="true"></div></div>'
    expect(findFieldElement(document, 'layout.1.body')?.getAttribute('data-field-path')).toBe('layout.1.body')
  })

  it('resolves row paths through the first subfield id', () => {
    document.body.innerHTML = '<input id="field-layout__0__heading" /><input id="field-layout__1__label" />'
    expect(findFieldElement(document, 'layout.1')?.id).toBe('field-layout__1__label')
  })

  it('returns null for unknown or invalid paths', () => {
    document.body.innerHTML = '<input id="field-title" />'
    expect(findFieldElement(document, 'missing')).toBeNull()
    expect(findFieldElement(document, 'bad"] path')).toBeNull()
  })
})

describe('pathFromFormElement', () => {
  it('derives the path from the nearest field id', () => {
    document.body.innerHTML = '<div id="field-layout__0__heading"><input /></div>'
    expect(pathFromFormElement(document.querySelector('input')!)).toBe('layout.0.heading')
  })

  it('prefers data-field-path when present', () => {
    document.body.innerHTML = '<div data-field-path="layout.1.body"><span id="not-a-field"><i></i></span></div>'
    expect(pathFromFormElement(document.querySelector('i')!)).toBe('layout.1.body')
  })

  it("isn't stopped by a form holding inputs named id", () => {
    document.body.innerHTML =
      '<div id="field-layout"><form><input name="id" /><input name="id" /><button></button></form></div>'
    // A browser answers `form.id` with those inputs; jsdom doesn't
    const form = document.querySelector('form')!
    Object.defineProperty(form, 'id', { value: form.querySelectorAll('input') })
    expect(pathFromFormElement(document.querySelector('button')!)).toBe('layout')
  })

  it('returns null outside any field wrapper', () => {
    document.body.innerHTML = '<div><button></button></div>'
    expect(pathFromFormElement(document.querySelector('button')!)).toBeNull()
  })
})

describe('collectRowExpansions', () => {
  const fields = {
    layout: {
      rows: [
        { collapsed: true, id: 'a' },
        { collapsed: false, id: 'b' },
      ],
    },
    'layout.0.columns': { rows: [{ id: 'c' }, { collapsed: true, id: 'd' }] },
  }

  it('expands every collapsed ancestor row of the path', () => {
    const expansions = collectRowExpansions(fields, 'layout.0.columns.1.heading')
    expect(expansions).toEqual([
      {
        path: 'layout',
        updatedRows: [
          { collapsed: false, id: 'a' },
          { collapsed: false, id: 'b' },
        ],
      },
      { path: 'layout.0.columns', updatedRows: [{ id: 'c' }, { collapsed: false, id: 'd' }] },
    ])
  })

  it('skips rows that are already expanded', () => {
    expect(collectRowExpansions(fields, 'layout.1.heading')).toEqual([])
  })

  it('ignores paths without row segments or unknown containers', () => {
    expect(collectRowExpansions(fields, 'title')).toEqual([])
    expect(collectRowExpansions(fields, 'other.0.x')).toEqual([])
  })
})

describe('collectRowIsolation', () => {
  const fields = {
    layout: { rows: [{ collapsed: true, id: 'a' }, { collapsed: false, id: 'b' }, { id: 'c' }] },
    'layout.0.columns': { rows: [{ id: 'd' }, { collapsed: true, id: 'e' }] },
  }

  it('expands the path row and collapses its siblings at every level', () => {
    expect(collectRowIsolation(fields, 'layout.0.columns.1.heading')).toEqual([
      {
        path: 'layout',
        updatedRows: [
          { collapsed: false, id: 'a' },
          { collapsed: true, id: 'b' },
          { collapsed: true, id: 'c' },
        ],
      },
      {
        path: 'layout.0.columns',
        updatedRows: [
          { collapsed: true, id: 'd' },
          { collapsed: false, id: 'e' },
        ],
      },
    ])
  })

  it('skips containers already in the isolated shape', () => {
    const isolated = {
      layout: {
        rows: [
          { collapsed: false, id: 'a' },
          { collapsed: true, id: 'b' },
        ],
      },
    }
    expect(collectRowIsolation(isolated, 'layout.0.heading')).toEqual([])
  })

  it('ignores paths without row segments or unknown containers', () => {
    expect(collectRowIsolation(fields, 'title')).toEqual([])
    expect(collectRowIsolation(fields, 'other.0.x')).toEqual([])
  })
})

describe('focusFormField', () => {
  it('focuses the input and resolves once the target is displayed', async () => {
    document.body.innerHTML = '<div class="field-type text"><input id="field-layout__0__heading" /></div>'
    const element = await focusFormField({ path: 'layout.0.heading', pollIntervalMs: 10, timeoutMs: 200 })
    expect(element?.id).toBe('field-layout__0__heading')
    expect(document.activeElement?.id).toBe('field-layout__0__heading')
  })

  it('waits for a hidden (collapsed) field to become displayed', async () => {
    document.body.innerHTML = '<div id="wrap" style="display:none"><input id="field-layout__0__heading" /></div>'
    const pending = focusFormField({ path: 'layout.0.heading', pollIntervalMs: 10, timeoutMs: 500 })
    setTimeout(() => {
      ;(document.getElementById('wrap') as HTMLElement).style.display = ''
    }, 30)
    const element = await pending
    expect(element?.id).toBe('field-layout__0__heading')
  })

  it('brings an off-screen row into view, so Payload renders its fields', async () => {
    // Payload renders a block row's fields once the row is in view; the row itself is
    // `layout-row-5`, with no field id of its own
    document.body.innerHTML =
      '<div id="field-layout"><div id="layout-row-0"></div><div id="layout-row-5"><div class="render-fields"></div></div></div>'
    const scrolled: string[] = []
    for (const element of document.querySelectorAll('[id]')) {
      ;(element as HTMLElement).scrollIntoView = () => scrolled.push(element.id)
    }
    const pending = focusFormField({ path: 'layout.5.image', pollIntervalMs: 10, timeoutMs: 500 })
    await new Promise((resolve) => setTimeout(resolve, 60))
    // Fields rendering above can push the row off the screen while it scrolls (jsdom lays nothing
    // out, so the row never reads as on screen), so it is aimed at again
    expect(scrolled.length).toBeGreaterThan(1)
    expect(new Set(scrolled)).toEqual(new Set(['layout-row-5']))
    const scrolls = scrolled.length
    document.querySelector('#layout-row-5 .render-fields')!.innerHTML =
      '<div class="field-type upload" id="field-layout__5__image"><button type="button">Choose</button></div>'
    expect((await pending)?.id).toBe('field-layout__5__image')
    // Once the field is there, the row is left alone
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(scrolled.filter((id) => id === 'layout-row-5').length).toBeLessThanOrEqual(scrolls + 1)
  })

  it('aims at an ancestor that is already on the screen once', async () => {
    document.body.innerHTML = '<div id="layout-row-0"><div class="render-fields"></div></div>'
    const row = document.getElementById('layout-row-0')!
    row.getBoundingClientRect = () => ({ bottom: 120, top: 80 }) as DOMRect
    let scrolls = 0
    row.scrollIntoView = () => {
      scrolls++
    }
    await focusFormField({ path: 'layout.0.heading', pollIntervalMs: 10, timeoutMs: 60 })
    expect(scrolls).toBe(1)
  })

  it('aims at a field ancestor once, as before, wherever it is', async () => {
    document.body.innerHTML = '<div id="field-layout__0__primary"></div>'
    const group = document.getElementById('field-layout__0__primary')!
    let scrolls = 0
    group.scrollIntoView = () => {
      scrolls++
    }
    await focusFormField({ path: 'layout.0.primary.link', pollIntervalMs: 10, timeoutMs: 60 })
    expect(scrolls).toBe(1)
  })

  it('resolves null on timeout and when superseded', async () => {
    expect(await focusFormField({ path: 'missing.0.field', pollIntervalMs: 10, timeoutMs: 50 })).toBeNull()
    expect(
      await focusFormField({ path: 'missing.0.field', pollIntervalMs: 10, shouldContinue: () => false }),
    ).toBeNull()
  })
})
