/**
 * Payload 4 removed reduceFieldsToValues from payload/shared for getDataFromFormState. The
 * admin's automatic-markup values use whichever the site's Payload has; this file stands in for
 * Payload 4's payload/shared (auto-values.spec.ts runs against the installed 3.x).
 */
import { describe, expect, it, vi } from 'vitest'

const getDataFromFormState = vi.fn(() => ({ title: 'From Payload 4' }))

vi.mock('payload/shared', () => ({ getDataFromFormState }))

const { autoValuesFromForm } = await import('../src/plugin/utils/autoValues')

describe('autoValuesFromForm on Payload 4', () => {
  it("reads the form through getDataFromFormState when reduceFieldsToValues isn't there", () => {
    const form = { title: { initialValue: 'From Payload 4', valid: true, value: 'From Payload 4' } }
    const values = autoValuesFromForm({ fields: [{ name: 'title', type: 'text' }], form })
    expect(getDataFromFormState).toHaveBeenCalledWith(form, true)
    expect(values.texts.map((entry) => entry.text)).toEqual(['From Payload 4'])
  })
})
