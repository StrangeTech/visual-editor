'use client'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { FrameBox } from '../VisualEditorController/useFrameLayout'
import type { PageLoadState } from './usePageLoad'

/**
 * The page frame while the page isn't there: a quiet stand-in while it loads, and if it never
 * connects, "The page didn't load." with Try again and the standard edit view. The panel works from
 * the form throughout, so the page's settings and sections stay editable either way.
 */
export const FrameState = ({
  box,
  editViewURL,
  onRetry,
  state,
  t,
}: {
  box: FrameBox | null
  editViewURL: string
  onRetry: () => void
  state: PageLoadState
  t: PveTranslate
}) => {
  if (!state || !box) {
    return null
  }
  const place = { height: box.height, left: box.left, top: box.top, width: box.width }
  if (state === 'loading') {
    return (
      <div aria-busy="true" className="pve-frame-state" data-pve-frame-state="loading" role="status" style={place}>
        <span className="pve-visually-hidden">{t('pluginVisualEditor:loadingPage')}</span>
        <div aria-hidden="true" className="pve-frame-state__sketch">
          <i className="pve-frame-state__bar pve-frame-state__bar--nav" />
          <i className="pve-frame-state__bar pve-frame-state__bar--label" />
          <i className="pve-frame-state__bar pve-frame-state__bar--heading" />
          <i className="pve-frame-state__bar pve-frame-state__bar--heading pve-frame-state__bar--short" />
          <i className="pve-frame-state__bar pve-frame-state__bar--line" />
          <i className="pve-frame-state__bar pve-frame-state__bar--line pve-frame-state__bar--short" />
          <i className="pve-frame-state__bar pve-frame-state__bar--button" />
        </div>
      </div>
    )
  }
  return (
    <div className="pve-frame-state pve-frame-state--error" data-pve-frame-state="error" style={place}>
      <div className="pve-frame-state__card" role="alert">
        <p className="pve-frame-state__title">{t('pluginVisualEditor:pageDidNotLoad')}</p>
        <div className="pve-frame-state__actions">
          <button className="pve-frame-state__retry" onClick={onRetry} type="button">
            {t('pluginVisualEditor:tryAgain')}
          </button>
          <a className="pve-frame-state__link" href={editViewURL}>
            {t('pluginVisualEditor:openStandardEditView')}
          </a>
        </div>
      </div>
    </div>
  )
}
