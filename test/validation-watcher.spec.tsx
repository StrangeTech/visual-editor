// @vitest-environment jsdom
import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'
import type { ValidationIssue } from '../src/plugin/utils/validationIssues'

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The server re-check the watcher runs after autosave. A failed check must keep the
 * list, and a check answered after the editor typed must not be applied.
 */

type Field = { errorMessage?: string; rows?: unknown[]; valid?: boolean; value?: unknown }
type Fields = Record<string, Field>

const required = 'This field is required.'

const state = {
  /** The fields as the watcher still has them, while the form already holds newer ones. */
  delivered: null as Fields | null,
  fields: {} as Fields,
  submitted: false,
}

/** The server's check: an empty heading or body is broken. */
const check = (formState: Fields): { state: Fields } => ({
  state: Object.fromEntries(
    Object.entries(formState).map(([path, field]) => {
      const broken = /\.(heading|body)$/.test(path) && field.value === ''
      return [
        path,
        broken ? { ...field, errorMessage: required, valid: false } : { ...field, valid: true },
      ]
    }),
  ),
})

const getFormState = vi.fn()
const setSubmitted = (value: boolean) => {
  state.submitted = value
}
const dispatchFields = (action: { serverState: Fields; type: string }) => {
  if (action.type !== 'MERGE_SERVER_STATE') {
    return
  }
  const next = { ...state.fields }
  for (const [path, field] of Object.entries(action.serverState)) {
    next[path] = { ...next[path], ...field }
  }
  state.fields = next
}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useAllFormFields: () => [state.delivered ?? state.fields],
  useDocumentInfo: () => ({
    collectionSlug: 'pages',
    docPermissions: {},
    getDocPreferences: async () => ({}),
    id: 1,
  }),
  useForm: () => ({ dispatchFields, getFields: () => state.fields, setSubmitted }),
  useFormSubmitted: () => state.submitted,
  useServerFunctions: () => ({ getFormState }),
}))

const { ValidationWatcher } =
  await import('../src/plugin/components/VisualEditorController/ValidationWatcher')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const schema = [
  {
    blocks: [
      {
        fields: [
          { label: 'Headline', name: 'heading', type: 'text' },
          { label: 'Image', name: 'image', type: 'upload' },
          {
            fields: [{ label: 'Name', name: 'name', type: 'text' }],
            label: 'Quotes',
            name: 'quotes',
            type: 'array',
          },
        ],
        slug: 'hero',
      },
      {
        fields: [
          { label: 'Body', name: 'body', type: 'textarea' },
          { label: 'Image', name: 'image', type: 'upload' },
        ],
        slug: 'text',
      },
    ],
    name: 'layout',
    type: 'blocks',
  },
] as unknown as FieldSchemaLike[]
const blockLabels = { hero: 'Hero', text: 'Text' }
const sectionOrder = ['layout.0', 'layout.1']
const layout = {
  rows: [
    { blockType: 'hero', id: 'a' },
    { blockType: 'text', id: 'b' },
  ],
  value: 2,
}

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('the list after autosave', () => {
  let root: ReturnType<typeof createRoot>
  let shown: ValidationIssue[]
  /** Every list the watcher reported, so a moment without one shows. */
  let reports: string[][]
  const onIssues = (issues: ValidationIssue[]) => {
    shown = issues
    reports.push(issues.map((issue) => issue.path))
  }
  const listed = () => shown.map((issue) => issue.path)

  const render = async () => {
    await act(async () =>
      root.render(
        <ValidationWatcher
          blockLabels={blockLabels}
          blocksMap={{}}
          enabled
          onIssues={onIssues}
          schemaFields={schema}
          sectionOrder={sectionOrder}
        />,
      ),
    )
  }

  /**
   * What Payload does when a save goes through: checking off, then errors dropped. The fields come
   * through use-context-selector, which hands them on in a layout effect after the commit that
   * turned `submitted` off, so the watcher sees the two one render apart.
   */
  const autosave = async () => {
    state.submitted = false
    await render()
    state.fields = Object.fromEntries(
      Object.entries(state.fields).map(([path, { errorMessage: _m, valid: _v, ...field }]) => [
        path,
        field,
      ]),
    )
    await render()
  }

  /** The editor types into a field; Payload's own check on change marks it. */
  const type = async (path: string, value: string) => {
    state.fields = {
      ...state.fields,
      [path]:
        value === '' ? { errorMessage: required, valid: false, value } : { valid: true, value },
    }
    await render()
  }

  beforeEach(async () => {
    getFormState.mockReset()
    shown = []
    reports = []
    state.delivered = null
    root = createRoot(document.createElement('div'))
    // A failed publish: both fields broken
    state.fields = {
      layout,
      'layout.0.heading': { errorMessage: required, valid: false, value: '' },
      'layout.1.body': { errorMessage: required, valid: false, value: '' },
    }
    state.submitted = true
    await render()
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('keeps the list open when the server check fails, and checks again on the next edit', async () => {
    getFormState.mockRejectedValueOnce(new Error('offline'))
    await autosave()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])

    getFormState.mockImplementation(async ({ formState }) => check(formState))
    await type('layout.0.heading', 'Hello')
    await render()
    expect(getFormState).toHaveBeenCalledTimes(2)
    expect(listed()).toEqual(['layout.1.body'])
  })

  it('checks the current form at once when a check fails after the editor typed', async () => {
    let reject!: (error: Error) => void
    getFormState.mockReturnValueOnce(
      new Promise((_resolve, r) => {
        reject = r
      }),
    )
    await autosave()
    expect(getFormState).toHaveBeenCalledTimes(1)

    // The editor fixes the headline while the check is out, then the check fails
    await type('layout.0.heading', 'Hello')
    getFormState.mockImplementation(async ({ formState }) => check(formState))
    await act(async () => reject(new Error('offline')))
    await render()

    expect(getFormState).toHaveBeenCalledTimes(2)
    const resent = getFormState.mock.calls[1]![0].formState as Fields
    expect(resent['layout.0.heading']!.value).toBe('Hello')
    expect(listed()).toEqual(['layout.1.body'])
  })

  it('discards a check answered after the editor typed, and checks the current form', async () => {
    const first = deferred<{ state: Fields }>()
    getFormState.mockReturnValueOnce(first.promise)
    await autosave()
    expect(getFormState).toHaveBeenCalledTimes(1)
    const sent = getFormState.mock.calls[0]![0].formState as Fields
    expect(sent['layout.0.heading']!.value).toBe('')

    // The editor fixes the headline while the check is out
    await type('layout.0.heading', 'Hello')

    const second = deferred<{ state: Fields }>()
    getFormState.mockReturnValueOnce(second.promise)
    await act(async () => first.resolve(check(sent)))
    await render()
    // The stale answer would mark the fixed headline broken again
    expect(state.fields['layout.0.heading']!.valid).toBe(true)
    expect(getFormState).toHaveBeenCalledTimes(2)
    const resent = getFormState.mock.calls[1]![0].formState as Fields
    expect(resent['layout.0.heading']!.value).toBe('Hello')

    await act(async () => second.resolve(check(resent)))
    await render()
    expect(listed()).toEqual(['layout.1.body'])
  })

  /**
   * Payload's own check on change, sent with checking off just before a publish, answered after the
   * publish failed: Payload marks every field it names valid, though nothing was fixed.
   */
  const lateCheckWithCheckingOff = () => {
    state.fields = Object.fromEntries(
      Object.entries(state.fields).map(([path, field]) => [path, { ...field, valid: true }]),
    )
  }

  it('keeps the list when a check sent before the publish answers after it', async () => {
    const answer = deferred<{ state: Fields }>()
    getFormState.mockReturnValueOnce(answer.promise)
    lateCheckWithCheckingOff()
    await render()
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(getFormState.mock.calls[0]![0].skipValidation).toBe(false)

    const sent = getFormState.mock.calls[0]![0].formState as Fields
    await act(async () => answer.resolve(check(sent)))
    await render()
    expect(state.fields['layout.0.heading']!.valid).toBe(false)
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
  })

  it('opens the list when that late check landed before the failed publish drew', async () => {
    await act(async () => root.unmount())
    root = createRoot(document.createElement('div'))
    state.submitted = false
    state.fields = {
      layout,
      'layout.0.heading': { value: 'Hello' },
      'layout.1.body': { value: 'Body' },
    }
    await render()
    expect(listed()).toEqual([])

    // The editor empties the headline, publishes, and the late check wipes the publish's error
    state.fields = { ...state.fields, 'layout.0.heading': { valid: true, value: '' } }
    state.submitted = true
    getFormState.mockImplementation(async ({ formState }) => check(formState))
    await render()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual(['layout.0.heading'])
  })

  // A busy machine draws the late check's answer and a keystroke elsewhere in one render
  it('keeps the list when that late check lands together with an edit to another field', async () => {
    const answer = deferred<{ state: Fields }>()
    getFormState.mockReturnValueOnce(answer.promise)
    lateCheckWithCheckingOff()
    await type('title', 'About us')
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
    expect(getFormState).toHaveBeenCalledTimes(1)

    const sent = getFormState.mock.calls[0]![0].formState as Fields
    await act(async () => answer.resolve(check(sent)))
    await render()
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
  })

  it('never drops the list for a moment, through a late check, an autosave and their answers', async () => {
    const both = ['layout.0.heading', 'layout.1.body']
    reports = []
    for (const clearErrors of [async () => lateCheckWithCheckingOff(), autosave]) {
      const answer = deferred<{ state: Fields }>()
      getFormState.mockReturnValueOnce(answer.promise)
      await clearErrors()
      await render()
      const sent = getFormState.mock.lastCall![0].formState as Fields
      // The answer's errors are in the form before they reach the watcher
      state.delivered = state.fields
      await act(async () => answer.resolve(check(sent)))
      state.delivered = null
      await render()
      expect(listed()).toEqual(both)
    }
    expect(getFormState).toHaveBeenCalledTimes(2)
    expect(reports.filter((paths) => paths.length < both.length)).toEqual([])
  })

  it('waits for a failed publish’s errors to reach it, and asks the server nothing', async () => {
    const failed = state.fields
    await act(async () => root.unmount())
    root = createRoot(document.createElement('div'))
    state.submitted = false
    state.fields = { ...failed, 'layout.0.heading': { value: '' }, 'layout.1.body': { value: '' } }
    await render()

    state.delivered = state.fields
    state.fields = failed
    state.submitted = true
    await render()
    state.delivered = null
    await render()
    expect(listed()).toEqual(['layout.0.heading', 'layout.1.body'])
    expect(getFormState).not.toHaveBeenCalled()
  })

  it('opens the list when an autosave lands while the check for a closed list is out', async () => {
    await act(async () => root.unmount())
    root = createRoot(document.createElement('div'))
    state.submitted = false
    state.fields = { layout, 'layout.0.heading': { value: 'Hello' } }
    await render()

    state.fields = { layout, 'layout.0.heading': { valid: true, value: '' } }
    state.submitted = true
    const first = deferred<{ state: Fields }>()
    getFormState.mockReturnValueOnce(first.promise)
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)

    getFormState.mockImplementation(async ({ formState }) => check(formState))
    await autosave()
    await act(async () => first.resolve(check(state.fields)))
    await render()
    expect(listed()).toEqual(['layout.0.heading'])
  })

  // One of two fields fixed, then a late check clears the other with no edit
  it('keeps the other field listed when a late check clears it after one was fixed', async () => {
    await type('layout.0.heading', 'Hello')
    expect(listed()).toEqual(['layout.1.body'])
    getFormState.mockImplementation(async ({ formState }) => check(formState))
    lateCheckWithCheckingOff()
    await render()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual(['layout.1.body'])
  })

  // The re-check for a list that never opened fails; the next edit checks again
  it('checks again on the next edit when the check for a closed list fails', async () => {
    await act(async () => root.unmount())
    root = createRoot(document.createElement('div'))
    state.submitted = false
    state.fields = {
      layout,
      'layout.0.heading': { value: 'Hello' },
      'layout.1.body': { value: 'Body' },
    }
    await render()
    expect(listed()).toEqual([])

    state.fields = { ...state.fields, 'layout.0.heading': { valid: true, value: '' } }
    state.submitted = true
    getFormState.mockRejectedValueOnce(new Error('offline'))
    await render()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual([])

    getFormState.mockImplementation(async ({ formState }) => check(formState))
    await type('layout.1.body', 'Body text')
    await render()
    expect(getFormState).toHaveBeenCalledTimes(2)
    expect(listed()).toEqual(['layout.0.heading'])
  })

  it('lists the next failed publish’s errors after the check for a closed list failed', async () => {
    await act(async () => root.unmount())
    root = createRoot(document.createElement('div'))
    state.submitted = false
    state.fields = { layout, 'layout.0.heading': { value: '' } }
    await render()

    // The publish never reached the server, and neither does the check
    state.submitted = true
    getFormState.mockRejectedValueOnce(new Error('offline'))
    await render()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual([])

    state.fields = {
      layout,
      'layout.0.heading': { errorMessage: required, valid: false, value: '' },
    }
    await render()
    expect(listed()).toEqual(['layout.0.heading'])
  })

  // The edited field's own check hasn't run yet, and the late answer says nothing about its new value
  it('asks the server when the last field is edited, still broken, as that late check lands', async () => {
    await type('layout.1.body', 'Body')
    getFormState.mockImplementation(async ({ formState }: { formState: Fields }) => ({
      state: Object.fromEntries(
        Object.entries(formState).map(([path, field]) => [
          path,
          field.value === 'still too long'
            ? { ...field, errorMessage: 'Too long.', valid: false }
            : { ...field, valid: true },
        ]),
      ),
    }))
    lateCheckWithCheckingOff()
    state.fields = {
      ...state.fields,
      'layout.0.heading': { ...state.fields['layout.0.heading'], value: 'still too long' },
    }
    await render()
    await render()
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual(['layout.0.heading'])
  })

  describe('when rows move or leave', () => {
    const hero = { blockType: 'hero', id: 'a' }
    const text = { blockType: 'text', id: 'b' }
    const broken = (value?: unknown): Field => ({ errorMessage: required, valid: false, value })
    /** Payload's late check: the error goes, its message stays. */
    const cleared = (value?: unknown): Field => ({ errorMessage: required, valid: true, value })
    const fine = (value?: unknown): Field => ({ valid: true, value })
    const list = (...rows: object[]): Field => ({ rows, valid: true, value: rows.length })
    const names = () => shown.map((issue) => `${issue.section?.number} ${issue.fieldLabel}`)

    const open = async (fields: Fields) => {
      await act(async () => root.unmount())
      root = createRoot(document.createElement('div'))
      state.fields = fields
      state.submitted = true
      await render()
    }
    const change = async (fields: Fields) => {
      state.fields = fields
      await render()
    }

    beforeEach(async () => {
      await open({
        layout: list(hero, text),
        'layout.0.image': broken(),
        'layout.1.image': fine(),
      })
      expect(names()).toEqual(['01 Image'])
    })

    it('drops a removed section’s entry, though the next one has the same empty field', async () => {
      await change({ layout: list(text), 'layout.0.image': fine() })
      expect(listed()).toEqual([])
      expect(getFormState).not.toHaveBeenCalled()
    })

    it('lists a moved section’s entry once, at its new place', async () => {
      await change({
        layout: list(text, hero),
        'layout.0.image': fine(),
        'layout.1.image': broken(),
      })
      expect(names()).toEqual(['02 Image'])
      expect(getFormState).not.toHaveBeenCalled()
    })

    it('keeps a moved section’s entry at its new place when a late check clears it', async () => {
      const answer = deferred<{ state: Fields }>()
      getFormState.mockReturnValueOnce(answer.promise)
      const moved = {
        layout: list(text, hero),
        'layout.0.image': fine(),
        'layout.1.image': cleared(),
      }
      await change(moved)
      expect(listed()).toEqual(['layout.1.image'])
      expect(names()).toEqual(['02 Image'])
      expect(getFormState).toHaveBeenCalledTimes(1)

      await act(async () =>
        answer.resolve({ state: { ...moved, 'layout.1.image': broken() } }),
      )
      await render()
      expect(names()).toEqual(['02 Image'])
    })

    it('follows and drops the entries of a held list, even when its check fails', async () => {
      const answer = deferred<never>()
      getFormState.mockReturnValue(answer.promise)
      await change({
        layout: list(hero, text),
        'layout.0.image': cleared(),
        'layout.1.image': fine(),
      })
      await change({
        layout: list(text, hero),
        'layout.0.image': fine(),
        'layout.1.image': cleared(),
      })
      expect(names()).toEqual(['02 Image'])

      getFormState.mockReset()
      getFormState.mockRejectedValue(new Error('offline'))
      await change({ layout: list(text), 'layout.0.image': fine() })
      expect(listed()).toEqual([])
      await act(async () => answer.resolve(undefined as never))
      await render()
      expect(getFormState).toHaveBeenCalled()
      expect(listed()).toEqual([])
    })

    it('follows a row of a list inside a section, through a move of both', async () => {
      await open({
        layout: list(hero, text),
        'layout.0.quotes': list({ id: 'q1' }, { id: 'q2' }),
        'layout.0.quotes.0.name': broken(''),
        'layout.0.quotes.1.name': fine(''),
      })
      expect(names()).toEqual(['01 Quotes 1 / Name'])

      getFormState.mockReturnValue(deferred<never>().promise)
      await change({
        layout: list(text, hero),
        'layout.1.quotes': list({ id: 'q2' }, { id: 'q1' }),
        'layout.1.quotes.0.name': fine(''),
        'layout.1.quotes.1.name': cleared(''),
      })
      expect(names()).toEqual(['02 Quotes 2 / Name'])

      await change({
        layout: list(text, hero),
        'layout.1.quotes': list({ id: 'q2' }),
        'layout.1.quotes.0.name': fine(''),
      })
      expect(names()).toEqual([])
    })

    it('goes by place for a row with no id yet, until a row with one takes the place', async () => {
      const noId = { blockType: 'hero' }
      await open({ layout: list(noId, text), 'layout.0.image': broken(), 'layout.1.image': fine() })
      getFormState.mockReturnValue(deferred<never>().promise)
      await change({
        layout: list(noId, text),
        'layout.0.image': cleared(),
        'layout.1.image': fine(),
      })
      expect(listed()).toEqual(['layout.0.image'])

      await change({ layout: list(text), 'layout.0.image': fine() })
      expect(listed()).toEqual([])
    })
  })

  it('closes the list after a save once the server finds nothing left to fix', async () => {
    getFormState.mockImplementation(async ({ formState }) => ({
      state: Object.fromEntries(
        Object.entries(formState as Fields).map(([path, field]) => [path, { ...field, valid: true }]),
      ),
    }))
    await autosave()
    await render()
    expect(listed()).toEqual([])
    expect(getFormState).toHaveBeenCalledTimes(1)
  })

  it('drops an entry at once when its section is removed', async () => {
    const { 'layout.1.body': _removed, ...rest } = state.fields
    state.fields = { ...rest, layout: { rows: [layout.rows[0]], value: 1 } }
    await render()
    expect(listed()).toEqual(['layout.0.heading'])
    expect(getFormState).not.toHaveBeenCalled()
  })

  it('closes the list at once when an edit fixes the last field', async () => {
    await type('layout.0.heading', 'Hello')
    await type('layout.1.body', 'Body')
    expect(listed()).toEqual([])
    expect(getFormState).not.toHaveBeenCalled()
  })
})
