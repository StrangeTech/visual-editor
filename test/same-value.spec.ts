import { describe, expect, it } from 'vitest'

import { sameValue } from '../src/plugin/utils/sameValue'

// The admin reports a field as changed only when its value's content changed. Payload rebuilds
// a link's relationship value as a new object with the same content, which showed Updating on
// links nobody edited.
describe('sameValue', () => {
  it('treats a rebuilt relationship value with the same content as unchanged', () => {
    expect(sameValue({ relationTo: 'pages', value: 3 }, { relationTo: 'pages', value: 3 })).toBe(
      true,
    )
  })

  it('sees a different reference, a different key set or a different shape as a change', () => {
    expect(sameValue({ relationTo: 'pages', value: 3 }, { relationTo: 'pages', value: 4 })).toBe(
      false,
    )
    expect(sameValue({ relationTo: 'pages', value: 3 }, { relationTo: 'pages' })).toBe(false)
    expect(sameValue({ a: 1 }, { b: 1 })).toBe(false)
    expect(sameValue([1, 2], { 0: 1, 1: 2 })).toBe(false)
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false)
  })

  it('compares primitives, null and nested data', () => {
    expect(sameValue('Buildings', 'Buildings')).toBe(true)
    expect(sameValue('Buildings', 'Buildings that')).toBe(false)
    expect(sameValue(null, undefined)).toBe(false)
    expect(sameValue(null, null)).toBe(true)
    expect(sameValue(Number.NaN, Number.NaN)).toBe(true)
    expect(sameValue({ a: [{ b: 1 }] }, { a: [{ b: 1 }] })).toBe(true)
    expect(sameValue({ a: [{ b: 1 }] }, { a: [{ b: 2 }] })).toBe(false)
  })

  // A Date, Map or File has no own enumerable keys, so walking keys called any two
  // equal and a real change went unreported.
  it('compares Dates by their time', () => {
    expect(sameValue(new Date(1), new Date(2))).toBe(false)
    expect(sameValue(new Date(1), new Date(1))).toBe(true)
    expect(sameValue({ at: new Date(1) }, { at: new Date(2) })).toBe(false)
    expect(sameValue({ at: new Date(1) }, { at: new Date(1) })).toBe(true)
    expect(sameValue(new Date(1), { getTime: () => 1 })).toBe(false)
  })

  it('compares any other object that is not plain data by reference', () => {
    const map = new Map([['a', 1]])
    expect(sameValue(map, map)).toBe(true)
    expect(sameValue(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(false)
    expect(sameValue(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false)
    const file = new File(['a'], 'a.png')
    expect(sameValue(file, file)).toBe(true)
    expect(sameValue(new File(['a'], 'a.png'), new File(['b'], 'b.png'))).toBe(false)
    expect(sameValue(new Map(), {})).toBe(false)
  })

  it('still walks objects with no prototype', () => {
    const left = Object.assign(Object.create(null), { relationTo: 'pages', value: 3 })
    const right = Object.assign(Object.create(null), { relationTo: 'pages', value: 3 })
    expect(sameValue(left, right)).toBe(true)
    expect(sameValue(left, { relationTo: 'pages', value: 3 })).toBe(true)
  })
})
