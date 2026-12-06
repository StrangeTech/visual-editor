import type { PveRegion } from '../../core'
import type { ValidationIssue } from './validationIssues'

/**
 * A broken field from the list, opened as a click on the page would open it. A field the page
 * draws opens in place. One the page doesn't draw (an emptied heading may draw nothing) opens from
 * its section, which is selected. A field outside every section the page shows, or one its
 * section can't open, goes to the side form. `regions` are the page's regions for this document.
 */
export const jumpToIssue = ({
  editField,
  focusPanelField,
  issue,
  openPopover,
  regions,
  selectSection,
}: {
  editField: (path: string) => void
  focusPanelField: (path: string) => void
  issue: ValidationIssue
  openPopover: (target: { path: string; regionId: string; scope: string }) => boolean
  regions: PveRegion[]
  selectSection: (path: string) => void
}): void => {
  const drawn = regions.some(
    (region) =>
      region.kind === 'field' &&
      (region.path === issue.path || region.path.startsWith(`${issue.path}.`)),
  )
  if (drawn) {
    editField(issue.path)
    return
  }
  const section = issue.section
    ? regions.find((region) => region.kind === 'row' && region.path === issue.section!.path)
    : undefined
  if (section) {
    selectSection(section.path)
    if (openPopover({ path: issue.path, regionId: section.regionId, scope: section.scope })) {
      return
    }
  }
  focusPanelField(issue.path)
}
