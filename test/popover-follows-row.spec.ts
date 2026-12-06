import type { FormRowsLike } from '../src/plugin/utils/blockOps'

import { describe, expect, it } from 'vitest'

import { followRows, rowChainOf } from '../src/plugin/utils/rowChain'

/**
 * The popover kept the index path it opened on. Add a section above it, or
 * undo with it open, and it edited the section that took that index. It now follows its rows by id.
 */

const rows = (...ids: string[]) => ({ rows: ids.map((id) => ({ id })) })

describe('a popover path that follows its rows', () => {
  it('moves with its section when one is added above', () => {
    const before: FormRowsLike = { layout: rows('a', 'b', 'c', 'd') }
    const chain = rowChainOf(before, 'layout.3.heading')
    expect(chain).toEqual([{ container: 'layout', id: 'd', segment: 1 }])

    const after: FormRowsLike = { layout: rows('a', 'b', 'new', 'c', 'd') }
    expect(followRows(after, 'layout.3.heading', chain)).toBe('layout.4.heading')
  })

  it('follows rows nested in rows', () => {
    const before: FormRowsLike = { layout: rows('a', 'b'), 'layout.1.items': rows('x', 'y') }
    const chain = rowChainOf(before, 'layout.1.items.1.title')
    const after: FormRowsLike = { layout: rows('b', 'a'), 'layout.0.items': rows('y', 'x') }
    expect(followRows(after, 'layout.1.items.1.title', chain)).toBe('layout.0.items.0.title')
  })

  it('is gone when its row is', () => {
    const before: FormRowsLike = { layout: rows('a', 'b') }
    const chain = rowChainOf(before, 'layout.1.heading')
    expect(followRows({ layout: rows('a') }, 'layout.1.heading', chain)).toBeNull()
  })

  it('leaves a path outside any rows alone', () => {
    expect(rowChainOf({}, 'title')).toEqual([])
    expect(followRows({}, 'title', [])).toBe('title')
  })
})
