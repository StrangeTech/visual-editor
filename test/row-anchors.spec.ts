// @vitest-environment jsdom
import type { createPveMessage, PveOp } from '../src/core'
import type { ScannedRegion } from '../src/core'
import type { FormRowsLike } from '../src/plugin'

import { ALL_BLOCK_OPS, initVisualEditing, PROTOCOL_VERSION } from '../src/core'
import { createRowDrag } from '../src/core/editor/rowDrag'
import { planBlockOp } from '../src/plugin'
import type { MockInstance } from 'vitest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Section ops name where a section goes by its neighbour's row id, never by a page index.
 * The page can trail the form by seconds in SSR mode, and a block that draws nothing
 * (an Image block whose image was deleted) has a stored index but no element on the page.
 */

const op = (partial: Partial<PveOp> & Pick<PveOp, 'op'>): PveOp => ({
  containerPath: 'layout',
  opId: 'op-1',
  scope: 'collection:pages;id:abc',
  ...partial,
})

const rows = (...ids: string[]): FormRowsLike => ({
  layout: { rows: ids.map((id) => ({ blockType: 'text', id })) },
})

describe('the admin resolves destinations against the form', () => {
  it('adds next to the anchor row, wherever the form now holds it', () => {
    // The page still shows [A, B, C]; A was removed from the form a moment ago
    const fields = rows('B', 'C')
    expect(
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({ anchor: { rowId: 'C', side: 'before' }, op: 'add', rowIndex: 2 }),
      }),
    ).toEqual({ rowIndex: 1, type: 'add' })
    expect(
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({ anchor: { rowId: 'B', side: 'after' }, op: 'add', rowIndex: 2 }),
      }),
    ).toEqual({ rowIndex: 1, type: 'add' })
    expect(
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({ anchor: { rowId: 'C', side: 'after' }, op: 'add' }),
      }),
    ).toEqual({ rowIndex: 2, type: 'add' })
  })

  it('refuses an add next to a row the form no longer has', () => {
    expect(
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields: rows('B', 'C'),
        op: op({ anchor: { rowId: 'A', side: 'after' }, op: 'add' }),
      }),
    ).toEqual({ error: 'unknown-row', type: 'error' })
  })

  it('steps a section past rows that draw nothing', () => {
    const fields = rows('A', 'X', 'B', 'C')
    const visibleRowIds = ['A', 'B', 'C']
    const step = (rowId: string, delta: -1 | 1) =>
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({ op: 'move', rowId, step: delta, visibleRowIds }),
      })

    expect(step('B', -1), 'Move up on B goes above A, not just above X').toEqual({
      moveFromIndex: 2,
      moveToIndex: 0,
      type: 'move',
    })
    expect(step('B', 1), 'Move down on B goes below C').toEqual({
      moveFromIndex: 2,
      moveToIndex: 3,
      type: 'move',
    })
    expect(step('A', 1), 'Move down on A goes below B').toEqual({
      moveFromIndex: 0,
      moveToIndex: 2,
      type: 'move',
    })
    expect(step('A', -1)).toEqual({ type: 'noop' })
    expect(step('C', 1)).toEqual({ type: 'noop' })
  })

  it('applies a second step to where the first one put the row', () => {
    // Move down on A moved it in the form; the page hasn't re-rendered, so it sends the same step
    const fields = rows('B', 'A', 'C')
    expect(
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({
          moveFromIndex: 0,
          moveToIndex: 1,
          op: 'move',
          rowId: 'A',
          step: 1,
          visibleRowIds: ['A', 'B', 'C'],
        }),
      }),
    ).toEqual({ moveFromIndex: 1, moveToIndex: 2, type: 'move' })
  })

  it('moves a section to the far side of its anchor', () => {
    const fields = rows('A', 'X', 'B', 'C')
    const to = (rowId: string, anchor: string, side: 'after' | 'before') =>
      planBlockOp({
        enabledOps: ALL_BLOCK_OPS,
        fields,
        op: op({ anchor: { rowId: anchor, side }, op: 'move', rowId }),
      })

    expect(to('A', 'C', 'after'), 'A dragged to the bottom lands below C').toEqual({
      moveFromIndex: 0,
      moveToIndex: 3,
      type: 'move',
    })
    expect(to('C', 'A', 'before')).toEqual({ moveFromIndex: 3, moveToIndex: 0, type: 'move' })
    expect(to('A', 'B', 'before'), 'already above B, past X').toEqual({
      moveFromIndex: 0,
      moveToIndex: 1,
      type: 'move',
    })
    expect(to('A', 'A', 'after')).toEqual({ type: 'noop' })
    expect(to('B', 'X', 'after')).toEqual({ type: 'noop' })
    expect(to('A', 'gone', 'after')).toEqual({ error: 'unknown-row', type: 'error' })
  })
})

const ADMIN_ORIGIN = 'http://admin.example.com'

const sendFromAdmin = (type: string, payload: unknown): void => {
  window.dispatchEvent(
    new MessageEvent('message', {
      data: {
        payload,
        sessionId: 'session-1',
        type: `payload-visual-editor:${type}`,
        version: PROTOCOL_VERSION,
      },
      origin: ADMIN_ORIGIN,
      source: window.parent,
    }),
  )
}

const hello = {
  chrome: { actionsOnPage: false, bottomInset: 88, scale: 0.8 },
  docs: [{ collection: 'pages', id: 'abc' }],
  editMode: true,
  labels: {},
  permissions: { canPublish: true, canSave: true, fields: {} },
}

// Layout [A, X, B, C]: X is an Image block with no image, so it draws nothing
const PAGE = `
  <main data-pve-scope="collection:pages;id:abc">
    <div data-pve-container="layout">
      <section data-pve-field="layout.0" data-pve-row="A" data-pve-block-type="text"><p data-pve-field="layout.0.body">A</p></section>
      <section data-pve-field="layout.2" data-pve-row="B" data-pve-block-type="text"><p data-pve-field="layout.2.body">B</p></section>
      <section data-pve-field="layout.3" data-pve-row="C" data-pve-block-type="text"><p data-pve-field="layout.3.body">C</p></section>
    </div>
  </main>
`

describe('the page sends section ops by row id', () => {
  let teardown: (() => void) | undefined
  let post: MockInstance<typeof window.postMessage>

  const sentOps = () =>
    post.mock.calls
      .map(([message]) => message as ReturnType<typeof createPveMessage>)
      .filter((message) => message.type === 'payload-visual-editor:op')
      .map((message) => message.payload as PveOp)

  beforeEach(() => {
    document.body.innerHTML = PAGE
    post = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    teardown = initVisualEditing({ serverURL: ADMIN_ORIGIN })
    sendFromAdmin('hello', hello)
    post.mockClear()
  })

  afterEach(() => {
    teardown?.()
    teardown = undefined
    post.mockRestore()
  })

  it('moves up and down by one shown section, naming the rows the page shows', () => {
    sendFromAdmin('section-action', { action: 'move-up', path: 'layout.2' })
    sendFromAdmin('section-action', { action: 'move-down', path: 'layout.2' })
    sendFromAdmin('section-action', { action: 'move-up', path: 'layout.0' })
    sendFromAdmin('section-action', { action: 'move-down', path: 'layout.3' })
    expect(sentOps()).toEqual([
      expect.objectContaining({ op: 'move', rowId: 'B', step: -1, visibleRowIds: ['A', 'B', 'C'] }),
      expect.objectContaining({ op: 'move', rowId: 'B', step: 1, visibleRowIds: ['A', 'B', 'C'] }),
    ])
  })

  it('anchors the rail’s move-to on the target section', () => {
    // The rail drags A below C and names C by its stored index, 3
    sendFromAdmin('section-action', { action: 'move-to', path: 'layout.0', toIndex: 3 })
    sendFromAdmin('section-action', { action: 'move-to', path: 'layout.3', toIndex: 0 })
    // Index 1 is X, which the page doesn't show, so it can't be a target
    sendFromAdmin('section-action', { action: 'move-to', path: 'layout.0', toIndex: 1 })
    expect(sentOps()).toEqual([
      expect.objectContaining({ anchor: { rowId: 'C', side: 'after' }, op: 'move', rowId: 'A' }),
      expect.objectContaining({ anchor: { rowId: 'A', side: 'before' }, op: 'move', rowId: 'C' }),
    ])
  })

  it('anchors Add above and Add below on the section', () => {
    sendFromAdmin('section-action', { action: 'add-above', path: 'layout.2' })
    sendFromAdmin('section-action', { action: 'add-below', path: 'layout.2' })
    expect(sentOps()).toEqual([
      expect.objectContaining({ anchor: { rowId: 'B', side: 'before' }, op: 'add' }),
      expect.objectContaining({ anchor: { rowId: 'B', side: 'after' }, op: 'add' }),
    ])
  })
})

describe('dragging a section’s tag', () => {
  it('drops below the last shown section by row id', () => {
    document.body.innerHTML = PAGE
    const sections = [...document.querySelectorAll('section')]
    sections.forEach((element, index) => {
      element.getBoundingClientRect = () =>
        ({
          bottom: (index + 1) * 100,
          height: 100,
          left: 0,
          right: 400,
          top: index * 100,
          width: 400,
          x: 0,
          y: index * 100,
        }) as DOMRect
    })
    const region = (element: Element): ScannedRegion =>
      ({
        element,
        kind: 'row',
        path: element.getAttribute('data-pve-field')!,
        regionId: element.getAttribute('data-pve-row')!,
        rowId: element.getAttribute('data-pve-row')!,
        scope: 'collection:pages;id:abc',
      }) as ScannedRegion
    const regions = sections.map(region)
    const sendOp = vi.fn()
    const drag = createRowDrag({
      blockOps: { sendOp, siblingRows: () => regions },
      dropIndicator: { hide: () => {}, show: () => {} } as never,
    })

    const pointer = (type: string, y: number) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: 50, clientY: y })
    drag.start(regions[0]!, pointer('pointerdown', 50) as PointerEvent)
    window.dispatchEvent(pointer('pointermove', 120))
    window.dispatchEvent(pointer('pointermove', 290))
    window.dispatchEvent(pointer('pointerup', 290))

    expect(sendOp).toHaveBeenCalledTimes(1)
    expect(sendOp.mock.calls[0]![0]).toMatchObject({
      anchor: { rowId: 'C', side: 'after' },
      op: 'move',
      rowId: 'A',
    })
  })
})
