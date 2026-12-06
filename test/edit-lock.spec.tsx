// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  useEditLock,
  type UseEditLockArgs,
} from '../src/plugin/components/VisualEditorController/useEditLock'
import { isOnDocument, releaseLockURL, sameUser } from '../src/plugin/utils/editLock'

/**
 * Payload drops a document's lock on every save, and pages autosave every second. The visual
 * editor keeps Payload's lock for the editing session: it asks Payload to take it again after each
 * save while this editor holds it, and gives it back when the editor leaves.
 */

const me = { id: 7, collection: 'users' }
const other = { id: 9, collection: 'users' }

type DocumentEvent = {
  drawerSlug?: string
  entitySlug: string
  id?: number | string
  updatedAt: string
}

const state = {
  user: me as typeof me | undefined,
  currentEditor: null as null | typeof me,
  documentLockState: {
    current: { hasShownLockedModal: false, isLocked: false, user: null as unknown },
  },
  isLocked: false,
  mostRecentUpdate: null as DocumentEvent | null,
}
const getFormState = vi.fn(async (_args: Record<string, unknown>) => ({ state: {} }))

vi.mock('../src/plugin/internal/payload-internals', () => ({
  useAuth: () => ({ user: state.user }),
  useConfig: () => ({
    config: {
      admin: {
        custom: { '@strangetech/visual-editor': { view: { path: '/visual-editor/:collectionSlug/:id' } } },
      },
      collections: [{ slug: 'pages' }, { slug: 'payload-locked-documents' }],
      routes: { admin: '/admin', api: '/api' },
    },
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: state.mostRecentUpdate }),
  useDocumentInfo: () => ({
    id: 12,
    collectionSlug: 'pages',
    currentEditor: state.currentEditor,
    docConfig: { slug: 'pages' },
    docPermissions: { update: true },
    documentLockState: state.documentLockState,
    getDocPreferences: async () => ({}),
    globalSlug: undefined,
    isLocked: state.isLocked,
  }),
  useForm: () => ({ getFields: () => ({ title: { value: 'Home' } }) }),
  useServerFunctions: () => ({ getFormState }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const Probe = (props: UseEditLockArgs) => {
  useEditLock(props)
  return null
}

const saved = (event: Partial<DocumentEvent> = {}): DocumentEvent => ({
  entitySlug: 'pages',
  id: 12,
  updatedAt: new Date().toISOString(),
  ...event,
})

describe('keeping Payload’s lock in the visual editor', () => {
  let container: HTMLDivElement
  let root: Root
  const fetchMock = vi.fn(async () => new Response('{}'))

  beforeEach(() => {
    state.user = me
    state.currentEditor = null
    state.documentLockState.current = { hasShownLockedModal: false, isLocked: false, user: null }
    state.isLocked = false
    state.mostRecentUpdate = null
    getFormState.mockClear()
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
    window.history.replaceState(null, '', '/admin/visual-editor/pages/12')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  const show = (props: Partial<UseEditLockArgs> = {}) =>
    act(() => root.render(<Probe active inShell {...props} />))

  /** Payload's change handler has taken the lock for this editor (its `handleDocumentLocking`). */
  const holding = (user: unknown = me) => {
    state.documentLockState.current = { hasShownLockedModal: false, isLocked: true, user }
  }

  it('takes the lock again through Payload’s form state after a save of this page', async () => {
    holding()
    show()
    state.mostRecentUpdate = saved()
    await act(async () => show())
    expect(getFormState).toHaveBeenCalledTimes(1)
    expect(getFormState.mock.calls[0]![0]).toMatchObject({
      id: 12,
      collectionSlug: 'pages',
      returnLockStatus: true,
      schemaPath: 'pages',
      updateLastEdited: true,
    })
  })

  it('leaves the lock alone when this editor never held it, or someone else does', async () => {
    show()
    state.mostRecentUpdate = saved()
    await act(async () => show())
    holding(other)
    state.mostRecentUpdate = saved()
    await act(async () => show())
    expect(getFormState).not.toHaveBeenCalled()
  })

  it('ignores saves of other documents and saves in a drawer', async () => {
    holding()
    show()
    for (const event of [
      saved({ id: 13 }),
      saved({ entitySlug: 'header', id: undefined }),
      saved({ drawerSlug: 'doc-drawer' }),
    ]) {
      state.mostRecentUpdate = event
      await act(async () => show())
    }
    expect(getFormState).not.toHaveBeenCalled()
  })

  it('does nothing while the editor is off', async () => {
    holding()
    show({ active: false })
    state.mostRecentUpdate = saved()
    await act(async () => show({ active: false }))
    expect(getFormState).not.toHaveBeenCalled()
  })

  it('gives back only its own lock when the page is hidden, in one request that outlives the page', () => {
    holding()
    show()
    window.dispatchEvent(new Event('pagehide'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init).toMatchObject({ credentials: 'include', keepalive: true, method: 'DELETE' })
    const params = new URL(url, 'http://localhost').searchParams
    expect(Object.fromEntries(params)).toEqual({
      'where[and][0][document.relationTo][equals]': 'pages',
      'where[and][1][document.value][equals]': '12',
      'where[and][2][user.value][equals]': '7',
    })
  })

  it('keeps someone else’s lock when the page is hidden', () => {
    holding(other)
    show()
    window.dispatchEvent(new Event('pagehide'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('gives the lock back when the editor leaves the page inside the admin, not on a remount', async () => {
    vi.useFakeTimers()
    try {
      holding()
      show()
      act(() => root.unmount())
      await vi.runAllTimersAsync()
      expect(fetchMock, 'still on the page: a remount').not.toHaveBeenCalled()

      root = createRoot(container)
      show()
      act(() => root.unmount())
      window.history.replaceState(null, '', '/admin/collections/pages')
      await vi.runAllTimersAsync()
      expect(fetchMock, 'left for the list').toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
      root = createRoot(container)
    }
  })

  it('fetches the page again once this editor takes over a page that was locked when it opened', () => {
    const onTookOver = vi.fn()
    state.isLocked = true
    state.currentEditor = other as typeof me
    show({ onTookOver })
    expect(onTookOver).not.toHaveBeenCalled()
    state.currentEditor = me
    show({ onTookOver })
    expect(onTookOver).toHaveBeenCalledTimes(1)
  })

  it('starts a form fetched after a take-over as this editor’s, so its saves keep the lock', async () => {
    show({ tookOver: true })
    expect(state.documentLockState.current).toMatchObject({ isLocked: true, user: me })
    state.mostRecentUpdate = saved()
    await act(async () => show({ tookOver: true }))
    expect(getFormState).toHaveBeenCalledTimes(1)
  })

  it('waits for the signed-in user before starting a taken-over form as theirs', () => {
    state.user = undefined
    show({ tookOver: true })
    expect(state.documentLockState.current.user, 'no user yet: nothing to seed').toBeNull()
    state.user = me
    show({ tookOver: true })
    expect(state.documentLockState.current).toMatchObject({ isLocked: true, user: me })
  })
})

describe('lock helpers', () => {
  it('compares users held as documents or bare ids', () => {
    expect(sameUser({ id: 7 }, 7)).toBe(true)
    expect(sameUser('7', { id: 7 })).toBe(true)
    expect(sameUser({ id: 7 }, { id: 9 })).toBe(false)
    expect(sameUser(null, null)).toBe(false)
  })

  it('releases a global’s lock by its slug', () => {
    const url = releaseLockURL({ apiRoute: '/api', target: { globalSlug: 'header' }, userID: 7 })
    expect(url.startsWith('/api/payload-locked-documents?')).toBe(true)
    expect(Object.fromEntries(new URL(url, 'http://localhost').searchParams)).toEqual({
      'where[and][0][globalSlug][equals]': 'header',
      'where[and][1][user.value][equals]': '7',
    })
  })

  it('counts a tab of the document as still on it', () => {
    const paths = ['/admin/collections/pages/12', '/admin/visual-editor/pages/12']
    expect(isOnDocument('/admin/collections/pages/12/versions', paths)).toBe(true)
    expect(isOnDocument('/admin/visual-editor/pages/12', paths)).toBe(true)
    expect(isOnDocument('/admin/collections/pages/120', paths)).toBe(false)
    expect(isOnDocument('/admin/collections/pages', paths)).toBe(false)
  })
})
