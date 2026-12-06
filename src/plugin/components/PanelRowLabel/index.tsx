'use client'

import { useRowLabel } from '../../internal/payload-internals'
import { rowTitle } from '../../utils/rowTitle'
import { usePanelRows } from '../EditorPanel/panelContext'

/** "Quote 01": Payload's own row label, with the label's first letter in capitals. */
export const fallbackRowLabel = (singular: string, rowNumber: number): string =>
  `${singular.charAt(0).toUpperCase()}${singular.slice(1)} ${String(rowNumber + 1).padStart(2, '0')}`

export type PanelRowLabelProps = {
  /** The list's own name for one row ("quote"), set by the plugin from the field's labels. */
  singular?: string
  /** The row's word fields, set by the plugin from the list's schema: what its title is read from. */
  words?: string[]
}

/**
 * The row label the plugin gives every list without one of its own. In the editor's panel a row is
 * listed by its first text and opens one level down; anywhere else it reads as Payload's own
 * ("Quote 01").
 */
export const PanelRowLabel = ({ singular = 'row', words }: PanelRowLabelProps) => {
  const { data, path, rowNumber = 0 } = useRowLabel<Record<string, unknown>>()
  const panel = usePanelRows()
  const fallback = fallbackRowLabel(singular, rowNumber)
  if (!panel) {
    return (
      <span className="row-label" style={{ pointerEvents: 'none' }}>
        {fallback}
      </span>
    )
  }
  return (
    <button
      className="pve-row-label"
      data-pve-row-number={String(rowNumber + 1).padStart(2, '0')}
      data-pve-row-path={path}
      onClick={() => panel.openRow(path)}
      type="button"
    >
      {rowTitle(data, words) ?? fallback}
    </button>
  )
}
