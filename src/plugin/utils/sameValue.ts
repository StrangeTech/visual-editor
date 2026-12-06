const isPlainData = (value: object): boolean => {
  if (Array.isArray(value)) {
    return true
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Whether two form values hold the same data. Payload rebuilds some values as new objects with the
 * same content, such as a relationship's `{ relationTo, value }` when it merges form state from the
 * server, so comparing by reference reports fields nobody changed.
 *
 * Only plain objects and arrays are compared by content. Dates compare by their time; any other
 * object (a Map, a File) compares by reference, since walking its own keys would find none and call
 * any two equal.
 */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) {
    return true
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false
  }
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime())
  }
  if (!isPlainData(a) || !isPlainData(b) || Array.isArray(a) !== Array.isArray(b)) {
    return false
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]),
    )
  )
}
