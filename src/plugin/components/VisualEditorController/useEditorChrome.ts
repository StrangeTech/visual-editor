import type {
  PveChrome,
  PveMessagePayloads,
  PveMessageType,
  PveOutline,
  PveRowAnchor,
  PveSectionAction,
} from '../../../core'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { FrameBox } from './useFrameLayout'

type Send = <T extends PveMessageType>(type: T, payload: PveMessagePayloads[T]) => void

const isOutline = (value: unknown): value is PveOutline =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as PveOutline).sections) &&
  typeof (value as PveOutline).viewport === 'object'

/**
 * The admin half of the panel's view of the page: what the page reports (its sections, the
 * selection, the field under edit), what the admin tells the page about its view of it (scale,
 * where section actions live), and the commands the panel sends. Nothing covers the page in the
 * full-screen view any more, so the page keeps no space clear under it.
 */
export const useEditorChrome = ({
  box,
  connected,
  inShell,
  send,
}: {
  box: FrameBox | null
  connected: boolean
  inShell: boolean
  send: Send
}) => {
  const [outline, setOutline] = useState<null | PveOutline>(null)
  const latestOutline = useRef<null | PveOutline>(null)

  const chrome = useMemo<PveChrome>(
    () => ({
      actionsOnPage: !inShell,
      bottomInset: 0,
      scale: box?.scale ?? 1,
    }),
    [box?.scale, inShell],
  )
  const chromeRef = useRef(chrome)
  chromeRef.current = chrome

  useEffect(() => {
    if (connected) {
      send('chrome', chrome)
    }
  }, [chrome, connected, send])

  useEffect(() => {
    if (!connected) {
      setOutline(null)
    }
  }, [connected])

  const onOutline = useCallback((payload: unknown): void => {
    if (isOutline(payload)) {
      latestOutline.current = payload
      setOutline(payload)
    }
  }, [])

  const selectSection = useCallback((path: string) => send('select-section', { path }), [send])
  const sectionAction = useCallback(
    (path: string, action: PveSectionAction, toIndex?: number) =>
      send('section-action', { action, path, toIndex }),
    [send],
  )
  const editField = useCallback((path: string) => send('edit-field', { path }), [send])
  const showGap = useCallback((after: null | string) => send('show-gap', { after }), [send])
  const showDrop = useCallback(
    (anchor: null | PveRowAnchor) => send('show-drop', { anchor }),
    [send],
  )

  return {
    /** The chrome to put in each hello, read when the session starts. */
    currentChrome: () => chromeRef.current,
    editField,
    /** The page's last report as it arrived, drawn or not: for a message that comes after it. */
    latestOutline: () => latestOutline.current,
    onOutline,
    outline,
    sectionAction,
    selectSection,
    showDrop,
    showGap,
  }
}
