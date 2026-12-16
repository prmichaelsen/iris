/**
 * UAT end-to-end suite — separate from the existing layout/visual tests.
 *
 * Runs against production: https://askiris.chat
 * Two projects: phone (iPhone 390×844) and desktop Chrome.
 * Video recording on for every test; trace on first retry.
 *
 * Run:
 *   npx playwright test --config playwright.uat.config.ts
 *
 * Index is generated separately after a run:
 *   npx tsx tests/uat/generate-index.ts
 */
import { defineConfig, devices } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'

const __dir = path.dirname(fileURLToPath(import.meta.url))
const OUTPUT_DIR = path.resolve(__dir, 'test-results', 'uat-suite')

export default defineConfig({
  testDir: 'tests/uat',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/uat/global-setup.ts',
  outputDir: OUTPUT_DIR,
  use: {
    headless: true,
    baseURL: 'https://askiris.chat',
    video: 'on',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      // Chromium + iPhone 12 device profile (WebKit libs not available on this host).
      // Covers mobile viewport 390×844, touch, mobile user agent.
      name: 'phone',
      use: {
        ...devices['iPhone 12'],
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
      },
    },
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        isMobile: false,
      },
    },
  ],
  timeout: 150_000,
  retries: 0,
  workers: 1,
  reporter: [
    ['list'],
    [
      'json',
      { outputFile: path.join(OUTPUT_DIR, 'results.json') },
    ],
  ],
})
