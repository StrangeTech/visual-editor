// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useSectionMove } from '../src/plugin/components/EditorPanel/useSectionMove'

// Moving a section by keyboard in the panel's list.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const onMove = vi.fn()

const List = ({ ids }: { ids: string[] }) => {
  const move = useSectionMove({
    canMove: () => true,
    ids,
    onMove,
    onShowDrop: () => {},
    pageDrop: null,
  })
  return (
    <ol ref={move.listRef}>
      {ids.map((id, index) => (
        <li key={id}>
          <button data-pve-panel-entry={id} type="button" {...move.entryHandlers(index)}>
            {id}
          </button>
        </li>
      ))}
      <li data-shown={move.shown ? `${move.shown.from}>${move.shown.to}` : ''} />
    </ol>
  )
}

let root: Root | undefined
let host: HTMLElement

const render = async (ids: string[]) => {
  if (!root) {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  }
  await act(async () => root!.render(<List ids={ids} />))
}

const key = async (id: string, keyName: string, init: KeyboardEventInit = {}) => {
  const button = host.querySelector<HTMLElement>(`[data-pve-panel-entry="${id}"]`)!
  await act(async () => {
    button.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: keyName, ...init }),
    )
  })
}

const shown = () => host.querySelector('[data-shown]')!.getAttribute('data-shown')

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  host?.remove()
  onMove.mockReset()
})

describe('moving a section by keyboard', () => {
  it('drops once on a held Space, and the key repeating doesn’t pick the section up again', async () => {
    await render(['a', 'b', 'c', 'd'])
    host.querySelector<HTMLElement>('[data-pve-panel-entry="b"]')!.focus()
    await key('b', ' ')
    await key('b', 'ArrowDown')
    expect(shown()).toBe('1>2')
    await key('b', ' ')
    expect(onMove).toHaveBeenCalledWith(1, 2)
    // Held down, the key repeats
    await key('b', ' ', { repeat: true })
    await key('b', ' ', { repeat: true })
    expect(shown(), 'nothing picked up').toBe('')
  })

  it('drops where it shows when a row leaves the form during the move', async () => {
    await render(['a', 'b', 'c', 'd', 'e'])
    host.querySelector<HTMLElement>('[data-pve-panel-entry="b"]')!.focus()
    await key('b', ' ')
    for (let i = 0; i < 3; i++) await key('b', 'ArrowDown')
    expect(shown()).toBe('1>4')
    // Another hand removes the last row: the move shows b going last, fourth of four
    await render(['a', 'b', 'c', 'd'])
    expect(shown()).toBe('1>3')
    await key('b', ' ')
    expect(onMove).toHaveBeenCalledWith(1, 3)
  })
})
