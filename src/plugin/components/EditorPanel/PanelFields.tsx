'use client'

import type { SanitizedFieldsPermissions } from 'payload'

import { memo, useLayoutEffect, useRef } from 'react'

import type { FieldSchemaLike } from '../../utils/fieldPaths'

import { usePveTranslation } from '../../hooks/usePveTranslation'
import { FieldsWithServerFallback } from '../ServerRenderedField/index'

/**
 * Payload's list rows give their grip and their "…" menu no name (axe button-name and
 * aria-command-name). In the panel every row shows them, so each gets one. Class names pinned to
 * @payloadcms/ui 3.x, like payload-internals.
 */
const UNNAMED = [
  { key: 'pluginVisualEditor:dragToReorder', selector: '.collapsible__drag:not([aria-label])' },
  { key: 'pluginVisualEditor:rowActions', selector: '.array-actions__button:not([aria-label])' },
] as const

/**
 * A level's fields at panel width, bound to the document's own form as the popover's are: what is
 * typed here goes through Payload's form to Live Preview. Payload's hidden form holds the same
 * fields, and the panel comes first in the document, so a label's `for` finds the panel's input.
 * A rich-text field whose editor isn't in form state comes from the server, as in the popover.
 */
export const PanelFields = memo(function PanelFields({
  fields,
  parentPath,
  parentSchemaPath,
  permissions,
  readOnly,
  renderSchemaPath,
}: {
  fields: FieldSchemaLike[]
  parentPath: string
  parentSchemaPath: string
  permissions: SanitizedFieldsPermissions
  readOnly: boolean
  /** The fields' parent as Payload's render-field function names it (`collection.pages`). */
  renderSchemaPath: string
}) {
  const { t } = usePveTranslation()
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) {
      return
    }
    const name = (): void => {
      for (const { key, selector } of UNNAMED) {
        for (const control of root.querySelectorAll<HTMLElement>(selector)) {
          control.setAttribute('aria-label', t(key))
        }
      }
    }
    name()
    const observer = new MutationObserver(name)
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [t])

  return (
    <div className="pve-panel__body" data-pve-panel-fields="" ref={ref}>
      <FieldsWithServerFallback
        fields={fields}
        parentPath={parentPath}
        parentSchemaPath={parentSchemaPath}
        permissions={permissions}
        readOnly={readOnly}
        renderSchemaPath={renderSchemaPath}
      />
    </div>
  )
})
