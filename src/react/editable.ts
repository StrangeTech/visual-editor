import { pveAttr } from '../core/attrs'

export type EditAttrs = Record<string, string>

/**
 * Editor markup for one render. Made per request from that request's draft state, so parallel
 * renders can never share a flag: `createEditable((await draftMode()).isEnabled)`.
 * When `enabled` is false every method returns `{}` and public HTML carries no editor attributes.
 */
export interface Editable {
  readonly enabled: boolean
  scope(doc: { collection: string; id: string | number } | { global: string }): EditAttrs
  /** `path` is relative to this Editable's prefix, as for every method below. */
  container(path: string): EditAttrs
  row(path: string, row: { id?: string | null; blockType?: string | null }): EditAttrs
  field(path: string): EditAttrs
  /** An Editable whose paths start at `prefix`: `at('layout.0').field('heading')` marks `layout.0.heading`. */
  at(prefix: string): Editable
}

const join = (prefix: string, path: string): string => (prefix && path ? `${prefix}.${path}` : prefix || path)

const disabled: Editable = {
  enabled: false,
  scope: () => ({}),
  container: () => ({}),
  row: () => ({}),
  field: () => ({}),
  at: () => disabled,
}

const enabledAt = (prefix: string): Editable => {
  const self: Editable = {
    enabled: true,
    scope: (doc) => pveAttr.scope(doc),
    container: (path) => pveAttr.container(join(prefix, path)),
    row: (path, row) => pveAttr.row(join(prefix, path), { blockType: row.blockType, id: row.id }),
    field: (path) => pveAttr.field(join(prefix, path)),
    at: (next) => (next ? enabledAt(join(prefix, next)) : self),
  }
  return self
}

export function createEditable(enabled: boolean): Editable {
  return enabled ? enabledAt('') : disabled
}
