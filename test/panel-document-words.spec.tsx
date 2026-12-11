// @vitest-environment jsdom
import { t as translate } from '@payloadcms/translations'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PveTranslate } from '../src/plugin/hooks/usePveTranslation'

import { EditorPanel } from '../src/plugin/components/EditorPanel'
import { usePanelLevel } from '../src/plugin/components/EditorPanel/usePanelLevel'
import { withPluginTranslations } from '../src/plugin/translations'
import { documentWords } from '../src/plugin/utils/documentWords'

/**
 * The panel names the document it edits: a post is never a "Page", and a document whose collection
 * has no blocks field has no sections to list, not zero of them.
 */

const form: Record<string, { rows?: { blockType: string; id: string }[]; value?: unknown }> = {}

vi.mock('../src/plugin/internal/payload-internals', () => ({
  FieldPathContext: ({ children }: { children: unknown }) => children,
  Popup: () => null,
  RenderFields: () => null,
  ShimmerEffect: () => null,
  useFormFields: (selector: (state: [typeof form]) => unknown) => selector([form]),
  useServerFunctions: () => ({ _internal_renderField: async () => ({}) }),
  useTranslation: () => ({ t: (key: string) => key }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { translations } = withPluginTranslations({
  supportedLanguages: { de: {}, en: {}, pl: {} } as never,
})
const tIn = (language: string) =>
  ((key, vars) =>
    translate({
      key,
      translations: (translations as Record<string, never>)[language]!,
      vars,
    })) as PveTranslate

const wordsFor = (
  slug: string,
  label: unknown,
  { hasSections = true, language = 'en' }: { hasSections?: boolean; language?: string } = {},
) =>
  documentWords({
    hasSections,
    i18n: { fallbackLanguage: 'en', language },
    label,
    slug,
    t: tIn(language),
  })

describe('what the panel calls the document', () => {
  it('keeps the words for pages, whatever their label and language', () => {
    const page = { name: 'Page', panel: 'Page and its sections', settings: 'Page settings' }
    expect(wordsFor('pages', 'Page')).toEqual(page)
    expect(wordsFor('pages', { en: 'Web page', pl: 'Strona' }, { language: 'pl' })).toEqual(page)
  })

  it("is the collection's singular label, or the global's label", () => {
    expect(wordsFor('posts', 'Post')).toEqual({
      name: 'Post',
      panel: 'Post and its sections',
      settings: 'Post settings',
    })
    expect(wordsFor('posts', 'Post', { hasSections: false }).panel).toBe('Post')
    expect(wordsFor('footer', 'Footer', { hasSections: false }).settings).toBe('Footer settings')
  })

  it("is in the admin's language, then the fallback's, then the first there is", () => {
    const label = { de: 'Beitrag', en: 'Post', pl: 'Wpis' }
    expect(wordsFor('posts', label, { language: 'pl' })).toEqual({
      name: 'Wpis',
      panel: 'Wpis i bloki',
      settings: 'Ustawienia: Wpis',
    })
    expect(wordsFor('posts', { de: 'Beitrag', en: 'Post' }, { language: 'pl' }).name).toBe('Post')
    expect(wordsFor('posts', { de: 'Beitrag' }, { language: 'pl' }).name).toBe('Beitrag')
  })

  it('is the slug when the label has no words', () => {
    expect(wordsFor('posts', undefined).settings).toBe('posts settings')
  })
})

describe('the panel on a document', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('CSS', { escape: (value: string) => value })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  const Host = ({ sectionsPath, slug }: { sectionsPath: null | string; slug: string }) => {
    const panel = usePanelLevel({ getFields: () => form, sectionsPath })
    return (
      <EditorPanel
        blockLabels={{}}
        blocksMap={{}}
        canEdit
        docWords={wordsFor(slug, slug === 'pages' ? 'Page' : 'Post', {
          hasSections: sectionsPath !== null,
        })}
        entitySchemaPrefix={`collection.${slug}`}
        fieldPermissions={undefined}
        gap={null}
        getFields={() => form}
        issues={null}
        onAddFirst={sectionsPath ? () => {} : null}
        onGapHover={() => {}}
        onMoveSection={() => {}}
        onOpenSection={() => {}}
        onPaste={() => {}}
        onSectionAction={() => {}}
        onShowDrop={() => {}}
        opsFor={() => null}
        outline={null}
        pageDrop={null}
        panel={panel}
        pasteLabel={null}
        schemaFields={[]}
        schemaRoot={slug}
        sectionsPath={sectionsPath}
        selected={null}
        settingsFields={[]}
        settingsSummary=""
        t={tIn('en')}
        title="Hello"
      />
    )
  }
  const render = (slug: string, sectionsPath: null | string) =>
    act(() => root.render(<Host sectionsPath={sectionsPath} slug={slug} />))
  const openSettings = () =>
    act(() => container.querySelector<HTMLElement>('[data-pve-panel-settings]')!.click())
  const text = (selector: string) => container.querySelector(selector)?.textContent

  it('names a post, and lists no sections when its collection has no blocks field', () => {
    render('posts', null)
    expect(text('[data-pve-panel-settings]')).toBe('Post settings')
    expect(container.querySelector('aside')!.getAttribute('aria-label')).toBe('Post')
    expect(container.textContent).not.toMatch(/page|section/i)
    expect(container.querySelector('ol')).toBeNull()
    openSettings()
    expect(text('[data-pve-panel-title]')).toBe('Post settings')
    expect(text('[data-pve-panel-back]')).toBe('Post')
  })

  it('keeps the list for a post whose blocks field is empty', () => {
    render('posts', 'layout')
    expect(text('.pve-panel__group-label')).toBe('Sections0')
    expect(text('[data-pve-panel-empty] p')).toBe('No sections yet.')
    expect(container.querySelector('[data-pve-panel-add]')).not.toBeNull()
  })

  it('says what it always has for a page', () => {
    render('pages', 'layout')
    expect(container.querySelector('aside')!.getAttribute('aria-label')).toBe('Page and its sections')
    expect(text('[data-pve-panel-settings]')).toBe('Page settings')
    expect(text('[data-pve-panel-empty] p')).toBe('No sections yet.')
    openSettings()
    expect(text('[data-pve-panel-title]')).toBe('Page settings')
    expect(text('[data-pve-panel-back]')).toBe('Page')
  })
})
