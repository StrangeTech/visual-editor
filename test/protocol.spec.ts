import {
  createPveMessage,
  DEFAULT_OVERLAY_STRINGS,
  hasCompatibleVersion,
  isPveMessage,
  isValidAutoValues,
  PROTOCOL_VERSION,
} from '../src/core'
import { describe, expect, it } from 'vitest'

describe('protocol', () => {
  it('creates namespaced messages', () => {
    const message = createPveMessage('edit-mode', 'session-1', { enabled: true })
    expect(message).toEqual({
      payload: { enabled: true },
      sessionId: 'session-1',
      type: 'payload-visual-editor:edit-mode',
      version: PROTOCOL_VERSION,
    })
  })

  it('accepts its own messages', () => {
    expect(isPveMessage(createPveMessage('focus', 's', { path: 'layout.0.heading' }))).toBe(true)
  })

  it('rejects stock Live Preview messages (coexisting protocol)', () => {
    expect(isPveMessage({ data: {}, type: 'payload-live-preview' })).toBe(false)
    expect(isPveMessage({ type: 'payload-document-event' })).toBe(false)
  })

  it('rejects malformed messages', () => {
    expect(isPveMessage(null)).toBe(false)
    expect(isPveMessage('payload-visual-editor:hello')).toBe(false)
    expect(isPveMessage({ type: 'payload-visual-editor:hover' })).toBe(false)
    expect(isPveMessage({ payload: {}, sessionId: 's', type: 'payload-visual-editor:hover' })).toBe(false)
  })

  it('flags incompatible protocol versions', () => {
    const message = createPveMessage('edit-mode', 's', { enabled: true })
    expect(hasCompatibleVersion(message)).toBe(true)
    expect(hasCompatibleVersion({ ...message, version: 99 })).toBe(false)
  })
})

describe('protocol: auto-values, admin to page', () => {
  const values = {
    images: [{ path: 'hero.media', urls: ['/api/media/file/a.webp'] }],
    rows: [{ blockType: 'cta', id: 'row-a', path: 'layout.0' }],
    scope: 'collection:pages;id:1',
    texts: [{ kind: 'rich' as const, path: 'hero.richText', text: 'Hello' }],
  }

  it('is a message of its own, at protocol version 1', () => {
    const message = createPveMessage('auto-values', 's', values)
    expect(isPveMessage(message)).toBe(true)
    expect(message.type).toBe('payload-visual-editor:auto-values')
    expect(message.version).toBe(1)
    expect(isValidAutoValues(message.payload)).toBe(true)
  })

  it('takes empty lists', () => {
    expect(isValidAutoValues({ images: [], rows: [], scope: 'collection:pages;id:1', texts: [] })).toBe(true)
  })
})

describe('protocol: typing on the page', () => {
  it('has its messages at protocol version 1', () => {
    const start = createPveMessage('inline-start', 's', { path: 'layout.0.heading' })
    const input = createPveMessage('inline-input', 's', { path: 'layout.0.heading', value: 'a' })
    const end = createPveMessage('inline-end', 's', {
      after: 'b',
      before: 'a',
      path: 'layout.0.heading',
    })
    const field = createPveMessage('inline-field', 's', {
      label: 'Headline, Hero',
      max: 60,
      multiline: true,
      path: 'layout.0.heading',
      required: true,
      value: 'a',
    })
    const refused = createPveMessage('inline-field', 's', { path: 'layout.0.heading', refused: true })
    const error = createPveMessage('inline-error', 's', { message: null, path: 'layout.0.heading' })
    for (const message of [start, input, end, field, refused, error]) {
      expect(isPveMessage(message)).toBe(true)
      expect(message.version).toBe(1)
    }
    expect(start.type).toBe('payload-visual-editor:inline-start')
    expect(field.type).toBe('payload-visual-editor:inline-field')
  })

  it("names a field's limit and whether it is required", () => {
    const names = createPveMessage('names', 's', {
      fields: { 'layout.0.heading': { label: 'Headline', max: 60, required: true, type: 'textarea' } },
      sections: {},
    })
    expect(names.payload.fields['layout.0.heading']).toEqual({
      label: 'Headline',
      max: 60,
      required: true,
      type: 'textarea',
    })
  })

  it('has overlay words for typing on the page, the counter in the kit counter format', () => {
    expect(DEFAULT_OVERLAY_STRINGS.inlineCounter).toBe('{{length}} / {{max}}')
    expect(DEFAULT_OVERLAY_STRINGS.inlineCounterOver).toBe('{{length}} / {{max}}, {{over}} too many')
  })
})

describe('protocol: copy and paste a section', () => {
  it('has its messages at protocol version 1, a section named by its row id', () => {
    const copy = createPveMessage('clipboard', 's', { action: 'copy', path: 'layout.2', rowId: 'r2' })
    const below = createPveMessage('clipboard', 's', { action: 'paste', path: 'layout.2', rowId: 'r2' })
    const atEnd = createPveMessage('clipboard', 's', { action: 'paste' })
    const held = createPveMessage('clipboard-state', 's', {
      blockType: 'testimonials',
      label: 'Testimonials',
    })
    const none = createPveMessage('clipboard-state', 's', null)
    for (const message of [copy, below, atEnd, held, none]) {
      expect(isPveMessage(message)).toBe(true)
      expect(message.version).toBe(1)
    }
    expect(copy.type).toBe('payload-visual-editor:clipboard')
    expect(held.type).toBe('payload-visual-editor:clipboard-state')
  })

  it('has overlay words for the tag and the gaps, with the names put in by the page', () => {
    expect(DEFAULT_OVERLAY_STRINGS.copySection).toBe('Copy')
    expect(DEFAULT_OVERLAY_STRINGS.pasteBelow).toBe('Paste below')
    expect(DEFAULT_OVERLAY_STRINGS.pasteNamed).toBe('Paste {{block}}')
    expect(DEFAULT_OVERLAY_STRINGS.pasteNamedAfter).toBe('Paste {{block}} after {{name}}')
  })
})
