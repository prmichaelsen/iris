/**
 * Scroll-linked phone screens — Playwright verification.
 *
 * While a .demo-phone is pinned (sticky), scrolling the page must drive the
 * inner content's CSS translateY from 0 to -overflow (via CSS scroll-driven
 * animations — no scroll event listener on the phones).
 *
 * Verifies:
 *   1. The phone stays pinned (phoneTop stable) while page scrolls.
 *   2. The inner content's translateY becomes increasingly negative.
 *   3. No scroll event listener modifies .scroll/.quiz-body scrollTop
 *      (scrollTop stays 0; translateY is the driver).
 *   4. Phone scrolls away once the content is exhausted.
 *
 * Tests run at 1280×900 (desktop) and 390×844 (mobile).
 *
 * Run: npx playwright test tests/e2e/demo-page-scroll-linked.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'

/** Scroll the page by dy and settle two animation frames. */
async function scrollBy(page: import('@playwright/test').Page, dy: number) {
  await page.evaluate((delta) => window.scrollBy(0, delta), dy)
  // Wait two rAF frames so the CSS scroll-driven animation updates.
  await page.evaluate(() => new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}

/**
 * Returns phone state for the nth .demo-phone.
 *
 * contentTranslateY: translateY (px) applied to the scrollable content
 * element (.turns or .demo-scroll-wrap) — negative values mean content
 * has moved up (more content visible).
 *
 * innerScrollTop: .scroll/.quiz-body/.memories-body scrollTop — should
 * stay 0 with the CSS animation approach (no JS scrollTop writes).
 */
async function getPhoneState(page: import('@playwright/test').Page, idx = 0) {
  return page.evaluate((n) => {
    const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
    const track = phone?.closest<HTMLElement>('.demo-phone-track')

    // Find the CSS-animated content element
    const contentEl = track?.querySelector<HTMLElement>('.turns') ??
                      track?.querySelector<HTMLElement>('.demo-scroll-wrap')

    let contentTranslateY = 0
    if (contentEl) {
      const matrix = window.getComputedStyle(contentEl).transform
      if (matrix && matrix !== 'none') {
        const m = new DOMMatrix(matrix)
        contentTranslateY = m.m42  // translateY component
      }
    }

    // Also measure scrollTop — should stay 0 (no JS scroll writes).
    let innerScrollTop = 0
    phone?.querySelectorAll<HTMLElement>('.scroll, .quiz-body, .memories-body').forEach(el => {
      if (el.scrollTop > innerScrollTop) innerScrollTop = el.scrollTop
    })

    // Overflow: how much content exceeds the phone frame on the scrollable child
    let innerOverflow = 0
    phone?.querySelectorAll<HTMLElement>('.scroll, .quiz-body, .memories-body').forEach(el => {
      const over = el.scrollHeight - el.clientHeight
      if (over > innerOverflow) innerOverflow = over
    })

    return {
      phoneTop:          phone?.getBoundingClientRect().top ?? 0,
      contentTranslateY,
      innerScrollTop,
      innerOverflow,
      trackHeight:       track ? parseFloat(track.style.height) || 0 : 0,
    }
  }, idx)
}

for (const { label, width, height } of [
  { label: 'desktop 1280', width: 1280, height: 900 },
  { label: 'mobile 390',   width: 390,  height: 844 },
]) {
  test(`scroll-linked phones — ${label}: CSS translateY drives content while pinned`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({ viewport: { width, height } })
    const page = await ctx.newPage()

    await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

    // Find the step with the most inner overflow (rich content)
    const { targetIdx, overflow } = await page.evaluate(() => {
      let best = 0, idx = 0
      document.querySelectorAll<HTMLElement>('.demo-phone').forEach((phone, i) => {
        phone.querySelectorAll<HTMLElement>('.scroll,.quiz-body,.memories-body').forEach(el => {
          const o = el.scrollHeight - el.clientHeight
          if (o > best) { best = o; idx = i }
        })
      })
      return { targetIdx: idx, overflow: best }
    })

    if (overflow < 50) {
      console.warn(`No step has sufficient overflow (best=${overflow}px); skipping scroll assertions`)
      await browser.close()
      return
    }

    // Scroll the target phone's track into view
    await page.evaluate((n) => {
      const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
      phone?.closest('.demo-phone-track')?.scrollIntoView({ block: 'start' })
    }, targetIdx)
    await page.waitForTimeout(200)

    const before = await getPhoneState(page, targetIdx)

    // Scroll halfway through the overflow
    await scrollBy(page, Math.floor(overflow / 2))

    const mid = await getPhoneState(page, targetIdx)

    // 1. Phone top stays near its pinned position (within 2px)
    expect(Math.abs(mid.phoneTop - before.phoneTop)).toBeLessThan(3)

    // 2. Content translateY should have become more negative (content moved up)
    expect(mid.contentTranslateY).toBeLessThan(0)

    // 3. translateY is not yet at max (not exhausted)
    expect(mid.contentTranslateY).toBeGreaterThan(-mid.innerOverflow)

    // 4. scrollTop stays at 0 — no JS scroll writes (CSS animation only)
    expect(mid.innerScrollTop).toBe(0)

    // Scroll to the end of the overflow
    await scrollBy(page, overflow * 2)

    const end = await getPhoneState(page, targetIdx)

    // 5. translateY should be at (or near) -overflow
    expect(end.contentTranslateY).toBeLessThanOrEqual(-end.innerOverflow + 2)

    // 6. Phone should now scroll away — its top should be less than the pinned position
    expect(end.phoneTop).toBeLessThan(before.phoneTop - 10)

    await browser.close()
  })
}
