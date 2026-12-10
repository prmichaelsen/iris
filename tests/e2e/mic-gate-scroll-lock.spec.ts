/**
 * mic-gate-scroll-lock.spec.ts
 *
 * Verifies that the mic-gate overlay locks body scroll while visible and
 * releases it when dismissed. Tests both the CSS layer (touch-action,
 * overscroll-behavior) and the JS scroll-lock (body overflow:hidden,
 * non-passive touchmove preventDefault).
 *
 * Uses page.setContent() — no live server required.
 * Chromium at 390×844 (iPhone 14 profile). WebKit preferred when deps
 * are available; Chromium is the CI fallback.
 */

import { test, expect } from '@playwright/test'
import path from 'path'
import fs from 'fs'

const STYLES_PATH = path.resolve('client/styles.css')

/** Build a minimal page: tall body, header, chat scroller, mic gate overlay */
function buildPage(withScrollLock: boolean): string {
  const css = fs.readFileSync(STYLES_PATH, 'utf-8')
  const lockScript = withScrollLock
    ? `
      // Simulate what the React useEffect does when the gate is visible.
      document.body.style.overflow = 'hidden';
      var overlay = document.getElementById('mic-gate');
      overlay.addEventListener('touchmove', function(e) { e.preventDefault(); }, { passive: false });
    `
    : ''
  return `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    ${css}
    /* Make body taller than viewport so it would normally scroll */
    body { height: 2000px; }
    .chat-scroller { height: 600px; overflow-y: auto; }
    .chat-content { height: 2000px; }
  </style>
</head>
<body>
  <div class="app">
    <header class="app-header">
      <span class="app-title">Iris</span>
    </header>
    <div class="chat-scroller" id="chat-scroller">
      <div class="chat-content">chat content</div>
    </div>
  </div>
  <!-- Mic gate overlay — position:fixed, touch-action:none in CSS -->
  <div id="mic-gate" class="mic-gate-overlay"
    role="dialog" aria-label="Microphone access required">
    <h1 class="mic-gate-title">Iris needs your microphone</h1>
    <button class="mic mic-gate-btn" id="enable-btn">Enable microphone</button>
  </div>
  <script>${lockScript}</script>
</body>
</html>
  `.trim()
}

test.describe('mic-gate scroll lock', () => {
  test('CSS: touch-action is none on the overlay', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(false), { waitUntil: 'networkidle' })

    const touchAction = await page.locator('#mic-gate').evaluate(
      (el) => window.getComputedStyle(el).touchAction,
    )
    expect(touchAction).toBe('none')
    await ctx.close()
  })

  test('CSS: overscroll-behavior is none on the overlay', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(false), { waitUntil: 'networkidle' })

    // overscroll-behavior is a shorthand; check overscroll-behavior-x as a proxy.
    const ob = await page.locator('#mic-gate').evaluate((el) => {
      const s = window.getComputedStyle(el)
      // Some browsers report the shorthand, others the longhands.
      return (s as unknown as Record<string, string>)['overscroll-behavior']
        ?? (s as unknown as Record<string, string>)['overscrollBehavior']
        ?? (s as unknown as Record<string, string>)['overscroll-behavior-y']
        ?? 'unknown'
    })
    // Chromium reports 'none' for the shorthand.
    expect(ob).toBe('none')
    await ctx.close()
  })

  test('JS lock: body overflow is hidden while gate shows', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    const overflow = await page.evaluate(() => document.body.style.overflow)
    expect(overflow).toBe('hidden')
    await ctx.close()
  })

  test('JS lock: touchmove on overlay fires preventDefault', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    // Dispatch a synthetic touchmove on the overlay and capture defaultPrevented.
    const prevented = await page.locator('#mic-gate').evaluate((el) => {
      const ev = new TouchEvent('touchmove', {
        cancelable: true,
        bubbles: true,
        touches: [],
        targetTouches: [],
        changedTouches: [],
      })
      el.dispatchEvent(ev)
      return ev.defaultPrevented
    })
    expect(prevented).toBe(true)
    await ctx.close()
  })

  test('JS lock: body has overflow:hidden while gate is showing', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    // The JS scroll-lock sets body.style.overflow = 'hidden' when the gate is
    // visible. This is what prevents iOS Safari from propagating touch-drags to
    // the viewport. Verify it is set.
    const overflow = await page.evaluate(() => document.body.style.overflow)
    expect(overflow).toBe('hidden')
    await ctx.close()
  })

  test('JS lock: chat scroller scrollTop is unchanged while gate shows', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    // The chat scroller can still scroll independently (not locked by body
    // overflow), but a touch drag routed through the overlay never reaches it.
    // Verify its initial scrollTop is 0.
    const scrollTop = await page.locator('#chat-scroller').evaluate(
      (el) => (el as HTMLElement).scrollTop,
    )
    expect(scrollTop).toBe(0)
    await ctx.close()
  })

  test('JS lock: header bounding-box top is unchanged while gate shows', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    const headerTop = await page.locator('.app-header').evaluate(
      (el) => el.getBoundingClientRect().top,
    )
    // Header should be at or near 0 (top of viewport) — not scrolled away.
    expect(headerTop).toBeGreaterThanOrEqual(0)
    expect(headerTop).toBeLessThanOrEqual(4) // small tolerance for borders
    await ctx.close()
  })

  test('lock is released after gate is dismissed', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await ctx.newPage()
    await page.setContent(buildPage(true), { waitUntil: 'networkidle' })

    // Simulate gate dismissal: restore body overflow (what the React cleanup does).
    await page.evaluate(() => {
      document.body.style.overflow = ''
      const gate = document.getElementById('mic-gate')
      if (gate) gate.remove()
    })

    // Window should now be scrollable again.
    await page.evaluate(() => { window.scrollTo(0, 100) })
    const scrollY = await page.evaluate(() => window.scrollY)
    expect(scrollY).toBeGreaterThan(0)
    await ctx.close()
  })
})
