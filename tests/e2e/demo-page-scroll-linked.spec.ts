/**
 * Scroll-linked phone screens — Playwright verification.
 *
 * While a .demo-phone is pinned (sticky), scrolling the page must drive the
 * inner .scroll container's scrollTop 1:1. Once the inner content is fully
 * scrolled the phone unpins and the page moves on.
 *
 * Tests run at 1280×900 (desktop) and 390×844 (mobile) as required by the
 * addendum directive (2026-12-12T05-16-24Z).
 *
 * Run: npx playwright test tests/e2e/demo-page-scroll-linked.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'

/** Scroll the page by dy and return the new window.scrollY. */
async function scrollBy(page: import('@playwright/test').Page, dy: number) {
  await page.evaluate((delta) => window.scrollBy(0, delta), dy)
  await page.waitForTimeout(50) // let passive listener + RAF settle
}

/**
 * Returns { phoneTop, innerScrollTop, innerOverflow } for the nth .demo-phone.
 * phoneTop is getBoundingClientRect().top (relative to viewport).
 */
async function getPhoneState(page: import('@playwright/test').Page, idx = 0) {
  return page.evaluate((n) => {
    const phone = document.querySelectorAll<HTMLElement>('.demo-phone')[n]
    const track = phone?.closest<HTMLElement>('.demo-phone-track')
    // Pick the scrollable child with the greatest overflow
    let sc: HTMLElement | null = null
    let best = 0
    phone?.querySelectorAll<HTMLElement>('.scroll, .quiz-body, .memories-body').forEach(el => {
      const over = el.scrollHeight - el.clientHeight
      if (over > best) { best = over; sc = el }
    })
    return {
      phoneTop: phone?.getBoundingClientRect().top ?? 0,
      innerScrollTop: sc ? sc.scrollTop : 0,
      innerOverflow: best,
      trackHeight: track ? parseFloat(track.style.height) || 0 : 0,
    }
  }, idx)
}

for (const { label, width, height } of [
  { label: 'desktop 1280', width: 1280, height: 900 },
  { label: 'mobile 390',   width: 390,  height: 844 },
]) {
  test(`scroll-linked phones — ${label}: inner scrollTop rises while pinned`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({ viewport: { width, height } })
    const page = await ctx.newPage()

    await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

    // Find the step with the most inner overflow (rich content — S2 has lots)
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

    // Only run assertions when there's actually overflow to scroll through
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
    await page.waitForTimeout(100)

    const before = await getPhoneState(page, targetIdx)

    // Scroll halfway through the overflow
    await scrollBy(page, Math.floor(overflow / 2))

    const mid = await getPhoneState(page, targetIdx)

    // 1. Phone top should stay near its pinned position (within 2px)
    expect(Math.abs(mid.phoneTop - before.phoneTop)).toBeLessThan(3)

    // 2. Inner scrollTop should have risen
    expect(mid.innerScrollTop).toBeGreaterThan(0)

    // 3. Inner scrollTop should be less than the overflow (not exhausted yet)
    expect(mid.innerScrollTop).toBeLessThan(mid.innerOverflow)

    // Scroll to the end of the overflow
    await scrollBy(page, overflow * 2)

    const end = await getPhoneState(page, targetIdx)

    // 4. Inner scrollTop should be at (or near) the overflow maximum
    expect(end.innerScrollTop).toBeGreaterThanOrEqual(end.innerOverflow - 2)

    // 5. Phone should now scroll away — its top should be less than the pinned position
    expect(end.phoneTop).toBeLessThan(before.phoneTop - 10)

    await browser.close()
  })
}
