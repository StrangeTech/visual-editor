'use client'

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

import { useEffect, useRef, useState } from 'react'

import type { PveRowAnchor } from '../../../core'

import { computeDropGap } from '../../../core/overlay/dnd'
import { useLatestCallback } from '../../hooks/useLatestCallback'
import {
  anchorForGap,
  lineGap,
  pageDropPlaces,
  placeForGap,
  stepPlace,
} from '../../utils/sectionMove'

/** Pointer travel before a press on an entry becomes a drag, so a click stays a click. */
const DRAG_DISTANCE = 4

type Move = { from: number; id: string; to: number; via: 'keyboard' | 'pointer' }

/** A section on its way somewhere: its place now and where it lands, among the form's rows. */
export type ShownMove = { from: number; to: number }

/**
 * Moving a section from the panel's list: a drag on an entry, or by keyboard (Space picks the
 * focused entry up, the arrows move it, Space drops it, Escape puts it back). Either way the page
 * draws the same drop line, and a drag the page reports shows here.
 */
export const useSectionMove = ({
  canMove,
  ids,
  onMove,
  onShowDrop,
  pageDrop,
}: {
  /** The section at this place may move. */
  canMove: (index: number) => boolean
  /** The form's rows, by id, in order. */
  ids: string[]
  onMove: (from: number, to: number) => void
  /** The page draws its drop line next to this row (null: none). */
  onShowDrop: (anchor: null | PveRowAnchor) => void
  /** What the page reports of a drag on it. Untrusted. */
  pageDrop: unknown
}) => {
  const [move, setMoveState] = useState<null | Move>(null)
  // The section a keyboard move dropped, to keep focus on when the list redraws in its new order
  const refocus = useRef<null | string>(null)
  const moveRef = useRef<null | Move>(null)
  const setMove = (next: null | Move): void => {
    moveRef.current = next
    setMoveState(next)
    if (next) {
      refocus.current = null
    }
  }
  const idsRef = useRef(ids)
  idsRef.current = ids
  const listRef = useRef<HTMLOListElement>(null)
  // A drop or a key that started a move: the click that follows it opens nothing
  const quietClick = useRef(false)
  const quietNextClick = (): void => {
    quietClick.current = true
    setTimeout(() => {
      quietClick.current = false
    })
  }
  // Space picked a section up or dropped it: its keyup must not press the entry as well
  const spaceHeld = useRef(false)
  const runMove = useLatestCallback(onMove)

  // The form's rows can change under a move (a row added by another hand): follow the section by id
  const from = move ? ids.indexOf(move.id) : -1
  const local: null | ShownMove =
    move && from >= 0 ? { from, to: Math.min(move.to, ids.length - 1) } : null
  const shown = local ?? (move ? null : pageDropPlaces(ids, pageDrop))

  // The page follows the panel's own move, with its line at the same gap
  const anchor = local ? anchorForGap(ids, lineGap(local.from, local.to)) : null
  const anchorKey = anchor ? `${anchor.rowId}|${anchor.side}` : ''
  const showDrop = useLatestCallback(onShowDrop)
  const sent = useRef('')
  useEffect(() => {
    if (sent.current === anchorKey) {
      return
    }
    sent.current = anchorKey
    showDrop(anchor)
    // The key stands for the anchor
  }, [anchorKey])
  // The page lets go of the line when the list goes
  useEffect(
    () => () => {
      if (sent.current) {
        showDrop(null)
      }
    },
    [showDrop],
  )

  const drop = (): void => {
    const current = moveRef.current
    setMove(null)
    if (!current) {
      return
    }
    const at = idsRef.current.indexOf(current.id)
    // Where it shows: rows can leave the form during a move
    const to = Math.min(current.to, idsRef.current.length - 1)
    if (at >= 0 && to !== at) {
      if (current.via === 'keyboard') {
        refocus.current = current.id
      }
      runMove(at, to)
    }
  }

  // After a keyboard drop the entry keeps focus in its new place, even if the browser dropped it
  // while the list was reordered
  const order = ids.join('|')
  useEffect(() => {
    const id = refocus.current
    const list = listRef.current
    if (!id || !list) {
      return
    }
    const index = idsRef.current.indexOf(id)
    const button = list.children[index]?.querySelector<HTMLElement>('[data-pve-panel-entry]')
    if (!button) {
      return
    }
    refocus.current = null
    if (document.activeElement !== button) {
      button.focus()
    }
  }, [order])

  const onKeyDown = (index: number, event: ReactKeyboardEvent<HTMLElement>): void => {
    const current = moveRef.current
    if (current?.via === 'keyboard') {
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
          event.preventDefault()
          setMove({
            ...current,
            to: stepPlace(current.to, event.key === 'ArrowUp' ? -1 : 1, idsRef.current.length),
          })
          return
        case ' ':
          event.preventDefault()
          if (!event.repeat) {
            spaceHeld.current = true
            drop()
          }
          return
        case 'Enter':
          // Kept from opening the section mid-move
          event.preventDefault()
          return
        case 'Escape':
          event.preventDefault()
          event.stopPropagation()
          setMove(null)
          return
        case 'Tab':
          setMove(null)
          return
      }
      return
    }
    // A held Space repeats: only a fresh press picks a section up, so the drop's key never does
    if (
      event.key === ' ' &&
      !event.repeat &&
      !current &&
      idsRef.current.length > 1 &&
      canMove(index)
    ) {
      event.preventDefault()
      spaceHeld.current = true
      setMove({ from: index, id: idsRef.current[index]!, to: index, via: 'keyboard' })
    }
  }

  // A button acts on Space's keyup: the key that picked a section up or dropped it does nothing more
  const onKeyUp = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (event.key === ' ' && spaceHeld.current) {
      spaceHeld.current = false
      event.preventDefault()
      // Where preventing the keyup doesn't stop the press, the click it makes is swallowed
      quietNextClick()
    }
  }

  const onBlur = (): void => {
    if (moveRef.current?.via === 'keyboard') {
      setMove(null)
    }
  }

  // A drag still held when the list goes (a section opened from the page) ends with it, moving nothing
  const stopDrag = useRef<null | (() => void)>(null)
  useEffect(() => () => stopDrag.current?.(), [])

  const onPointerDown = (index: number, event: ReactPointerEvent<HTMLElement>): void => {
    const id = idsRef.current[index]
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      moveRef.current ||
      !id ||
      idsRef.current.length < 2 ||
      !canMove(index)
    ) {
      return
    }
    const button = event.currentTarget
    const pointerId = event.pointerId
    const start = { x: event.clientX, y: event.clientY }
    let active = false

    const finish = (): void => {
      stopDrag.current = null
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerCancel, true)
      window.removeEventListener('keydown', onEscape, true)
      if (button.hasPointerCapture?.(pointerId)) {
        button.releasePointerCapture(pointerId)
      }
    }
    const onPointerMove = (moved: PointerEvent): void => {
      if (moved.pointerId !== pointerId) {
        return
      }
      if (!active) {
        if (Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < DRAG_DISTANCE) {
          return
        }
        active = true
        // Moves keep coming here when the pointer crosses the page's frame
        button.setPointerCapture?.(pointerId)
      }
      moved.preventDefault()
      const at = idsRef.current.indexOf(id)
      const entries = [
        ...(listRef.current?.querySelectorAll<HTMLElement>('[data-pve-panel-entry]') ?? []),
      ]
      if (at < 0 || entries.length !== idsRef.current.length) {
        return
      }
      const rects = entries.map((entry) => entry.getBoundingClientRect())
      const gap = computeDropGap(rects, { x: moved.clientX, y: moved.clientY }, 'vertical')
      setMove({ from: at, id, to: placeForGap(at, gap), via: 'pointer' })
    }
    const onPointerUp = (up: PointerEvent): void => {
      if (up.pointerId !== pointerId) {
        return
      }
      finish()
      if (active) {
        quietNextClick()
        drop()
      }
    }
    const onPointerCancel = (): void => {
      finish()
      setMove(null)
    }
    const onEscape = (key: KeyboardEvent): void => {
      if (key.key === 'Escape' && active) {
        key.preventDefault()
        key.stopPropagation()
        finish()
        quietNextClick()
        setMove(null)
      }
    }
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerCancel, true)
    window.addEventListener('keydown', onEscape, true)
    stopDrag.current = finish
  }

  return {
    listRef,
    /** The section moving here or on the page, if any. */
    shown,
    /** True for a click that ends a drag or follows the Space that moved: it opens nothing. */
    swallowClick: (): boolean => quietClick.current,
    entryHandlers: (index: number) => ({
      onBlur,
      onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => onKeyDown(index, event),
      onKeyUp,
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => onPointerDown(index, event),
    }),
  }
}
