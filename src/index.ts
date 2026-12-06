/*
 * The Payload plugin, loaded in plain Node by the Payload config, the CLI and Vitest.
 * Nothing here may import @payloadcms/ui or CSS; admin components live in ./client.
 */
export * from './plugin'
// The markup contract: a site's own block markup tests and `visual-editor check` share it
export { isLinkShaped, markupContract, mismatch } from './check/contract'
export type { ContractOptions, MarkupContract } from './check/contract'
