/**
 * Whether the kill switch is on: `VISUAL_EDITOR=off` in the environment, or `enabled: false`.
 * The env var wins, so a server can be switched off without a code change. Kept apart from the
 * plugin so the page's server components can read it without loading the plugin.
 */
export const visualEditorOff = (
  options: { enabled?: boolean },
  env: Record<string, string | undefined> = typeof process === 'undefined' ? {} : process.env,
): boolean => env.VISUAL_EDITOR?.trim().toLowerCase() === 'off' || options.enabled === false
