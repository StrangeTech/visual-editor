import type { PveMessage } from '../src/core'

import {
  isValidAutoValues,
  isValidClipboardState,
  isValidInboundPayload,
  isValidInlineError,
  isValidInlineField,
  PROTOCOL_VERSION,
} from '../src/core'
import { AdminBridge, isValidDataPath } from '../src/plugin'
import { formHasPath } from '../src/plugin/utils/formFocus'
import { afterEach, describe, expect, it } from 'vitest'

/**
 * Whatever the preview frame sends, the admin acts only on
 * messages whose payload has the shape it reads. A message with the right origin, source and
 * session but a broken payload is dropped before any handler sees it, so it can't throw in the
 * admin's message listener or reach the form.
 */

const SITE_ORIGIN = 'http://site.example.com'

type Listener = (event: MessageEvent) => void

const setup = () => {
  const listeners = new Set<Listener>()
  let sessionId = ''
  const frame = {
    postMessage: (data: { sessionId: string }) => {
      sessionId = data.sessionId
    },
  } as unknown as Window
  const adminWindow = {
    addEventListener: (type: string, listener: Listener) => {
      if (type === 'message') listeners.add(listener)
    },
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  } as unknown as Window
  const admin = new AdminBridge({
    getTargetWindow: () => frame,
    retryIntervalMs: 10_000,
    targetOrigin: SITE_ORIGIN,
    window: adminWindow,
  })
  const received: PveMessage[] = []
  admin.onMessage((message) => received.push(message))
  admin.startSession({
    docs: [{ collection: 'pages', id: '1' }],
    editMode: true,
    labels: {},
    permissions: { canPublish: true, canSave: true, fields: {} },
  })
  const fromFrame = (type: string, payload: unknown) => {
    for (const listener of [...listeners]) {
      listener({
        data: {
          payload,
          sessionId,
          type: `payload-visual-editor:${type}`,
          version: PROTOCOL_VERSION,
        },
        origin: SITE_ORIGIN,
        source: frame,
      } as MessageEvent)
    }
  }
  fromFrame('hello-ack', { sdkVersion: '1.1.0' })
  received.length = 0
  return { admin, fromFrame, received }
}

const region = {
  kind: 'field',
  path: 'layout.0.heading',
  regionId: 'r1',
  scope: 'collection:pages;id:1',
}
const rect = { height: 10, left: 0, top: 0, width: 10 }
const ops = { add: true, duplicate: true, edit: true, move: true, remove: true, reveal: true }

/** Payloads the admin reads, each well formed. */
const VALID: [string, unknown][] = [
  ['select', { path: 'layout.0.heading', regionId: 'r1', scope: 'collection:pages;id:1' }],
  [
    'select',
    {
      path: 'layout.0.heading',
      point: { x: 3, y: 4 },
      rect: { height: 1, width: 2, x: 3, y: 4 },
      regionId: 'r1',
      scope: 'global:header',
    },
  ],
  ['select', { keyboard: true, path: 'layout.0', regionId: 'r1', scope: 'collection:pages;id:1' }],
  ['reveal', { path: 'layout.0', regionId: 'r1', scope: 'collection:pages;id:1' }],
  ['regions', { regions: [region, { ...region, kind: 'row', rowId: 'abc', blockType: 'hero' }] }],
  ['regions', { regions: [] }],
  // Automatic marks say so
  ['regions', { regions: [{ ...region, auto: true }, { ...region, auto: false }] }],
  [
    'op',
    { containerPath: 'layout', op: 'remove', opId: 'o1', rowId: 'abc', rowIndex: 0, scope: 's' },
  ],
  [
    'op',
    {
      anchor: { rowId: 'abc', side: 'after' },
      blockType: 'hero',
      containerPath: 'layout',
      op: 'add',
      opId: 'o2',
      scope: 's',
    },
  ],
  [
    'op',
    {
      containerPath: 'layout',
      op: 'move',
      opId: 'o3',
      rowId: 'a',
      scope: 's',
      step: -1,
      visibleRowIds: ['a'],
    },
  ],
  [
    'outline',
    {
      field: null,
      sections: [{ blockType: 'hero', ops, path: 'layout.0', rect, regionId: 'r1', rowId: 'a' }],
      selected: null,
      viewport: { height: 800, width: 1200 },
    },
  ],
  [
    'outline',
    {
      field: { path: 'layout.0.heading', rect, regionId: 'r2', state: 'editing' },
      sections: [],
      selected: 'layout.0',
      viewport: { height: 800, width: 1200 },
    },
  ],
  ['hover', null],
  ['hover', { path: 'layout.0', regionId: 'r1', scope: 's' }],
  ['deselect', null],
  ['doc-switch-request', { scope: 'global:header' }],
  ['doc-switch-request', { path: 'navItems.0.link', scope: 'global:header' }],
  ['history', { action: 'undo' }],
  // Typing on the page
  ['inline-start', { path: 'layout.0.heading' }],
  ['inline-input', { path: 'layout.0.heading', value: 'Buildings that\nhold the *light*' }],
  ['inline-input', { path: 'layout.0.primary.link.label', value: '' }],
  ['inline-end', { after: 'New', before: 'Old', path: 'layout.0.heading' }],
  // Copy and paste a section from the page
  ['clipboard', { action: 'copy', path: 'layout.1', rowId: 'r1' }],
  ['clipboard', { action: 'paste', path: 'layout.1', rowId: 'r1' }],
  ['clipboard', { action: 'paste' }],
]

/** Right origin, right frame, right session: broken payloads the admin must drop. */
const BROKEN: [string, unknown][] = [
  ['select', undefined],
  ['select', null],
  ['select', {}],
  ['select', { path: 42, regionId: 'r1', scope: 's' }],
  ['select', { path: 'layout.0', regionId: 'r1' }],
  ['select', { path: 'layout.0', point: { x: 'a', y: 1 }, regionId: 'r1', scope: 's' }],
  ['select', { path: 'layout.0', rect: { x: 1 }, regionId: 'r1', scope: 's' }],
  ['select', { keyboard: 'yes', path: 'layout.0', regionId: 'r1', scope: 's' }],
  ['select', { keyboard: false, path: 'layout.0', regionId: 'r1', scope: 's' }],
  ['reveal', { path: ['layout'], regionId: 'r1', scope: 's' }],
  ['regions', undefined],
  ['regions', {}],
  ['regions', { regions: 'all of them' }],
  ['regions', { regions: [null] }],
  ['regions', { regions: [{ ...region, kind: 'section' }] }],
  ['regions', { regions: [{ ...region, path: undefined }] }],
  ['regions', { regions: [{ ...region, rowId: 7 }] }],
  ['regions', { regions: [{ ...region, auto: 'yes' }] }],
  ['op', null],
  ['op', { containerPath: 'layout', op: 'explode', opId: 'o1', scope: 's' }],
  ['op', { containerPath: 'layout', op: 'remove', scope: 's' }],
  ['op', { containerPath: 7, op: 'remove', opId: 'o1', scope: 's' }],
  ['op', { containerPath: 'layout', op: 'move', opId: 'o1', scope: 's', moveToIndex: 'last' }],
  ['op', { containerPath: 'layout', op: 'move', opId: 'o1', scope: 's', moveToIndex: Number.NaN }],
  ['op', { containerPath: 'layout', op: 'move', opId: 'o1', scope: 's', step: 2 }],
  [
    'op',
    {
      containerPath: 'layout',
      op: 'add',
      opId: 'o1',
      scope: 's',
      anchor: { rowId: 'a', side: 'up' },
    },
  ],
  ['op', { containerPath: 'layout', op: 'move', opId: 'o1', scope: 's', visibleRowIds: [1] }],
  ['outline', { sections: 'none', viewport: { height: 1, width: 1 } }],
  [
    'outline',
    {
      field: null,
      sections: [{ path: 'layout.0' }],
      selected: null,
      viewport: { height: 1, width: 1 },
    },
  ],
  [
    'outline',
    { field: { path: 'a' }, sections: [], selected: null, viewport: { height: 1, width: 1 } },
  ],
  ['outline', { field: null, sections: [], selected: 3, viewport: { height: 1, width: 1 } }],
  ['outline', { field: null, sections: [], selected: null, viewport: null }],
  ['hover', { path: 1 }],
  ['doc-switch-request', {}],
  ['doc-switch-request', { scope: 'global:header', path: {} }],
  ['history', { action: 'delete everything' }],
  ['hello-ack', null],
  ['hello-ack', { sdkVersion: 1 }],
  // Typing on the page
  ['inline-start', null],
  ['inline-start', {}],
  ['inline-start', { path: 7 }],
  ['inline-start', { path: 'layout.0.heading"]' }],
  ['inline-start', { path: 'layout..0' }],
  ['inline-input', { path: 'layout.0.heading' }],
  ['inline-input', { path: 'layout.0.heading', value: 42 }],
  ['inline-input', { path: 'layout.0.heading', value: ['a'] }],
  ['inline-input', { path: 'layout.0.heading', value: 'x'.repeat(100_001) }],
  ['inline-input', { path: 'a b', value: 'x' }],
  ['inline-end', { path: 'layout.0.heading', before: 'a' }],
  ['inline-end', { after: null, before: 'a', path: 'layout.0.heading' }],
  ['inline-end', { after: 'a', before: 'x'.repeat(100_001), path: 'layout.0.heading' }],
  // Copy and paste a section from the page
  ['clipboard', null],
  ['clipboard', { action: 'cut', path: 'layout.1' }],
  ['clipboard', { action: 'copy' }],
  ['clipboard', { action: 'copy', path: 'layout.1"]', rowId: 'r1' }],
  ['clipboard', { action: 'paste', path: 3, rowId: 'r1' }],
  // The section is named by its row id too: the page's indexes can trail the form
  ['clipboard', { action: 'copy', path: 'layout.1' }],
  ['clipboard', { action: 'paste', path: 'layout.1' }],
  ['clipboard', { action: 'copy', path: 'layout.1', rowId: '' }],
  ['clipboard', { action: 'paste', path: 'layout.1', rowId: 7 }],
]

describe('the admin drops broken payloads from the preview frame', () => {
  let bridge: AdminBridge | null = null
  afterEach(() => bridge?.destroy())

  it.each(VALID)('6: a well-formed %s still reaches the admin', (type, payload) => {
    const { admin, fromFrame, received } = setup()
    bridge = admin
    fromFrame(type, payload)
    expect(received.map((message) => message.type)).toEqual([`payload-visual-editor:${type}`])
  })

  it.each(BROKEN)('6: a broken %s payload never reaches a handler: %j', (type, payload) => {
    const { admin, fromFrame, received } = setup()
    bridge = admin
    expect(() => fromFrame(type, payload)).not.toThrow()
    expect(received).toEqual([])
  })

  it('6: the validator knows every type the frame may send, and drops types it does not', () => {
    expect(isValidInboundPayload('select', VALID[0]![1])).toBe(true)
    expect(isValidInboundPayload('edit-mode', { enabled: true }), 'admin-to-page only').toBe(false)
    expect(isValidInboundPayload('no-such-type', {})).toBe(false)
  })

  it('6: a path that is not a string is not a data path', () => {
    for (const path of [undefined, null, 0, {}, [], ['layout']]) {
      expect(isValidDataPath(path as unknown as string), String(path)).toBe(false)
    }
  })
})

describe('paths the form does not have are never opened', () => {
  const fields = {
    title: {},
    'layout.0.id': {},
    'layout.0.blockType': {},
    'layout.0.heading': {},
    'layout.0.head.label': {},
  }

  it('6: fields, groups and rows that exist', () => {
    for (const path of ['title', 'layout.0', 'layout.0.heading', 'layout.0.head']) {
      expect(formHasPath(fields, path), path).toBe(true)
    }
  })

  it('6: rows past the end, fields that do not exist, prefixes and broken paths', () => {
    for (const path of ['layout.9', 'layout.9.heading', 'layout.0.nope', 'layout.0.hea', 'lay', 'layout..0', '']) {
      expect(formHasPath(fields, path), path).toBe(false)
    }
  })
})

describe('the page drops broken auto-values from the admin', () => {
  const ok = {
    images: [{ path: 'hero.media', urls: ['/api/media/file/a.webp'] }],
    rows: [{ blockType: 'cta', id: 'row-a', path: 'layout.0' }],
    scope: 'collection:pages;id:1',
    texts: [{ kind: 'line', path: 'title', text: 'Home' }],
  }
  const BROKEN_VALUES: [string, unknown][] = [
    ['nothing', undefined],
    ['null', null],
    ['a list', [ok]],
    ['no scope', { ...ok, scope: undefined }],
    ['a scope that names no document', { ...ok, scope: 'pages' }],
    ['texts not a list', { ...ok, texts: 'Home' }],
    ['a text with a number for words', { ...ok, texts: [{ kind: 'line', path: 'title', text: 1 }] }],
    ['a text of an unknown kind', { ...ok, texts: [{ kind: 'html', path: 'title', text: 'x' }] }],
    ['a path that is not a data path', { ...ok, texts: [{ kind: 'line', path: 'a b', text: 'x' }] }],
    ['a path with a selector in it', { ...ok, texts: [{ kind: 'line', path: 'a"]', text: 'x' }] }],
    ['an image with a URL that is not a string', { ...ok, images: [{ path: 'm', urls: [1] }] }],
    ['an image with no URLs list', { ...ok, images: [{ path: 'm' }] }],
    ['a row with no id', { ...ok, rows: [{ path: 'layout.0' }] }],
    ['a row with a block type that is not a string', { ...ok, rows: [{ id: 'a', path: 'layout.0', blockType: 3 }] }],
    ['texts past the limit', { ...ok, texts: Array.from({ length: 5001 }, () => ok.texts[0]) }],
    ['a text past the length limit', { ...ok, texts: [{ kind: 'line', path: 'title', text: 'x'.repeat(100_001) }] }],
  ]

  it('takes a well-formed payload', () => {
    expect(isValidAutoValues(ok)).toBe(true)
  })

  it.each(BROKEN_VALUES)('drops %s', (_name, payload) => {
    expect(() => isValidAutoValues(payload)).not.toThrow()
    expect(isValidAutoValues(payload)).toBe(false)
  })

  it('never reads auto-values sent by the frame to the admin', () => {
    expect(isValidInboundPayload('auto-values', ok)).toBe(false)
  })
})

describe('the page drops broken inline answers from the admin', () => {
  const field = {
    label: 'Headline, Hero',
    max: 60,
    multiline: true,
    path: 'layout.0.heading',
    required: true,
    value: 'Buildings that\nhold the *light*',
  }

  it('takes a well-formed field, one with no limit, and a refusal', () => {
    expect(isValidInlineField(field)).toBe(true)
    expect(isValidInlineField({ ...field, max: undefined })).toBe(true)
    expect(isValidInlineField({ path: 'layout.0.heading', refused: true })).toBe(true)
  })

  const BROKEN_FIELDS: [string, unknown][] = [
    ['nothing', undefined],
    ['null', null],
    ['no path', { ...field, path: undefined }],
    ['a path that is not a data path', { ...field, path: 'a"]' }],
    ['a value that is not text', { ...field, value: 3 }],
    ['a value past the limit', { ...field, value: 'x'.repeat(100_001) }],
    ['a limit that is not a whole number above 0', { ...field, max: 0 }],
    ['a limit that is text', { ...field, max: '60' }],
    ['required that is not true or false', { ...field, required: 'yes' }],
    ['multiline that is not true or false', { ...field, multiline: 1 }],
    ['a label that is not text', { ...field, label: {} }],
    ['a refusal that is not true', { path: 'layout.0.heading', refused: 'no' }],
  ]

  it.each(BROKEN_FIELDS)('drops a field with %s', (_name, payload) => {
    expect(() => isValidInlineField(payload)).not.toThrow()
    expect(isValidInlineField(payload)).toBe(false)
  })

  it('takes an error and a cleared error, and drops broken ones', () => {
    expect(isValidInlineError({ message: 'This field is required.', path: 'layout.0.heading' })).toBe(
      true,
    )
    expect(isValidInlineError({ message: null, path: 'layout.0.heading' })).toBe(true)
    for (const broken of [
      undefined,
      null,
      { message: 'x' },
      { message: 4, path: 'layout.0.heading' },
      { message: 'x'.repeat(10_001), path: 'layout.0.heading' },
      { message: 'x', path: '' },
    ]) {
      expect(isValidInlineError(broken), JSON.stringify(broken)?.slice(0, 60)).toBe(false)
    }
  })

  it('never reads inline answers sent by the frame to the admin', () => {
    expect(isValidInboundPayload('inline-field', field)).toBe(false)
    expect(isValidInboundPayload('inline-error', { message: null, path: 'a' })).toBe(false)
  })
})

describe('the page drops a broken clipboard state from the admin', () => {
  it('takes a held copy and none', () => {
    expect(isValidClipboardState({ blockType: 'testimonials', label: 'Testimonials' })).toBe(true)
    expect(isValidClipboardState(null)).toBe(true)
  })

  it.each([
    ['nothing', undefined],
    ['no block type', { label: 'Testimonials' }],
    ['an empty block type', { blockType: '', label: 'Testimonials' }],
    ['a label that is not text', { blockType: 'testimonials', label: 7 }],
    ['a label past the limit', { blockType: 'testimonials', label: 'x'.repeat(1001) }],
  ])('drops one with %s', (_name, payload) => {
    expect(isValidClipboardState(payload)).toBe(false)
  })
})
