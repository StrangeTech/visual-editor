import { describe, expect, it } from 'vitest'

import type { FieldSchemaLike } from '../src/plugin/utils/fieldPaths'

import { hasFieldsToEdit } from '../src/plugin/utils/fieldsToEdit'

// A section whose block shows no fields says "This section has nothing
// to edit." instead of an empty level. Hidden fields, UI-only fields, fields the editor may not
// read, and wrappers holding nothing else count as nothing.

describe('hasFieldsToEdit', () => {
  it('is false for a block with no fields', () => {
    expect(hasFieldsToEdit([], true)).toBe(false)
  })

  it('is true for one plain field', () => {
    expect(hasFieldsToEdit([{ name: 'heading', type: 'text' }], true)).toBe(true)
  })

  it('leaves out hidden fields and UI-only fields', () => {
    const fields = [
      { admin: { hidden: true }, name: 'anchor', type: 'text' },
      { name: 'note', type: 'ui' },
    ] as FieldSchemaLike[]
    expect(hasFieldsToEdit(fields, true)).toBe(false)
  })

  it('leaves out fields the editor may not read', () => {
    const fields: FieldSchemaLike[] = [
      { name: 'secret', type: 'text' },
      { name: 'other', type: 'text' },
    ]
    expect(hasFieldsToEdit(fields, { other: { read: false }, secret: false } as never)).toBe(false)
    expect(hasFieldsToEdit(fields, { other: true, secret: false } as never)).toBe(true)
  })

  it('counts a field missing from sanitised permissions as one it may not read', () => {
    // Payload's sanitizePermissions drops each operation the editor is denied, then any field left
    // with none: a field with no key was denied everything, and one without `read` can't be read
    const fields: FieldSchemaLike[] = [
      { name: 'secret', type: 'text' },
      { name: 'writeOnly', type: 'text' },
    ]
    expect(hasFieldsToEdit(fields, { other: true, writeOnly: { update: true } } as never)).toBe(
      false,
    )
    // Read kept, update dropped: shown, read only
    expect(hasFieldsToEdit(fields, { secret: { read: true } } as never)).toBe(true)
    // Inside a group: its own fields' permissions, the same way
    const group: FieldSchemaLike[] = [
      { fields: [{ name: 'body', type: 'textarea' }], name: 'settings', type: 'group' },
    ]
    expect(
      hasFieldsToEdit(group, { settings: { fields: { other: true }, read: true } } as never),
    ).toBe(false)
    expect(
      hasFieldsToEdit(group, { settings: { fields: { body: { read: true } }, read: true } } as never),
    ).toBe(true)
  })

  it('looks inside rows, collapsibles, groups and tabs', () => {
    const empty: FieldSchemaLike[] = [
      { fields: [{ name: 'note', type: 'ui' }], type: 'row' },
      { fields: [], type: 'collapsible' },
      { tabs: [{ fields: [] }, { fields: [], name: 'meta' }], type: 'tabs' },
    ]
    expect(hasFieldsToEdit(empty, true)).toBe(false)
    const filled: FieldSchemaLike[] = [
      { fields: [{ name: 'note', type: 'ui' }], type: 'row' },
      { fields: [{ name: 'body', type: 'textarea' }], name: 'settings', type: 'group' },
    ]
    expect(hasFieldsToEdit(filled, true)).toBe(true)
  })

  it('counts a named wrapper without fields as one whose children are all denied', () => {
    // sanitizePermissions sets fields: true when every child is allowed and deletes fields once
    // every child is denied (payload/dist/utilities/sanitizePermissions.js)
    const group: FieldSchemaLike[] = [
      { fields: [{ name: 'body', type: 'textarea' }], name: 'settings', type: 'group' },
    ]
    expect(hasFieldsToEdit(group, { settings: { read: true } } as never)).toBe(false)
    expect(hasFieldsToEdit(group, { settings: { fields: true, read: true } } as never)).toBe(true)
  })
})
