import { defineConfig, devices } from '@playwright/test'

/**
 * Playwright config for iris layout/visual tests.
 *
 * Tests use page.setContent() with the CSS inlined — no running server
 * required for CSS contract tests. If a test needs a live server, add a
 * webServer block.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  use: {
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
