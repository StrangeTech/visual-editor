'use client'

import type { SanitizedFieldsPermissions } from 'payload'
import type { RefObject } from 'react'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { PopoverNub, PopoverPoint } from '../../utils/popoverPosition'
import type { PopoverTarget } from '../../utils/popoverTarget'

import { usePveTranslation } from '../../hooks/usePveTranslation'
import { useModal, XIcon } from '../../internal/payload-internals'
import { focusFieldWhenReady, trapTab } from '../../utils/popoverFocus'
import { placeNub, placePopover } from '../../utils/popoverPosition'
import { FieldsWithServerFallback } from '../ServerRenderedField/index'

/** Room kept between the editor's top bar and a popover under it. */
const TOP_BAR_GAP = 8

export type FieldPopoverProps = {
  /** Admin-viewport anchor, already translated through the iframe transform. */
  anchor: PopoverPoint
  /** `collection.{slug}` / `global.{slug}` — prefixes the render-field schema path. */
  entitySchemaPrefix: string
  /** Receives the popover's element, so a repeat click on the same field can refocus it. */
  elementRef?: RefObject<HTMLDivElement | null>
  label: string
  onClose: () => void
  permissions: SanitizedFieldsPermissions
  /** The form can't save (Payload disabled it: locked by another editor, or trashed). */
  readOnly?: boolean
  target: PopoverTarget
}

/**
 * Near-cursor popover of the dedicated view: renders the
 * selected field subtree with RenderFields bound to the same document Form the
 * editor's panel uses — edits flow through the stock form → Live Preview
 * pipeline, and upload/relationship fields keep their native drawers (which
 * portal to the root modal container). Non-modal by design: it closes via the
 * X, Escape, or interactions in the iframe (`deselect`), never on outside
 * clicks — those may well be aimed at a drawer it opened.
 */
export const FieldPopover = ({
  anchor,
  entitySchemaPrefix,
  elementRef,
  label,
  onClose,
  permissions,
  readOnly = false,
  target,
}: FieldPopoverProps) => {
  const { oneModalIsOpen } = useModal()
  const { t } = usePveTranslation()
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<null | {
    left: number
    nub: null | PopoverNub
    top: number
  }>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const measure = (): void => {
      // Its whole height, not the height it was last held to, so a popover that has room again grows
      element.style.maxHeight = ''
      const rect = element.getBoundingClientRect()
      const size = { height: rect.height, width: rect.width }
      // Never over the editor's top bar, where it hid the device switch
      const bar = document.querySelector('.pve-shell .doc-controls')?.getBoundingClientRect()
      const placement = placePopover({
        anchor,
        minTop: bar ? bar.bottom + TOP_BAR_GAP : 0,
        size,
        viewport: { height: window.innerHeight, width: window.innerWidth },
      })
      // Set here, not in render: the next measure has to see the popover's own height first
      element.style.maxHeight = placement.maxHeight === undefined ? '' : `${placement.maxHeight}px`
      const shown = { ...size, height: placement.maxHeight ?? size.height }
      setPosition({ left: placement.left, nub: placeNub({ anchor, placement, size: shown }), top: placement.top })
    }
    measure()
    // The body grows when server-rendered components land — keep it in view
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [anchor])

  // Escape handling must survive @faceless-ui/modal's own document listener: it
  // reduces to a fresh state object on EVERY Escape, re-rendering context
  // consumers synchronously mid-dispatch — a dep-bound listener would be
  // detached/re-attached during the event and never fire. Attach once, read
  // through a ref, and use the capture phase so the guard still sees the
  // pre-event modal state (a press that closes a drawer must not also close
  // the popover).
  const onEscapeRef = useRef<() => void>(null!)
  onEscapeRef.current = () => {
    if (!oneModalIsOpen) {
      onClose()
    }
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onEscapeRef.current()
      }
    }
    document.addEventListener('keydown', onKeyDown, { capture: true })
    return () => document.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [])

  // Closing hands focus back to where it was when the popover opened (a control in the panel, or
  // the page), unless the editor has already moved it somewhere else
  useLayoutEffect(() => {
    const opener = document.activeElement
    const root = ref.current
    return () => {
      const active = document.activeElement
      const stillOurs = !active || active === document.body || Boolean(root?.contains(active))
      if (!stillOurs) {
        return
      }
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) {
        opener.focus({ preventScroll: true })
      }
    }
    // Read once, when the popover opens
  }, [])

  // Focus the field the moment it can take focus; it may mount after the popover. After the
  // effect above, so that one sees where focus was before the popover took it
  useLayoutEffect(() => (ref.current ? focusFieldWhenReady(ref.current) : undefined), [])

  return (
    <div
      aria-label={label}
      className="pve-popover"
      onKeyDown={(event) => trapTab(event, ref.current)}
      ref={(node) => {
        ref.current = node
        if (elementRef) {
          elementRef.current = node
        }
      }}
      role="dialog"
      style={{
        left: position?.left ?? anchor.x,
        top: position?.top ?? anchor.y,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      {position?.nub ? (
        <i
          aria-hidden="true"
          className="pve-popover__nub"
          data-side={position.nub.side}
          style={{ left: position.nub.x }}
        />
      ) : null}
      <div className="pve-popover__header">
        <span className="pve-popover__title">{label}</span>
        <button aria-label={t('general:close')} className="pve-popover__close" onClick={onClose} type="button">
          <XIcon />
        </button>
      </div>
      <div className="pve-popover__body">
        <FieldsWithServerFallback
          fields={target.fields}
          parentPath={target.parentPath}
          parentSchemaPath={target.parentSchemaPath}
          permissions={permissions}
          readOnly={readOnly}
          renderSchemaPath={[entitySchemaPrefix, target.parentSchemaPath].filter(Boolean).join('.')}
        />
      </div>
      <div className="pve-popover__foot">
        <button className="pve-popover__done" onClick={onClose} type="button">
          {t('pluginVisualEditor:done')}
        </button>
      </div>
    </div>
  )
}
