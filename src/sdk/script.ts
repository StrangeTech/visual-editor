/**
 * The page SDK bundled as one script, served at `GET /api/visual-editor/sdk.js`. The build
 * replaces this module with the bundle as a string (scripts/build.mjs), so the file goes wherever
 * the plugin goes, Vercel's file tracing included. A workspace that reads src has no bundle, so the
 * endpoint answers 404 there: a site that uses the sources loads the SDK through <VisualEditing>.
 */
export const sdkScript: null | string = null
