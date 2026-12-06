import type { SanitizedFieldsPermissions } from 'payload'

import type { FieldSchemaLike } from './fieldPaths'

type Permission = boolean | undefined | { fields?: unknown; read?: unknown }

/**
 * Payload sanitises permissions before the admin gets them (`sanitizePermissions`): it drops each
 * operation the editor is denied, then any field left with none. So a field is readable when
 * it is `true`, or still has `read`; a missing key is a field the editor may not read.
 */
const readable = (permission: Permission): boolean =>
  permission === true ||
  (typeof permission === 'object' && permission !== null && Boolean(permission.read))

/**
 * The permissions under a named field, for the fields inside it. Payload sets `fields: true` when
 * every child is allowed and drops `fields` once every child is denied, so an object without it
 * grants none of them.
 */
const inner = (permission: Permission): SanitizedFieldsPermissions =>
  typeof permission === 'object' && permission !== null
    ? ((permission.fields ?? {}) as SanitizedFieldsPermissions)
    : true

/**
 * Whether a level has any field to show: not hidden, not a UI-only field, readable by the
 * editor, and for a wrapper (row, collapsible, group, tabs) holding such a field itself. A block
 * with none says "This section has nothing to edit." instead of an empty level.
 */
export const hasFieldsToEdit = (
  fields: FieldSchemaLike[],
  permissions: SanitizedFieldsPermissions,
): boolean =>
  fields.some((field) => {
    if ((field as { admin?: { hidden?: boolean } }).admin?.hidden || field.type === 'ui') {
      return false
    }
    const permission: Permission =
      permissions === true
        ? true
        : field.name
          ? ((permissions as Record<string, Permission>)[field.name] as Permission)
          : true
    if (field.name && !readable(permission)) {
      return false
    }
    const below = field.name ? inner(permission) : permissions
    if (field.type === 'tabs') {
      return (field.tabs ?? []).some((tab) => {
        const tabPermission: Permission =
          tab.name && below !== true ? ((below as Record<string, Permission>)[tab.name] as Permission) : true
        return readable(tabPermission) && hasFieldsToEdit(tab.fields, tab.name ? inner(tabPermission) : below)
      })
    }
    if (field.fields && field.type !== 'array' && field.type !== 'blocks') {
      return hasFieldsToEdit(field.fields, below)
    }
    return true
  })
