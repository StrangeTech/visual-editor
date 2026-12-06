import type { FormRowsLike } from './blockOps'

/** One row a field path runs through: the list it's in, its id, and which path segment is its index. */
export type RowLink = { container: string; id: string; segment: number }

/** The rows `path` runs through, outermost first, by id: `layout.3.items.0.title` → two links. */
export const rowChainOf = (fields: FormRowsLike, path: string): RowLink[] => {
  const segments = path.split('.')
  const chain: RowLink[] = []
  segments.forEach((segment, index) => {
    if (index === 0 || !/^\d+$/.test(segment)) {
      return
    }
    const container = segments.slice(0, index).join('.')
    const id = fields[container]?.rows?.[Number(segment)]?.id
    if (id) {
      chain.push({ container, id, segment: index })
    }
  })
  return chain
}

/**
 * `path` rewritten to where its rows are in `fields` now, found by id; null when one of them has
 * left the form. Outer rows go first, so an inner list is looked up under its row's new index.
 */
export const followRows = (fields: FormRowsLike, path: string, chain: RowLink[]): null | string => {
  const segments = path.split('.')
  for (const link of chain) {
    const container = segments.slice(0, link.segment).join('.')
    const index = fields[container]?.rows?.findIndex((row) => row.id === link.id) ?? -1
    if (index < 0) {
      return null
    }
    segments[link.segment] = String(index)
  }
  return segments.join('.')
}
