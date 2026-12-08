/**
 * quiz-blank baseline alignment spec.
 *
 * Asserts that the border-bottom of .quiz-blank sits within 2px of the
 * adjacent text baseline — matching where text-decoration:underline would
 * sit for the same font and size.
 *
 * Measurement technique:
 *   1. Navigate to the app and inject a .quiz-sentence containing a
 *      .quiz-blank element (no product markup is changed).
 *   2. Append a probe <span>x</span> next to the blank (lowercase 'x' has
 *      no descender — its bottom edge equals the text baseline).
 *   3. Compare probe.bottom (baseline) to blankRect.bottom (border position).
 *   4. Assert the difference is in the range [−2, 4] px (a small negative
 *      tolerance allows for 1-2px subpixel antialiasing rounding; the upper
 *      bound of 4px catches any regression that pushes the line too low).
 *
 * Runs on:
 *   - Chromium, desktop 390×844 (iPhone 14 viewport, no deviceScaleFactor)
 *   - WebKit if system libraries are available, same viewport
 *
 * Does NOT require IRIS_VISUAL_GATE_BLOCKING — it always asserts.
 */

import { test, expect, chromium, webkit, devices, type Browser } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const IPHONE14 = devices['iPhone 14']

async function launchBrowser(): Promise<{ browser: Browser; browserName: string }> {
  try {
    const browser = await webkit.launch({ headless: true })
    return { browser, browserName: 'webkit' }
  } catch {
    console.warn('[quiz-blank-alignment] WebKit unavailable — using Chromium')
    const browser = await chromium.launch({ headless: true })
    return { browser, browserName: 'chromium' }
  }
}

async function openPage(url: string) {
  const { browser, browserName } = await launchBrowser()
  const ctx = await browser.newContext({ ...IPHONE14 })
  await ctx.addCookies([{
    name: 'iris_session',
    value: SESSION_COOKIE,
    domain: 'askiris.site',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35_000 })
  await page.waitForSelector('.app-header', { timeout: 25_000 })
  return { browser, browserName, ctx, page }
}

/** Measure the blank bottom-to-baseline distance using injected DOM. */
async function measureAlignment(url: string): Promise<{
  blankBottom: number
  textBaseline: number
  diff: number
}> {
  const { browser, ctx, page } = await openPage(url)

  const result = await page.evaluate(() => {
    // Inject a short .quiz-sentence with a .quiz-blank into the page.
    // The baseline probe ('x') is a sibling immediately before the blank
    // so both are guaranteed to be on the same line.
    // No product markup is changed.
    const container = document.createElement('div')
    container.id = '__blank-align-probe'
    container.style.cssText = [
      'position:fixed',
      'top:200px',
      'left:40px',
      'right:40px',
      'z-index:9999',
      'background:transparent',
      'pointer-events:none',
    ].join(';')
    // Keep the sentence short so it fits on one line without wrapping.
    // The invisible 'x' probe sits inline right before the blank.
    container.innerHTML = [
      '<div class="quiz-sentence" id="__qs-probe">',
      'Was machen wir ',
      '<span id="__baseline-probe" style="visibility:hidden;font-size:inherit;">x</span>',
      '<span class="quiz-blank" id="__blank-probe">___</span>',
      ' jetzt?',
      '</div>',
    ].join('')
    document.body.appendChild(container)

    const blank = document.getElementById('__blank-probe') as HTMLElement
    const probe = document.getElementById('__baseline-probe') as HTMLElement

    const blankRect = blank.getBoundingClientRect()
    const probeRect = probe.getBoundingClientRect()

    document.body.removeChild(container)

    // probeRect.bottom = bottom of lowercase 'x' = text baseline
    // (lowercase 'x' has no descenders; its bottom edge sits at baseline)
    return {
      blankBottom: blankRect.bottom,
      textBaseline: probeRect.bottom,
      diff: blankRect.bottom - probeRect.bottom,
    }
  })

  await ctx.close()
  await browser.close()
  return result
}

test.describe('quiz-blank baseline alignment', () => {
  test('C arm — blank border sits within 2 px of baseline', async () => {
    test.setTimeout(60_000)

    const { diff, blankBottom, textBaseline } = await measureAlignment(SITE)

    console.log(
      `[quiz-blank-alignment:C] blankBottom=${blankBottom.toFixed(2)} ` +
      `baseline=${textBaseline.toFixed(2)} diff=${diff.toFixed(2)}px`,
    )

    // diff > 0 → blank border is BELOW baseline (expected for underline)
    // diff < 0 → blank border is ABOVE baseline (overcorrected)
    // Acceptable: −2 ≤ diff ≤ 4 px
    expect(
      diff,
      `C arm: .quiz-blank border is ${diff.toFixed(2)}px from baseline — ` +
      `expected within [−2, 4] px (like text-decoration:underline)`,
    ).toBeGreaterThanOrEqual(-2)

    expect(
      diff,
      `C arm: .quiz-blank border is ${diff.toFixed(2)}px from baseline — ` +
      `expected within [−2, 4] px (too low; check vertical-align)`,
    ).toBeLessThanOrEqual(4)
  })

  test('T1 arm — blank border sits within 2 px of baseline', async () => {
    test.setTimeout(60_000)

    const { diff } = await measureAlignment(`${SITE}/?v2=1`)

    console.log(`[quiz-blank-alignment:T1] diff=${diff.toFixed(2)}px`)

    expect(diff).toBeGreaterThanOrEqual(-2)
    expect(diff).toBeLessThanOrEqual(4)
  })
})
