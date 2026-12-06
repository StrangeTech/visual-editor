/**
 * `check` reads drafts as the signed-in editor through a Local API request. Payload 3 makes
 * it with createLocalReq(options, payload), Payload 4 with createPayloadRequest({ payload, user }).
 */
import { describe, expect, it, vi } from 'vitest'

import { localRequest } from '../src/cli/check'

const payload = { config: {} }
const user = { id: 1 }

describe('localRequest', () => {
  it("uses Payload 3's createLocalReq", async () => {
    const createLocalReq = vi.fn(async () => 'request 3')
    expect(await localRequest({ createLocalReq }, payload, user)).toBe('request 3')
    expect(createLocalReq).toHaveBeenCalledWith({ user }, payload)
  })

  it("uses Payload 4's createPayloadRequest when createLocalReq is gone", async () => {
    const createPayloadRequest = vi.fn(async () => 'request 4')
    expect(await localRequest({ createPayloadRequest }, payload, user)).toBe('request 4')
    expect(createPayloadRequest).toHaveBeenCalledWith({ payload, user })
  })

  it('says so when the site has neither', async () => {
    await expect(localRequest({}, payload, user)).rejects.toThrow(
      'neither createLocalReq nor createPayloadRequest',
    )
  })
})
