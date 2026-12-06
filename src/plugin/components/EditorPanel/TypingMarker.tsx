'use client'

import type { RefObject } from 'react'

import { iconElement } from '../../../core/icons'
import { useLayoutEffect } from 'react'

import { fieldElementId } from '../../utils/formFocus'

/**
 * "Typing on the page" beside the panel's field while it is typed on the page, at the end of
 * its label row. Payload draws the field, so the marker goes into its wrapper by the field's id,
 * and follows it when Payload draws the field again. Renders nothing of its own.
 */
export const TypingMarker = ({
  label,
  path,
  root,
}: {
  label: string
  /** The field being typed on the page, or none. */
  path: null | string
  root: RefObject<HTMLElement | null>
}) => {
  useLayoutEffect(() => {
    const panel = root.current
    if (!path || !panel) {
      return
    }
    const doc = panel.ownerDocument
    let marker: HTMLElement | null = null
    const attach = (): void => {
      const field = panel.querySelector(
        `[data-pve-panel-fields] [id="${CSS.escape(fieldElementId(path))}"]`,
      )
      const wrapper = field?.closest<HTMLElement>('.field-type') ?? null
      if (!wrapper) {
        marker?.remove()
        marker = null
        return
      }
      if (marker?.parentElement === wrapper) {
        return
      }
      marker?.remove()
      marker = doc.createElement('span')
      marker.className = 'pve-typing-on-page'
      marker.setAttribute('data-pve-typing-on-page', path)
      marker.append(iconElement(doc, 'edit', 14), label)
      wrapper.prepend(marker)
    }
    attach()
    const observer = new MutationObserver(attach)
    observer.observe(panel, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      marker?.remove()
    }
  }, [label, path, root])

  return null
}
