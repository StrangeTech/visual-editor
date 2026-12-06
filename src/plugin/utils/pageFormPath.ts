/**
 * A section path the page sent, as the form numbers it. The page and the form can number
 * sections differently (a section the page doesn't draw, a move the page hasn't rescanned yet), so
 * the page's section is found by its row id among the form's rows. A row the form no longer has (a
 * remove or a move the page hasn't caught up with) is null: the page's own path would name another
 * section there. The page's path stands only where no row id ties them (no outline entry, no id).
 */
export const pageToFormPath = ({
  pagePath,
  rows,
  sections,
  sectionsPath,
}: {
  pagePath: string
  rows: undefined | { id?: string }[]
  sections: undefined | { path: string; rowId?: null | string }[]
  sectionsPath: null | string
}): null | string => {
  const section = sections?.find((candidate) => candidate.path === pagePath)
  if (!section?.rowId || !rows || !sectionsPath) {
    return pagePath
  }
  const index = rows.findIndex((row) => row.id === section.rowId)
  return index >= 0 ? `${sectionsPath}.${index}` : null
}
