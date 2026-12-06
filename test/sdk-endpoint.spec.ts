/**
 * The plugin serves the page script at /api/visual-editor/sdk.js. In the workspace the
 * script isn't built, so it answers 404; test/package.spec.ts checks the built bundle.
 */
import type { Config, Endpoint } from 'payload'

import { describe, expect, it } from 'vitest'

import { SDK_ENDPOINT_PATH, visualEditor } from '../src/plugin'

const base = { collections: [], endpoints: [{ handler: () => new Response('mine'), method: 'get', path: '/mine' }] } as unknown as Config

describe('the page script endpoint', () => {
  it('is added after the site\'s own endpoints', () => {
    const endpoints = visualEditor()(base).endpoints as Endpoint[]
    expect(endpoints.map((e) => `${e.method} ${e.path}`)).toEqual(['get /mine', `get ${SDK_ENDPOINT_PATH}`])
  })

  it('answers 404 from source, where the script is not built', async () => {
    const endpoint = (visualEditor()(base).endpoints as Endpoint[]).find((e) => e.path === SDK_ENDPOINT_PATH)!
    const response = await endpoint.handler({} as never)
    expect(response.status).toBe(404)
  })

  it('is not added with the kill switch on', () => {
    expect(visualEditor({ enabled: false })(base).endpoints).toHaveLength(1)
  })
})
