'use client'

import type { IconName } from '../../../core'

import { ICONS } from '../../../core/icons'

/** One of the editor's icons, in currentColor. Decorative: the control around it carries the name. */
export const Icon = ({ name, size = 15 }: { name: IconName; size?: number }) => (
  <svg
    aria-hidden="true"
    className="pve-icon"
    fill="none"
    height={size}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth={1.75}
    viewBox="0 0 24 24"
    width={size}
  >
    {ICONS[name].map(([tag, attrs], index) => {
      const { 'stroke-width': strokeWidth, ...rest } = attrs
      const props = strokeWidth ? { ...rest, strokeWidth } : rest
      return tag === 'circle' ? (
        <circle key={index} {...props} />
      ) : tag === 'rect' ? (
        <rect key={index} {...props} />
      ) : (
        <path key={index} {...props} />
      )
    })}
  </svg>
)
