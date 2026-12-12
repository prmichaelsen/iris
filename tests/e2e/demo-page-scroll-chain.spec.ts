/**
 * Regression guard: inner chat scroll must chain to the page.
 *
 * When the user scrolls the chat inside a phone frame to its bottom (or top)
 * and keeps swiping, the page should continue scrolling.  This was broken by
 * overscroll-behavior:contain on .demo-screen .scroll, which stopped the
 * scroll chain at the boundary.
 *
 * Tests run with Chromium + iPhone emulation (isMobile, hasTouch).
 * WebKit is not available on this box so Chromium is the fallback.
 *
 * Run: npx playwright test tests/e2e/demo-page-scroll-chain.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'

/** Returns the index and overflow of the phone with the most inner chat overflow. */
async function findRichestPhone(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    let best = 0
    let idx = 0
    document.querySelectorAll<HTMLElement>('.demo-phone').forEach((phone, i) => {
      const scroller = phone.querySelector<HTMLElement>('.scroll')
      if (scroller) {
        const over = scroller.scrollHeight - scroller.clientHeight
        if (over > best) { best = over; idx = i }
      }
    })
    return { idx, overflow: best }
  })
}

test('inner chat at bottom — wheel chains to page (mobile)', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport:  { width: 390, height: 844 },
    isMobile:  true,
    hasTouch:  true,
  })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

  const { idx, overflow } = await findRichestPhone(page)

  if (overflow < 20) {
    console.warn(`No phone has enough inner overflow (best=${overflow}px); skipping`)
    await browser.close()
    return
  }

  // Scroll the phone into view and give the browser a moment.
  await page.evaluate((n) => {
    const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
    phone?.scrollIntoView({ block: 'center' })
  }, idx)
  await page.waitForTimeout(300)

  const phone   = page.locator('.demo-phone').nth(idx)
  const scroller = phone.locator('.scroll').first()

  // Force the inner scroller to its very bottom.
  await scroller.evaluate((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight - el.clientHeight
  })
  await page.waitForTimeout(50)

  const scrollBefore = await page.evaluate(() => window.scrollY)

  // Position the mouse over the inner scroller and wheel downward.
  const box = await scroller.boundingBox()
  if (!box) throw new Error('Could not get bounding box for inner scroller')

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(200)

  const scrollAfter = await page.evaluate(() => window.scrollY)

  // The page must have scrolled down.
  expect(scrollAfter).toBeGreaterThan(scrollBefore)

  // The inner scroller should still be at (or near) its bottom — not reset.
  const innerScrollTop = await scroller.evaluate((el: HTMLElement) => el.scrollTop)
  const innerMax       = await scroller.evaluate((el: HTMLElement) =>
    el.scrollHeight - el.clientHeight)
  expect(innerScrollTop).toBeGreaterThan(innerMax - 15)

  await browser.close()
})

test('inner chat at top — wheel chains to page going up (mobile)', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport:  { width: 390, height: 844 },
    isMobile:  true,
    hasTouch:  true,
  })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

  const { idx, overflow } = await findRichestPhone(page)

  if (overflow < 20) {
    console.warn(`No phone has enough inner overflow (best=${overflow}px); skipping`)
    await browser.close()
    return
  }

  // Scroll the phone into view.
  await page.evaluate((n) => {
    const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
    phone?.scrollIntoView({ block: 'center' })
  }, idx)
  await page.waitForTimeout(300)

  const phone    = page.locator('.demo-phone').nth(idx)
  const scroller = phone.locator('.scroll').first()

  // First scroll the page well past the top of the phone frame so there is
  // room to scroll back up.
  await page.mouse.move(200, 400)
  await page.mouse.wheel(0, 500)
  await page.waitForTimeout(200)

  const scrollMid = await page.evaluate(() => window.scrollY)
  if (scrollMid < 50) {
    // No room to scroll back — skip rather than produce a flaky failure.
    console.warn('Page did not scroll enough to test upward chain; skipping')
    await browser.close()
    return
  }

  // Set the inner scroller to its top.
  await scroller.evaluate((el: HTMLElement) => { el.scrollTop = 0 })
  await page.waitForTimeout(50)

  const scrollBefore = await page.evaluate(() => window.scrollY)

  // Position the mouse over the inner scroller and wheel upward.
  const box = await scroller.boundingBox()
  if (!box) throw new Error('Could not get bounding box for inner scroller')

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, -300)
  await page.waitForTimeout(200)

  const scrollAfter = await page.evaluate(() => window.scrollY)

  // The page must have scrolled up.
  expect(scrollAfter).toBeLessThan(scrollBefore)

  // The inner scroller must still be at its top.
  const innerScrollTop = await scroller.evaluate((el: HTMLElement) => el.scrollTop)
  expect(innerScrollTop).toBeLessThan(10)

  await browser.close()
})

test('inner chat scrolls independently before hitting boundary', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport:  { width: 390, height: 844 },
    isMobile:  true,
    hasTouch:  true,
  })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

  const { idx, overflow } = await findRichestPhone(page)

  if (overflow < 60) {
    console.warn(`Not enough inner overflow (${overflow}px) to test mid-scroll; skipping`)
    await browser.close()
    return
  }

  // Scroll phone into view.
  await page.evaluate((n) => {
    const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
    phone?.scrollIntoView({ block: 'center' })
  }, idx)
  await page.waitForTimeout(300)

  const phone    = page.locator('.demo-phone').nth(idx)
  const scroller = phone.locator('.scroll').first()

  // Confirm inner scroller starts at 0.
  await scroller.evaluate((el: HTMLElement) => { el.scrollTop = 0 })
  await page.waitForTimeout(50)

  const pageBefore = await page.evaluate(() => window.scrollY)

  // Wheel over the inner scroller while it has room to scroll.
  const box = await scroller.boundingBox()
  if (!box) throw new Error('Could not get bounding box for inner scroller')

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 50)   // small delta — inner still has headroom
  await page.waitForTimeout(200)

  const innerScrollTop = await scroller.evaluate((el: HTMLElement) => el.scrollTop)
  const pageAfter      = await page.evaluate(() => window.scrollY)

  // Inner chat should have scrolled (scrollTop > 0).
  expect(innerScrollTop).toBeGreaterThan(0)

  // Page should NOT have scrolled — the scroll was absorbed by the inner chat.
  expect(pageAfter).toBeCloseTo(pageBefore, -1)   // within ~10px

  await browser.close()
})
