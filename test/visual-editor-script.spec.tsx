/**
 * <VisualEditorScript />: the page script's tag in draft mode only, never with the kill
 * switch on. `next/headers` needs a request, so draftMode is stubbed.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const draft = vi.hoisted(() => ({ isEnabled: false }))
vi.mock('next/headers.js', () => ({ draftMode: async () => draft }))

import { VisualEditorScript } from '../src/react/VisualEditorScript'

const render = async (props: Parameters<typeof VisualEditorScript>[0] = {}) => {
  const element = await VisualEditorScript(props)
  return element ? renderToStaticMarkup(element) : ''
}

afterEach(() => {
  draft.isEnabled = false
  vi.unstubAllEnvs()
})

describe('VisualEditorScript', () => {
  it('renders nothing outside draft mode', async () => {
    expect(await render()).toBe('')
  })

  it('loads the plugin endpoint in draft mode', async () => {
    draft.isEnabled = true
    expect(await render()).toBe(
      '<script async="" id="strangetech-visual-editor" src="/api/visual-editor/sdk.js"></script>',
    )
  })

  it('passes debug, serverURL and another src through', async () => {
    draft.isEnabled = true
    const html = await render({ debug: true, serverURL: 'https://admin.example', src: '/cms/visual-editor/sdk.js' })
    expect(html).toContain('data-debug="true"')
    expect(html).toContain('data-server-url="https://admin.example"')
    expect(html).toContain('src="/cms/visual-editor/sdk.js"')
  })

  it('renders nothing with VISUAL_EDITOR=off, even in draft mode', async () => {
    draft.isEnabled = true
    vi.stubEnv('VISUAL_EDITOR', 'off')
    expect(await render()).toBe('')
  })
})
