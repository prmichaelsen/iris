/**
 * Acceptance tests for the /demo page phone frame aspect-ratio fix.
 *
 * Verifies that at mobile viewport widths the page does not overflow
 * the viewport (scrollWidth === innerWidth) and that the phone frame
 * maintains the 390:844 aspect ratio (±1%).
 *
 * Uses Chromium mobile emulation (WebKit unavailable on dev box).
 * Run against live site after deploy:
 *   npx playwright test tests/e2e/demo-page-viewport-overflow.spec.ts
 *
 * To run against local dev server set IRIS_DEMO_BASE env var.
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = process.env.IRIS_DEMO_BASE ?? 'https://askiris.site'

const MOBILE_VIEWPORTS = [
  { width: 320, height: 568 },   // iPhone SE 1st gen
  { width: 375, height: 667 },   // iPhone SE 2nd gen
  { width: 390, height: 844 },   // iPhone 12
  { width: 430, height: 932 },   // iPhone 14 Plus
]

const DESKTOP_VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]

for (const vp of MOBILE_VIEWPORTS) {
  test(`no viewport overflow at ${vp.width}x${vp.height} (mobile)`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({
      viewport: vp,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })
    const page = await ctx.newPage()
    await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

    // scrollWidth must equal innerWidth — no horizontal overflow
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))
    expect(scrollWidth, `scrollWidth (${scrollWidth}) > innerWidth (${innerWidth}) at ${vp.width}px`).toBe(innerWidth)

    // Phone frame aspect ratio must be 390:844 (±1%)
    // We measure the outer frame (not subtracting padding) since aspect-ratio
    // is applied to the .demo-phone element itself.
    const ratio = await page.evaluate(() => {
      const phone = document.querySelector('.demo-phone') as HTMLElement
      if (!phone) return null
      // Use offsetWidth/offsetHeight for integer-pixel dimensions
      return phone.offsetWidth / phone.offsetHeight
    })
    expect(ratio).not.toBeNull()
    const targetRatio = 390 / 844
    const tolerance = targetRatio * 0.01  // 1%
    expect(ratio, `phone ratio ${ratio?.toFixed(4)} not close to ${targetRatio.toFixed(4)} at ${vp.width}px`).toBeGreaterThan(targetRatio - tolerance)
    expect(ratio, `phone ratio ${ratio?.toFixed(4)} not close to ${targetRatio.toFixed(4)} at ${vp.width}px`).toBeLessThan(targetRatio + tolerance)

    await browser.close()
  })
}

for (const vp of DESKTOP_VIEWPORTS) {
  test(`phone fits viewport height at ${vp.width}x${vp.height} (desktop)`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({ viewport: vp })
    const page = await ctx.newPage()
    await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

    const { phoneHeight, innerHeight } = await page.evaluate(() => {
      const phone = document.querySelector('.demo-phone') as HTMLElement
      if (!phone) return { phoneHeight: 0, innerHeight: window.innerHeight }
      // offsetHeight is the rendered height; with max-height CSS it must be
      // ≤ innerHeight (phone fits in viewport with sticky positioning).
      return { phoneHeight: phone.offsetHeight, innerHeight: window.innerHeight }
    })
    // Phone height must not exceed viewport height
    expect(phoneHeight, `phone height ${phoneHeight} > viewport height ${innerHeight}`).toBeLessThanOrEqual(innerHeight)

    // No horizontal overflow on desktop either
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))
    expect(scrollWidth).toBe(innerWidth)

    await browser.close()
  })
}
