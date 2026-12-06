import { defineConfig, devices } from '@playwright/test'

import { BASE, E2E_PORT } from './e2e/helpers/ports'

/**
 * The e2e suite runs against the website template fixture: a fresh Payload website template with
 * the packed editor installed and set up by `init`, served from its production build on E2E_PORT.
 * `pnpm fixture` makes it first. See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './e2e',
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* One worker: every spec shares the fixture's one database. */
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
    // The same suite in Safari's engine
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: `pnpm --dir .fixtures/website start --port ${E2E_PORT}`,
    reuseExistingServer: true,
    // The home page can be a 404, and Playwright only accepts 2xx to 403 here
    url: `${BASE}/admin`,
    timeout: 180_000,
  },
})
