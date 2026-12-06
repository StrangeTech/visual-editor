// @vitest-environment jsdom
import type { InlineTextAdmin } from '../src/plugin/components/VisualEditorController/useInlineText'

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Keystrokes typed on the page reach the admin as a burst of `inline-input` messages. Writing
 * each one to the form at once ran Payload's validation per keystroke once a save had failed, and in
 * WebKit the updates nested past React's limit ("Maximum update depth exceeded"). The admin writes
 * the latest value once per frame, and at once when typing ends.
 */

const state = { fields: {} as Record<string, { rows?: { blockType: string }[]; value?: unknown }> }
const dispatchFields = vi.fn((action: { path: string; type: string; value: unknown }) => {
  if (action.type === 'UPDATE') {
    state.fields[action.path] = { ...state.fields[action.path], value: action.value }
  }
})
const setModified = vi.fn()
const docInfo = { unpublishedVersionCount: 0 }

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useDocumentInfo: () => docInfo,
  useForm: () => ({ dispatchFields, getFields: () => state.fields, setModified }),
  useFormFields: (select: (context: [typeof state.fields, unknown]) => unknown) =>
    select([state.fields, vi.fn()]),
  useFormSubmitted: () => true,
}))

const { useInlineText } =
  await import('../src/plugin/components/VisualEditorController/useInlineText')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PATH = 'layout.0.heading'
const schemaFields = [
  {
    blocks: [{ fields: [{ maxLength: 60, name: 'heading', type: 'text' }], slug: 'hero' }],
    name: 'layout',
    type: 'blocks',
  },
]

let inline: InlineTextAdmin
const recordText = vi.fn()
const send = vi.fn()
const Probe = () => {
  inline = useInlineText({
    blockLabels: { hero: 'Hero' },
    blocksMap: {},
    canEdit: true,
    editMode: true,
    focusPage: () => {},
    getPermissions: () => ({ canPublish: true, canSave: true, fields: {} }),
    history: { recordText },
    onStart: () => {},
    schemaFields: schemaFields as never,
    send,
    t: ((key: string) => key) as never,
  })
  return null
}

const updates = () => dispatchFields.mock.calls.map(([action]) => action.value)

describe('typing on the page writes a burst of keystrokes once per frame', () => {
  let root: ReturnType<typeof createRoot>
  let frames: FrameRequestCallback[]

  const runFrames = async () => {
    await act(async () => {
      const due = frames
      frames = []
      for (const callback of due) callback(performance.now())
    })
  }

  beforeEach(async () => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => {}
    })
    dispatchFields.mockClear()
    setModified.mockClear()
    recordText.mockClear()
    send.mockClear()
    docInfo.unpublishedVersionCount = 1
    state.fields = { layout: { rows: [{ blockType: 'hero' }] }, [PATH]: { value: 'Light' } }
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Probe />))
    await act(async () => inline.start({ path: PATH }))
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })

  it('a burst within a frame is one update, with the latest value', async () => {
    await act(async () => {
      for (const value of ['Light y', 'Light yy', 'Light yyy']) inline.input({ path: PATH, value })
    })
    expect(updates(), 'nothing written before the frame').toEqual([])
    await runFrames()
    expect(updates()).toEqual(['Light yyy'])
    expect(setModified).toHaveBeenCalledWith(true)
  })

  it('each frame writes what arrived since the last one', async () => {
    await act(async () => inline.input({ path: PATH, value: 'Light y' }))
    await runFrames()
    await act(async () => inline.input({ path: PATH, value: 'Light yy' }))
    await runFrames()
    expect(updates()).toEqual(['Light y', 'Light yy'])
  })

  it('ending typing writes a value still waiting for its frame, before the history step', async () => {
    await act(async () => inline.input({ path: PATH, value: 'Light y' }))
    await act(async () => inline.end({ after: 'Light y', before: 'Light', path: PATH }))
    expect(updates()).toEqual(['Light y'])
    expect(recordText).toHaveBeenCalledWith(PATH, 'Light')
    await runFrames()
    expect(updates(), 'the frame writes nothing more').toEqual(['Light y'])
  })

  it('the admin going away writes a value still waiting for its frame', async () => {
    await act(async () => inline.input({ path: PATH, value: 'Light y' }))
    await act(async () => root.unmount())
    expect(updates()).toEqual(['Light y'])
    // afterEach unmounts a root of its own
    root = createRoot(document.createElement('div'))
  })

  it('a new page session writes a value still waiting for its frame, then forgets typing', async () => {
    await act(async () => inline.input({ path: PATH, value: 'Light y' }))
    await act(async () => inline.reset())
    expect(updates()).toEqual(['Light y'])
    expect(inline.typingPath).toBeNull()
    await runFrames()
    expect(updates(), 'the frame writes nothing more').toEqual(['Light y'])
  })

  it('a Discard or a Publish ends typing, even back to the value typing started from', async () => {
    await act(async () => inline.input({ path: PATH, value: 'Light y' }))
    // Discard: the form goes back to the saved value, which typing started from, and no
    // unpublished changes are left
    state.fields[PATH] = { value: 'Light' }
    docInfo.unpublishedVersionCount = 0
    await act(async () => root.render(<Probe />))
    expect(send).toHaveBeenCalledWith('deselect', null)
    expect(inline.typingPath).toBeNull()
    await runFrames()
    // A keystroke still on its way rewrites nothing
    await act(async () => inline.input({ path: PATH, value: 'Light yy' }))
    await runFrames()
    expect(updates()).toEqual([])
  })
})
