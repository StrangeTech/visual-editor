import type { RefObject } from 'react'

import { useCallback, useEffect, useRef, useState } from 'react'

/** Where the page sits in the admin, and at what scale. Admin viewport pixels. */
export type FrameBox = {
  /** The page's own layout size: the preview size's width, and the height it is given. */
  device: { height: number; width: number }
  /** The visible page area: the frame clipped to its pane. */
  height: number
  left: number
  /** The pane the frame sits in. */
  pane: { left: number; right: number; top: number }
  scale: number
  top: number
  width: number
}

const sameBox = (a: FrameBox | null, b: FrameBox | null): boolean =>
  a !== null &&
  b !== null &&
  Math.abs(a.left - b.left) < 0.5 &&
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5 &&
  Math.abs(a.scale - b.scale) < 0.0005 &&
  a.device.width === b.device.width &&
  a.device.height === b.device.height &&
  Math.abs(a.pane.left - b.pane.left) < 0.5 &&
  Math.abs(a.pane.right - b.pane.right) < 0.5

type PaneGeometry = { height: number; left: number; top: number; width: number }

const innerPane = (pane: HTMLElement): PaneGeometry => {
  const rect = pane.getBoundingClientRect()
  const style = getComputedStyle(pane)
  const left = rect.left + parseFloat(style.paddingLeft)
  const top = rect.top + parseFloat(style.paddingTop)
  return {
    height: Math.max(0, rect.bottom - top - parseFloat(style.paddingBottom)),
    left,
    top,
    width: Math.max(0, rect.right - left - parseFloat(style.paddingRight)),
  }
}

/** The kit fits a wide preview size to its pane by scale, never up; the same sum the kit's useFitPreview does. */
const fitScale = (paneWidth: number, deviceWidth: number): number =>
  deviceWidth > 0 ? Math.min(1, paneWidth / deviceWidth) : 1

/**
 * The full-screen view's page frame: tracks where the page sits and at what scale, and fills the
 * pane's height with the page (Payload sizes it to the preview size's height). The panel beside it
 * is always open, so the page never moves sideways.
 */
export const useFrameLayout = ({
  enabled,
  iframeRef,
  loadedURL,
  shell,
}: {
  enabled: boolean
  iframeRef: RefObject<HTMLIFrameElement | null>
  /** The preview's address: the frame exists once it has loaded one. */
  loadedURL: null | string | undefined
  /** In the full-screen view the frame fills its pane's height; the edit view leaves Payload's sizing alone. */
  shell: boolean
}) => {
  const [box, setBox] = useState<FrameBox | null>(null)
  const boxRef = useRef<FrameBox | null>(null)
  const frame = useRef<null | number>(null)

  const elements = useCallback(() => {
    const iframe = iframeRef.current
    const windowEl = iframe?.closest<HTMLElement>('.live-preview-window') ?? null
    const pane = iframe?.closest<HTMLElement>('.live-preview-window__main') ?? null
    return { iframe, pane, windowEl }
  }, [iframeRef])

  /** Writes the frame's height: the pane's height in page pixels. */
  const fitHeight = useCallback((): void => {
    const { iframe, pane, windowEl } = elements()
    if (!shell || !iframe || !pane || !windowEl) {
      return
    }
    const inner = innerPane(pane)
    const scale = fitScale(inner.width, iframe.offsetWidth)
    // Narrower than its pane (tablet, phone): centred, with its size written above it
    windowEl.toggleAttribute('data-pve-narrow', iframe.offsetWidth < inner.width - 1)
    const height = Math.round(inner.height / scale)
    if (windowEl.style.getPropertyValue('--pve-frame-h') !== `${height}px`) {
      windowEl.style.setProperty('--pve-frame-h', `${height}px`)
    }
  }, [elements, shell])

  const measure = useCallback((): void => {
    const { iframe, pane } = elements()
    if (!iframe || !iframe.offsetWidth) {
      return
    }
    fitHeight()
    const rect = iframe.getBoundingClientRect()
    const paneRect = pane?.getBoundingClientRect()
    const clipBottom = Math.min(rect.bottom, paneRect?.bottom ?? rect.bottom, window.innerHeight)
    const next: FrameBox = {
      device: { height: iframe.offsetHeight, width: iframe.offsetWidth },
      height: Math.max(0, clipBottom - rect.top),
      left: rect.left,
      pane: {
        left: paneRect?.left ?? rect.left,
        right: paneRect?.right ?? rect.right,
        top: paneRect?.top ?? rect.top,
      },
      scale: rect.width / iframe.offsetWidth,
      top: rect.top,
      width: rect.width,
    }
    if (!sameBox(boxRef.current, next)) {
      boxRef.current = next
      setBox(next)
    }
  }, [elements, fitHeight])

  const scheduleMeasure = useCallback((): void => {
    if (frame.current !== null) {
      return
    }
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      measure()
    })
  }, [measure])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const { iframe, pane, windowEl } = elements()
    if (!iframe) {
      return
    }
    measure()
    const resize = new ResizeObserver(scheduleMeasure)
    resize.observe(iframe)
    if (pane) {
      resize.observe(pane)
    }
    // The kit writes the preview's scale onto the window's style
    const mutations = new MutationObserver(scheduleMeasure)
    if (windowEl) {
      mutations.observe(windowEl, { attributeFilter: ['style', 'data-kit-fit'], attributes: true })
    }
    window.addEventListener('resize', scheduleMeasure)
    // Anything in the admin that scrolls can carry the frame with it
    document.addEventListener('scroll', scheduleMeasure, { capture: true, passive: true })
    return () => {
      resize.disconnect()
      mutations.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
      document.removeEventListener('scroll', scheduleMeasure, { capture: true })
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        frame.current = null
      }
    }
  }, [elements, enabled, loadedURL, measure, scheduleMeasure])

  return { box, measure }
}
