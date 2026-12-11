/**
 * Regression guard: homepage must not cause horizontal scroll at mobile widths.
 *
 * Root cause (fixed 2026-12-11): the global `footer` selector applied
 * `margin-left: -12px; margin-right: -12px` for the full-bleed hairline
 * inside `.app` (which has 12 px side padding). The `<footer
 * class="homepage-footer">` matched that rule even though `.homepage`
 * has no side padding, pushing the footer 12 px outside the viewport.
 *
 * Fix: `.homepage-footer { margin-left: 0; margin-right: 0; }` to cancel
 * the global rule, plus `body { overflow-x: clip; }` as a safety net.
 *
 * This test fails if `document.documentElement.scrollWidth > clientWidth`
 * on the signed-out homepage at 375 px and 390 px.
 *
 * Run: npx playwright test tests/e2e/homepage-no-horizontal-overflow.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'
const WIDTHS = [375, 390]

for (const width of WIDTHS) {
  test(`homepage has no horizontal overflow at ${width}px`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
    })
    const page = await ctx.newPage()

    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    // Brief settle for JS-rendered homepage
    await page.waitForTimeout(400)

    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))

    expect(
      scrollWidth,
      `scrollWidth (${scrollWidth}) exceeds clientWidth (${clientWidth}) at ${width}px — horizontal overflow present`
    ).toBeLessThanOrEqual(clientWidth)

    await browser.close()
  })
}
