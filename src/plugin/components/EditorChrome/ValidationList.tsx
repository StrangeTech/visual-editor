'use client'

import type { PveTranslate } from '../../hooks/usePveTranslation'
import type { ValidationIssue } from '../../utils/validationIssues'

import { issueText } from '../../utils/validationIssues'
import { Icon } from './Icon'

/**
 * The fields a failed save or publish left broken, each by section and field ("01 Hero ·
 * Headline") with Payload's message under it. One click jumps to the field. The rail shows it
 * under its head (outline on); the dock shows it in a panel above itself (outline off).
 */
export const ValidationList = ({
  issues,
  onJump,
  t,
}: {
  issues: ValidationIssue[]
  onJump: (issue: ValidationIssue) => void
  t: PveTranslate
}) => (
  <section
    aria-label={t('pluginVisualEditor:fieldsToFix')}
    className="pve-issues"
    data-pve-issues=""
  >
    <span className="pve-hint pve-issues__count" role="status">
      {issues.length === 1
        ? t('pluginVisualEditor:fieldsToFixOne')
        : t('pluginVisualEditor:fieldsToFixMany', { count: issues.length })}
    </span>
    <ul className="pve-issues__list">
      {issues.map((issue) => (
        <li key={issue.path}>
          <button
            aria-label={issueText(issue)}
            data-pve-issue={issue.path}
            onClick={() => onJump(issue)}
            type="button"
          >
            <span className="pve-issues__where">
              <b className="pve-num">{issue.section?.number ?? ''}</b>
              <span>
                {issue.section ? `${issue.section.label} · ` : ''}
                {issue.fieldLabel}
              </span>
              <Icon name="arrow-right" size={13} />
            </span>
            <small className="pve-issues__message">{issue.message}</small>
          </button>
        </li>
      ))}
    </ul>
  </section>
)
