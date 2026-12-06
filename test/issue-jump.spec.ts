import { describe, expect, it, vi } from 'vitest'

import type { PveRegion } from '../src/core'
import type { ValidationIssue } from '../src/plugin/utils/validationIssues'

import { jumpToIssue } from '../src/plugin/utils/issueJump'

/**
 * One click on a listed field opens it. A drawn field opens as a click on the page
 * does; an undrawn field opens from its section; a field outside the sections, or one its section
 * can't open, goes to the side form.
 */

const scope = 'collection:pages:1'
const region = (fields: Partial<PveRegion>): PveRegion =>
  ({ blockType: 'hero', regionId: 'r', scope, ...fields }) as PveRegion

const heroRow = region({ kind: 'row', path: 'layout.0', regionId: 'row-0' })
const heroHeading = region({ kind: 'field', path: 'layout.0.heading', regionId: 'field-0' })

const issue = (path: string, sectionPath: null | string): ValidationIssue => ({
  fieldLabel: 'Field',
  message: 'This field is required.',
  path,
  section: sectionPath ? { label: 'Hero', number: '01', path: sectionPath } : null,
})

const actions = (opens = true) => ({
  editField: vi.fn(),
  focusPanelField: vi.fn(),
  openPopover: vi.fn(() => opens),
  selectSection: vi.fn(),
})

describe('jumping to a listed field', () => {
  it('opens a field the page draws as a click on it would', () => {
    const act = actions()
    jumpToIssue({
      ...act,
      issue: issue('layout.0.heading', 'layout.0'),
      regions: [heroRow, heroHeading],
    })
    expect(act.editField).toHaveBeenCalledWith('layout.0.heading')
    expect(act.openPopover).not.toHaveBeenCalled()
    expect(act.focusPanelField).not.toHaveBeenCalled()
  })

  it('opens a field the page does not draw from its section, which is selected', () => {
    const act = actions()
    jumpToIssue({
      ...act,
      issue: issue('layout.0.ground', 'layout.0'),
      regions: [heroRow, heroHeading],
    })
    expect(act.selectSection).toHaveBeenCalledWith('layout.0')
    expect(act.openPopover).toHaveBeenCalledWith({
      path: 'layout.0.ground',
      regionId: 'row-0',
      scope,
    })
    expect(act.editField).not.toHaveBeenCalled()
    expect(act.focusPanelField).not.toHaveBeenCalled()
  })

  it('goes to the side form when the section cannot open the field', () => {
    const act = actions(false)
    jumpToIssue({ ...act, issue: issue('layout.0.ghost', 'layout.0'), regions: [heroRow] })
    expect(act.openPopover).toHaveBeenCalledTimes(1)
    expect(act.focusPanelField).toHaveBeenCalledWith('layout.0.ghost')
  })

  it('goes to the side form for a field outside the sections', () => {
    const act = actions()
    jumpToIssue({ ...act, issue: issue('title', null), regions: [heroRow, heroHeading] })
    expect(act.focusPanelField).toHaveBeenCalledWith('title')
    expect(act.openPopover).not.toHaveBeenCalled()
    expect(act.selectSection).not.toHaveBeenCalled()
  })

  it('goes to the side form for a section the page does not draw', () => {
    const act = actions()
    jumpToIssue({
      ...act,
      issue: issue('layout.3.image', 'layout.3'),
      regions: [heroRow, heroHeading],
    })
    expect(act.focusPanelField).toHaveBeenCalledWith('layout.3.image')
    expect(act.openPopover).not.toHaveBeenCalled()
    expect(act.selectSection).not.toHaveBeenCalled()
  })
})
