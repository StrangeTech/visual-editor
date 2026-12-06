'use client'

import type { ReactNode } from 'react'

import type { IconName } from '../../../core'
import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { FrameBox } from '../VisualEditorController/useFrameLayout'

import { Popup } from '../../internal/payload-internals'
import { Icon } from './Icon'

/** Back to where the document lives ("Pages", the list), first in the bar. */
export const BackLink = ({ href, label }: { href: string; label: string }) => (
  <a className="pve-bar__exit" href={href}>
    <Icon name="back" size={16} />
    {label}
  </a>
)

/** The page's title, on one line; a long one ends in an ellipsis and shows in full on hover. */
export const PageTitle = ({ title }: { title: string }) => (
  <span className="pve-bar__title" title={title}>
    {title}
  </span>
)

/** Undo and Redo for section operations; typing is undone in its own field. */
export const HistoryButtons = ({
  canRedo,
  canUndo,
  onRedo,
  onUndo,
  t,
}: {
  canRedo: boolean
  canUndo: boolean
  onRedo: () => void
  onUndo: () => void
  t: PveTranslate
}) => (
  <>
    <button
      aria-label={t('pluginVisualEditor:undo')}
      className="pve-bar__history pve-bar__undo"
      disabled={!canUndo}
      onClick={onUndo}
      title={t('pluginVisualEditor:undo')}
      type="button"
    >
      <Icon name="undo" size={17} />
    </button>
    <button
      aria-label={t('pluginVisualEditor:redo')}
      className="pve-bar__history pve-bar__redo"
      disabled={!canRedo}
      onClick={onRedo}
      title={t('pluginVisualEditor:redo')}
      type="button"
    >
      <Icon name="redo" size={17} />
    </button>
  </>
)

/** "More", last in the bar: the ways to the standard edit view, Versions and the language. */
export const MoreMenu = ({ children, t }: { children: ReactNode; t: PveTranslate }) => (
  <Popup
    button={
      <>
        <Icon name="more" size={17} />
        <span className="pve-visually-hidden">{t('pluginVisualEditor:more')}</span>
      </>
    }
    buttonClassName="pve-bar__more-button"
    className="pve-bar__more"
    horizontalAlign="right"
    noBackground
    size="fit-content"
  >
    <div className="pve-more-menu">{children}</div>
  </Popup>
)

/** One way out of the More menu. A plain link, so leaving releases the page's lock as before. */
export const MoreLink = ({ href, icon, label }: { href: string; icon: IconName; label: string }) => (
  <a className="pve-more-menu__item" href={href}>
    <Icon name={icon} size={16} />
    {label}
  </a>
)

/** "Phone · 393 × 852" over a preview narrower than its pane. */
export const FrameLabel = ({ box, text }: { box: FrameBox | null; text: string }) =>
  box && text && box.scale >= 0.999 && box.width < box.pane.right - box.pane.left - 1 ? (
    <span className="pve-frame-label" style={{ left: box.left, top: box.top - 20 }}>
      {text}
    </span>
  ) : null
