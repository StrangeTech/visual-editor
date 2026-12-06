import type { ReactNode } from 'react'

import { draftMode } from 'next/headers.js'

import { pveAttr } from '../core/attrs'
import { BLOCKS_ATTR } from '../core/auto/attrs'
import { visualEditorOff } from '../killSwitch'

export type EditableBlocksProps = {
  /** The site's blocks, one element per block, as its RenderBlocks draws them. */
  children: ReactNode
  /** The document's collection. Default `pages`. */
  collection?: string
  /** The document the blocks belong to; only its `id` is read. */
  doc: null | undefined | { id?: null | number | string }
  /** The blocks field's path, as Payload names it: `layout`. */
  path: string
}

/**
 * Lets the visual editor work on a site's sections with no markup written by hand. A server
 * component that wraps the site's own `<RenderBlocks>`: in draft mode with the editor on, it
 * renders a `display: contents` element carrying the page's scope and the blocks field's container
 * mark, and the page script marks each element child as that field's row, in order. Public pages
 * get the children exactly as they were. `VISUAL_EDITOR=off` turns it off.
 */
export async function EditableBlocks({
  children,
  collection = 'pages',
  doc,
  path,
}: EditableBlocksProps) {
  const id = doc?.id
  if (visualEditorOff({}) || id === null || id === undefined || id === '') {
    return <>{children}</>
  }
  const { isEnabled } = await draftMode()
  if (!isEnabled) {
    return <>{children}</>
  }
  return (
    <div
      {...pveAttr.scope({ collection, id })}
      {...pveAttr.container(path)}
      {...{ [BLOCKS_ATTR]: path }}
      style={{ display: 'contents' }}
    >
      {children}
    </div>
  )
}
