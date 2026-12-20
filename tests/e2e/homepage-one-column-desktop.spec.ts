/**
 * Regression guard: the signed-out homepage is one column on desktop,
 * like the phone. Originator, 2026-12-20: "desktop iris should just be
 * one column just like mobile. this new two column layout looks bad and
 * was never asked for".
 *
 * Fails if the hero ad sits beside the hero copy instead of below it.
 *
 * Run: npx playwright test tests/e2e/homepage-one-column-desktop.spec.ts
 * (SITE env overrides the default https://askiris.chat)
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = process.env.SITE || 'https://askiris.chat'
const SIZES = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'ultrawide', width: 3440, height: 1440 },
  { name: 'portrait', width: 1080, height: 1920 },
]

for (const { name, width, height } of SIZES) {
  test(`homepage hero is one column at ${name} ${width}x${height}`, async () => {
    const browser = await chromium.launch({ headless: true })
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage()
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    await page.waitForSelector('.homepage-hero-copy', { timeout: 10_000 })
    const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!
    const copy = await box('.homepage-hero-copy')
    const ad = await box('.homepage-hero-ad')
    // The ad starts below the copy, not beside it.
    expect(ad.y).toBeGreaterThanOrEqual(copy.y + copy.height - 1)
    // No sideways scroll.
    const { sw, cw } = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }))
    expect(sw).toBeLessThanOrEqual(cw)
    await page.screenshot({ path: `tests/e2e/screenshots/home-one-column-${name}.png` })
    await browser.close()
  })
}
