import type { CollectionConfig, Config, Endpoint, GlobalConfig, LivePreviewConfig } from 'payload'

import { LOG_PREFIX } from '../core/protocol'
import { visualEditorOff } from '../killSwitch'
import { sdkScript } from '../sdk/script'
import { withBlockRowLabels, withRowLabels } from './rowLabels'
import { withPluginTranslations } from './translations/index'

// How long a change waits before the page shows it as updating; the e2e suite reads it
export { SHOW_DELAY_MS } from '../core/editor/pendingFields'
export { AdminBridge } from './utils/adminBridge'
export type { AdminBridgeOptions, AdminMessageHandler } from './utils/adminBridge'
export { blockOpErrorKey, normalizeBlockOps, planBlockOp, resolveRowIndexById } from './utils/blockOps'
export type { BlockOpPlan, FormRowsLike } from './utils/blockOps'
export { rowIds, snapshotRow } from './utils/rowSnapshot'
export type { RowSnapshot } from './utils/rowSnapshot'
export { resolveDataPath } from './utils/fieldPaths'
export type {
  BlockSchemaLike,
  BlocksMapLike,
  FieldSchemaLike,
  ResolvedDataPath,
  ResolveDataPathArgs,
  TabSchemaLike,
} from './utils/fieldPaths'
export {
  collectRowExpansions,
  collectRowIsolation,
  fieldElementId,
  findFieldElement,
  focusFormField,
  isValidDataPath,
  pathFromFormElement,
} from './utils/formFocus'
export type { FocusFormFieldArgs, RowExpansion, RowLike } from './utils/formFocus'
export { buildDocRef, buildPermissionSummary, collectBlockLabels } from './utils/helloPayload'
export { placePopover, translateIframePoint } from './utils/popoverPosition'
export { checkRegions } from './utils/regionCheck'
export type { CheckRegionsArgs } from './utils/regionCheck'
export type { IframeRectLike, PopoverPoint, PopoverSize } from './utils/popoverPosition'
export { popoverLabel, resolvePopoverPermissions, resolvePopoverTarget } from './utils/popoverTarget'
export type { PopoverTarget, ResolvePopoverPermissionsArgs, ResolvePopoverTargetArgs } from './utils/popoverTarget'
export { buildViewPath, parseViewSegments } from './utils/viewPath'
export type { ViewTarget } from './utils/viewPath'

export type BlockOpsOptions = {
  add?: boolean
  duplicate?: boolean
  move?: boolean
  remove?: boolean
}

export type VisualEditorEntityOptions = {
  /**
   * Automatic markup: page text and images with no `edit.field` become clickable when
   * exactly one element shows them. Collections only. Default: the plugin's `auto`.
   */
  auto?: boolean
  blockOps?: BlockOpsOptions | false
  url?: LivePreviewConfig['url']
}

export type VisualEditorToolbarOptions = {
  breakpoint?: boolean
  exit?: boolean
  locale?: boolean
}

export type VisualEditorViewOptions = {
  enabled?: boolean
  /** Must contain the `:collectionSlug` and `:id` params; globals mount at `…/globals/:globalSlug`. */
  path?: string
}

export type VisualEditorOptions = {
  /** Automatic markup for every enabled collection, default true; per collection with `auto`. */
  auto?: boolean
  /**
   * @deprecated Has no effect and will be removed in 2.0. The preview's
   * breakpoints come from Payload's own `admin.livePreview.breakpoints`.
   */
  breakpoints?: 'inherit' | LivePreviewConfig['breakpoints']
  collections?: Record<string, true | VisualEditorEntityOptions>
  debug?: boolean
  /**
   * Kill switch, default true. `false`, or the env var `VISUAL_EDITOR=off` (which wins), returns
   * the config untouched: no controller, no full-screen view, no translations.
   */
  enabled?: boolean
  globals?: Record<string, true | VisualEditorEntityOptions>
  /**
   * A section's jump link name, as a path inside the section's row (`'anchor'`). A section pasted
   * or duplicated onto a page where another section already uses its name gets `-2`, `-3`….
   * Unset, names are copied as they are.
   */
  jumpLinkField?: string
  toolbar?: VisualEditorToolbarOptions
  view?: VisualEditorViewOptions
}

export type VisualEditorClientProps = {
  auto?: boolean
  blockOps?: BlockOpsOptions | false
  debug?: boolean
}

/**
 * Options snapshot the plugin stores under `admin.custom` — the only config
 * channel that reaches both the view RSC (sanitized server config) and client
 * components (client config).
 */
export type VisualEditorRuntimeConfig = {
  collections: string[]
  globals: string[]
  jumpLinkField: null | string
  toolbar: Required<VisualEditorToolbarOptions>
  view: null | { path: string }
}

export const VISUAL_EDITOR_CONFIG_KEY = '@strangetech/visual-editor'

export const DEFAULT_VIEW_PATH = '/visual-editor/:collectionSlug/:id'

export const visualEditorRuntime = (
  admin: { custom?: Record<string, unknown> } | undefined,
): null | VisualEditorRuntimeConfig =>
  (admin?.custom?.[VISUAL_EDITOR_CONFIG_KEY] as undefined | VisualEditorRuntimeConfig) ?? null

export const CONTROLLER_PATH = '@strangetech/visual-editor/client#VisualEditorController'

export const VIEW_COMPONENT_PATH = '@strangetech/visual-editor/client#VisualEditorView'

/** The admin components the import map must hold for the editor with its default options (`visual-editor init`). */
export const ADMIN_COMPONENT_PATHS = [CONTROLLER_PATH, VIEW_COMPONENT_PATH] as const

type EntityKind = 'collections' | 'globals'

type Entity = CollectionConfig | GlobalConfig

const normalizeEntityOptions = (value: true | VisualEditorEntityOptions): VisualEditorEntityOptions =>
  value === true ? {} : value

const hasLivePreviewURL = (entity: Entity, config: Config, kind: EntityKind): boolean => {
  if (entity.admin?.livePreview?.url) {
    return true
  }
  const root = config.admin?.livePreview
  if (!root?.url) {
    return false
  }
  const slugs = kind === 'collections' ? root.collections : root.globals
  return Boolean(slugs?.includes(entity.slug))
}

const resolveEntityOptions = (
  explicit: Record<string, true | VisualEditorEntityOptions> | undefined,
  entity: Entity,
  config: Config,
  kind: EntityKind,
): null | VisualEditorEntityOptions => {
  if (explicit) {
    const value = explicit[entity.slug]
    if (!value) {
      return null
    }
    const entityOptions = normalizeEntityOptions(value)
    if (!entityOptions.url && !hasLivePreviewURL(entity, config, kind)) {
      const scope = kind === 'collections' ? 'Collection' : 'Global'
      throw new Error(
        `${LOG_PREFIX} ${scope} "${entity.slug}" is enabled for the visual editor but has no Live Preview URL. ` +
          `Set admin.livePreview.url on the ${scope.toLowerCase()} (or list it in config.admin.livePreview), ` +
          `or pass a url in visualEditor({ ${kind}: { ${entity.slug}: { url } } }).`,
      )
    }
    return entityOptions
  }
  return hasLivePreviewURL(entity, config, kind) ? {} : null
}

const withEntityLivePreview = <T extends Entity>(entity: T, url: LivePreviewConfig['url'] | undefined): T =>
  url
    ? {
        ...entity,
        admin: {
          ...entity.admin,
          livePreview: { ...entity.admin?.livePreview, url },
        },
      }
    : entity

const controllerComponent = (
  entityOptions: VisualEditorEntityOptions,
  pluginOptions: VisualEditorOptions,
  kind: EntityKind,
) => ({
  clientProps: {
    // Globals keep their hand markup: automatic markup is for collections only
    auto: kind === 'collections' && (entityOptions.auto ?? pluginOptions.auto ?? true),
    blockOps: entityOptions.blockOps,
    debug: pluginOptions.debug,
  } satisfies VisualEditorClientProps,
  path: CONTROLLER_PATH,
})

export { visualEditorOff }

/** Where the plugin serves the page SDK as one script, under Payload's API route. */
export const SDK_ENDPOINT_PATH = '/visual-editor/sdk.js'

const sdkEndpoint: Endpoint = {
  handler: () =>
    sdkScript === null
      ? new Response(`${LOG_PREFIX} The page script isn't built. Build the package, or use <VisualEditing>.`, {
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          status: 404,
        })
      : new Response(sdkScript, {
          headers: { 'Cache-Control': 'no-cache', 'Content-Type': 'text/javascript; charset=utf-8' },
        }),
  method: 'get',
  path: SDK_ENDPOINT_PATH,
}

/**
 * Enables the inline visual editor for collections/globals that have a Live
 * Preview URL (or are explicitly listed). Injects the controller inside the
 * document <Form> via edit.beforeDocumentControls, gives their lists a row label
 * for the panel (rowLabels.ts) and, unless disabled, registers the dedicated view
 * at `view.path`.
 */
export const visualEditor =
  (pluginOptions: VisualEditorOptions = {}) =>
  (config: Config): Config => {
    if (visualEditorOff(pluginOptions)) {
      return config
    }
    const enabledCollections: string[] = []
    const enabledGlobals: string[] = []

    const collections = (config.collections ?? []).map((collection) => {
      const entityOptions = resolveEntityOptions(pluginOptions.collections, collection, config, 'collections')
      if (!entityOptions) {
        return collection
      }
      enabledCollections.push(collection.slug)
      const withUrl = withEntityLivePreview(collection, entityOptions.url)
      return {
        ...withUrl,
        fields: withRowLabels(withUrl.fields),
        admin: {
          ...withUrl.admin,
          components: {
            ...withUrl.admin?.components,
            edit: {
              ...withUrl.admin?.components?.edit,
              beforeDocumentControls: [
                ...(withUrl.admin?.components?.edit?.beforeDocumentControls ?? []),
                controllerComponent(entityOptions, pluginOptions, 'collections'),
              ],
            },
          },
        },
      }
    })

    const globals = (config.globals ?? []).map((global) => {
      const entityOptions = resolveEntityOptions(pluginOptions.globals, global, config, 'globals')
      if (!entityOptions) {
        return global
      }
      enabledGlobals.push(global.slug)
      const withUrl = withEntityLivePreview(global, entityOptions.url)
      return {
        ...withUrl,
        fields: withRowLabels(withUrl.fields),
        admin: {
          ...withUrl.admin,
          components: {
            ...withUrl.admin?.components,
            elements: {
              ...withUrl.admin?.components?.elements,
              beforeDocumentControls: [
                ...(withUrl.admin?.components?.elements?.beforeDocumentControls ?? []),
                controllerComponent(entityOptions, pluginOptions, 'globals'),
              ],
            },
          },
        },
      }
    })

    const viewEnabled = pluginOptions.view?.enabled !== false
    const viewPath = pluginOptions.view?.path ?? DEFAULT_VIEW_PATH
    if (viewEnabled && (!viewPath.includes(':collectionSlug') || !viewPath.includes(':id'))) {
      throw new Error(
        `${LOG_PREFIX} view.path "${viewPath}" must contain the :collectionSlug and :id params ` +
          `(default: "${DEFAULT_VIEW_PATH}").`,
      )
    }

    const runtime: VisualEditorRuntimeConfig = {
      collections: enabledCollections,
      globals: enabledGlobals,
      jumpLinkField: pluginOptions.jumpLinkField ?? null,
      toolbar: {
        breakpoint: pluginOptions.toolbar?.breakpoint !== false,
        exit: pluginOptions.toolbar?.exit !== false,
        locale: pluginOptions.toolbar?.locale !== false,
      },
      view: viewEnabled ? { path: viewPath } : null,
    }

    return {
      ...config,
      admin: {
        ...config.admin,
        components: {
          ...config.admin?.components,
          views: viewEnabled
            ? {
                ...config.admin?.components?.views,
                'visual-editor': {
                  Component: VIEW_COMPONENT_PATH,
                  exact: true,
                  path: viewPath as `/${string}`,
                },
              }
            : config.admin?.components?.views,
        },
        custom: { ...config.admin?.custom, [VISUAL_EDITOR_CONFIG_KEY]: runtime },
      },
      // Blocks defined once and referenced by slug get the panel's row labels too
      blocks: config.blocks?.map(withBlockRowLabels),
      collections,
      endpoints: [...(config.endpoints ?? []), sdkEndpoint],
      globals,
      i18n: withPluginTranslations(config.i18n),
    }
  }
