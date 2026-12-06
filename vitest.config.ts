import { defineConfig } from 'vitest/config'

// Specs that need a DOM opt in with `// @vitest-environment jsdom`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.spec.{ts,tsx}'],
  },
})
