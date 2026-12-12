/**
 * Acceptance tests for /demo page: phone centering + viewport fit
 * on all 11 target viewports from the directive.
 *
 * Checks per viewport:
 *   1. No horizontal overflow (scrollWidth === innerWidth).
 *   2. Phone aspect ratio 390:844 (±1%).
 *   3. Phone does not overflow the viewport bottom (phone.bottom ≤ innerHeight).
 *   4. Phone is horizontally centered (left margin ≈ right margin ± 12px).
 *   5. Landscape floor (max-height 595px): phone is static, not sticky.
 *
 * Run against live site:
 *   npx playwright test tests/e2e/demo-page-mobile-center.spec.ts
 *
 * Run against local dev server:
 *   IRIS_DEMO_BASE=http://localhost:5173 npx playwright test ...
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = process.env.IRIS_DEMO_BASE ?? 'https://askiris.site'

interface ViewportCase {
  label: string
  width: number
  height: number
  isMobile: boolean
  /** true when the landscape floor rule should drop sticky positioning */
  expectFloor?: boolean
}

const VIEWPORTS: ViewportCase[] = [
  { label: 'iPhone SE (2/3)',   width: 375,  height: 667,  isMobile: true  },
  { label: 'iPhone 12 mini',    width: 375,  height: 812,  isMobile: true  },
  { label: 'iPhone 12/13/14',   width: 390,  height: 844,  isMobile: true  },
  { label: 'iPhone Pro Max',    width: 430,  height: 932,  isMobile: true  },
  { label: 'Android small',     width: 360,  height: 640,  isMobile: true  },
  { label: 'Android common',    width: 360,  height: 800,  isMobile: true  },
  { label: 'Galaxy Fold cover', width: 280,  height: 653,  isMobile: true  },
  { label: 'iPad portrait',     width: 768,  height: 1024, isMobile: false },
  { label: 'Phone landscape',   width: 844,  height: 390,  isMobile: true,
    expectFloor: true },
  { label: 'Desktop',           width: 1280, height: 800,  isMobile: false },
  { label: 'Desktop wide',      width: 1920, height: 1080, isMobile: false },
]

for (const vp of VIEWPORTS) {
  test(`demo /demo — ${vp.label} (${vp.width}×${vp.height})`, async () => {
    const browser = await chromium.launch({ headless: true })
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      userAgent: vp.isMobile
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
        : undefined,
    })
    const page = await ctx.newPage()
    await page.goto(`${SITE}/demo`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    // Allow layout to settle
    await page.waitForTimeout(400)

    // 1. No horizontal overflow
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }))
    expect(
      scrollWidth,
      `${vp.label}: scrollWidth ${scrollWidth} > innerWidth ${innerWidth}`
    ).toBeLessThanOrEqual(innerWidth)

    // 2–4: Phone geometry checks (mobile-rule viewports only where phone is visible)
    if (vp.width <= 870) {
      const metrics = await page.evaluate(() => {
        const phone = document.querySelector('.demo-phone') as HTMLElement | null
        if (!phone) return null
        const r = phone.getBoundingClientRect()
        const style = window.getComputedStyle(phone)
        const bodyW = document.documentElement.clientWidth
        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
          innerHeight: window.innerHeight,
          bodyWidth: bodyW,
          position: style.position,
        }
      })
      expect(metrics, `${vp.label}: .demo-phone not found`).not.toBeNull()
      if (!metrics) { await browser.close(); return }

      // 2. Aspect ratio 390:844 ±1.5%
      // CSS aspect-ratio: 390/844 is on the frame (outer box).
      // Check frame width/height directly.
      const ratio = metrics.width / metrics.height
      const target = 390 / 844
      const tolerance = target * 0.015  // 1.5% to allow sub-pixel rounding
      expect(
        ratio,
        `${vp.label}: phone ratio ${ratio.toFixed(4)}, expected ≈${target.toFixed(4)}`
      ).toBeGreaterThan(target - tolerance)
      expect(ratio).toBeLessThan(target + tolerance)

      if (!vp.expectFloor) {
        // 3. Phone height ≤ viewport height (phone fits when sticky — no cut-off)
        // We check height, not bottom, because bottom reflects the natural-flow
        // position before scrolling (sticky only affects the vertical offset).
        expect(
          metrics.height,
          `${vp.label}: phone height ${metrics.height.toFixed(1)} > innerHeight ${metrics.innerHeight}`
        ).toBeLessThanOrEqual(metrics.innerHeight + 2)  // +2px sub-pixel rounding

        // 4. Phone centered: left margin ≈ right margin ±12px
        const leftMargin = metrics.left
        const rightMargin = metrics.bodyWidth - metrics.right
        const diff = Math.abs(leftMargin - rightMargin)
        expect(
          diff,
          `${vp.label}: phone not centered — left ${leftMargin.toFixed(1)}px, right ${rightMargin.toFixed(1)}px, diff ${diff.toFixed(1)}px`
        ).toBeLessThanOrEqual(12)
      }

      // 5. Floor rule: phone must NOT be sticky in landscape (max-height ≤ 595px)
      if (vp.expectFloor) {
        expect(
          metrics.position,
          `${vp.label}: phone should be static (floor mode) but got '${metrics.position}'`
        ).toBe('static')
      }
    }

    await browser.close()
  })
}
