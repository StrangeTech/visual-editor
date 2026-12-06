import type { PveMessagePayloads, PveRegion } from '../../../core'
import type { SanitizedFieldsPermissions } from 'payload'
import type { RefObject } from 'react'

import { useCallback, useEffect, useRef, useState } from 'react'

import type { FormRowsLike } from '../../utils/blockOps'
import type { BlocksMapLike, FieldSchemaLike } from '../../utils/fieldPaths'
import type { PopoverPoint } from '../../utils/popoverPosition'
import type { PopoverTarget } from '../../utils/popoverTarget'
import type { RowLink } from '../../utils/rowChain'

import { useLatestCallback } from '../../hooks/useLatestCallback'
import { useFormFields } from '../../internal/payload-internals'
import { collectBlockLabels } from '../../utils/helloPayload'
import { focusFieldWhenReady } from '../../utils/popoverFocus'
import { translateIframePoint } from '../../utils/popoverPosition'
import { popoverLabel, resolvePopoverPermissions, resolvePopoverTarget } from '../../utils/popoverTarget'
import { followRows, rowChainOf } from '../../utils/rowChain'

export type PopoverState = {
  anchor: PopoverPoint
  key: string
  label: string
  permissions: SanitizedFieldsPermissions
  /** The rows the field sits in, by id: the popover follows them when sections are added or moved. */
  rows: RowLink[]
  target: PopoverTarget
}

export type FieldPopoverOptions = {
  blocksMap: BlocksMapLike
  fieldPermissions: SanitizedFieldsPermissions | undefined
  getFields: () => FormRowsLike
  getRegion: (regionId: string) => PveRegion | undefined
  iframeRef: RefObject<HTMLIFrameElement | null>
  /** The popover's row left the form (removed, or undone): close it as the editor would. Unset, it just closes. */
  onRowGone?: () => void
  schemaFields: FieldSchemaLike[]
}

/**
 * "01 Hero / Headline": the section's number and kind before the field's own name, so the
 * popover says where on the page it is. A path outside a list of sections keeps the plain name.
 */
const breadcrumbLabel = (
  path: string,
  label: string,
  getFields: () => FormRowsLike,
  blockLabels: Record<string, string>,
): string => {
  const match = /^([A-Za-z0-9_-]+)\.(\d+)(\.|$)/.exec(path)
  if (!match) {
    return label
  }
  const blockType = getFields()[match[1]!]?.rows?.[Number(match[2])]?.blockType
  if (!blockType) {
    return label
  }
  const section = `${String(Number(match[2]) + 1).padStart(2, '0')} ${blockLabels[blockType] ?? blockType}`
  return match[3] ? `${section} / ${label}` : section
}

/**
 * Near-cursor field popover: resolves a `select` against the client schema
 * and anchors near the click, translated through the iframe transform. All
 * inputs are untrusted — `openPopover` returns false for an unresolvable
 * target so the caller can fall back to the panel focus flow.
 */
export const useFieldPopover = ({
  blocksMap,
  fieldPermissions,
  getFields,
  getRegion,
  iframeRef,
  onRowGone,
  schemaFields,
}: FieldPopoverOptions) => {
  const [popover, setPopover] = useState<null | PopoverState>(null)
  const popoverSeqRef = useRef(0)
  const openPathRef = useRef<null | string>(null)
  const elementRef = useRef<HTMLDivElement | null>(null)

  const openPopover = useLatestCallback((payload: PveMessagePayloads['select']): boolean => {
    const region = getRegion(payload.regionId)
    const getBlockType = (containerPath: string, rowIndex: number): string | undefined =>
      getFields()[containerPath]?.rows?.[rowIndex]?.blockType ??
      (region?.path === `${containerPath}.${rowIndex}` ? region.blockType : undefined)

    const target = resolvePopoverTarget({
      blocksMap,
      fields: schemaFields,
      getBlockType,
      path: payload.path,
    })
    if (!target) {
      return false
    }
    // Another click on the field already open: give it focus back (the click moved focus into
    // the preview) instead of rebuilding the popover and losing what the editor is doing in it
    if (openPathRef.current === target.path && elementRef.current?.isConnected) {
      focusFieldWhenReady(elementRef.current)
      return true
    }
    const permissions = resolvePopoverPermissions({
      fields: fieldPermissions,
      getBlockType,
      kind: target.kind,
      path: target.path,
    })

    const iframe = iframeRef.current
    const rect = iframe?.getBoundingClientRect()
    const contentSize = iframe && rect ? { height: iframe.offsetHeight || rect.height, width: iframe.offsetWidth || rect.width } : null
    const point =
      iframe && rect && contentSize && payload.point
        ? translateIframePoint({ contentSize, iframeRect: rect, point: payload.point })
        : null
    // A field opens its popover under itself, lined up with the click; a whole section near the click
    const fieldBox =
      iframe && rect && contentSize && payload.rect && target.kind === 'field'
        ? {
            bottom: translateIframePoint({
              contentSize,
              iframeRect: rect,
              point: { x: payload.rect.x, y: payload.rect.y + payload.rect.height },
            }).y,
            left: translateIframePoint({ contentSize, iframeRect: rect, point: { x: payload.rect.x, y: payload.rect.y } }).x,
            top: translateIframePoint({ contentSize, iframeRect: rect, point: { x: payload.rect.x, y: payload.rect.y } }).y,
          }
        : null
    const anchor =
      point && fieldBox && fieldBox.bottom - fieldBox.top < window.innerHeight * 0.6
        ? { field: { bottom: fieldBox.bottom, top: fieldBox.top }, nubX: point.x, x: Math.max(fieldBox.left - 2, point.x - 36), y: point.y }
        : (point ?? {
            x: (rect?.left ?? 0) + (rect?.width ?? window.innerWidth) / 2,
            y: (rect?.top ?? 0) + 120,
          })

    openPathRef.current = target.path
    setPopover({
      anchor,
      key: `${payload.regionId}:${++popoverSeqRef.current}`,
      label: breadcrumbLabel(target.path, popoverLabel(target, collectBlockLabels(schemaFields, blocksMap)), getFields, collectBlockLabels(schemaFields, blocksMap)),
      permissions,
      rows: rowChainOf(getFields(), target.path),
      target,
    })
    return true
  })

  // Rows shift under an open popover (a section added above it, a move, an undo): follow its rows
  // by id so it keeps editing the field it opened on, and close it once its row has left the form
  const popoverRef = useRef(popover)
  popoverRef.current = popover
  const followed = useFormFields(([fields]) => {
    const open = popoverRef.current
    return open ? followRows(fields as FormRowsLike, open.target.path, open.rows) : undefined
  })
  const rowGone = useLatestCallback(() => (onRowGone ? onRowGone() : clearPopover()))
  useEffect(() => {
    if (!popover || followed === undefined || followed === popover.target.path) {
      return
    }
    if (followed === null) {
      rowGone()
      return
    }
    const target = resolvePopoverTarget({
      blocksMap,
      fields: schemaFields,
      getBlockType: (containerPath, rowIndex) => getFields()[containerPath]?.rows?.[rowIndex]?.blockType,
      path: followed,
    })
    if (!target) {
      rowGone()
      return
    }
    const labels = collectBlockLabels(schemaFields, blocksMap)
    openPathRef.current = target.path
    setPopover({
      ...popover,
      label: breadcrumbLabel(target.path, popoverLabel(target, labels), getFields, labels),
      target,
    })
  }, [blocksMap, followed, getFields, popover, rowGone, schemaFields])

  const clearPopover = useCallback(() => {
    openPathRef.current = null
    setPopover(null)
  }, [])

  return { clearPopover, elementRef, openPopover, popover }
}
