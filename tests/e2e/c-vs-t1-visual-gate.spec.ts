/**
 * C vs T1 visual regression gate.
 *
 * Captures the same screen in C (IrisAppV1) and T1 (IrisAppV2) using
 * Playwright's iPhone 14 WebKit profile, then diffs them pixel-by-pixel
 * with pixelmatch. C is the reference. A diff > MAX_DIFF_RATIO is a
 * T1 visual regression.
 *
 * BROWSER: WebKit, iPhone 14 device descriptor (390×844 logical, 3× pixel
 * ratio → 1170×2532 actual screenshot pixels). This matches iOS Safari's
 * rendering pipeline rather than a resized desktop Chrome viewport.
 *
 * THRESHOLD: pixelmatch colour-difference threshold 0.1 (10 / 255 per
 * channel — tight, but tolerates subpixel antialiasing rounding).
 *
 * MAX_DIFF_RATIO: 2% of total pixels before the test is considered
 * failed. Permissive enough for rendering noise, strict enough to catch
 * layout regressions.
 *
 * MASKS applied (content that legitimately differs between arms):
 *   NONE. C and T1 share D1 storage, load the same conversation history,
 *   and should render identically. The only v2-only DOM node
 *   (data-testid="v2-status") has display:none so it is invisible.
 *   If anything renders differently it is a regression.
 *
 * MODE controlled by IRIS_VISUAL_GATE_BLOCKING env var:
 *   unset / "0" = report-only (default): spec always passes. Writes C,
 *                 T1, and diff PNGs to tests/e2e/screenshots/visual-gate/.
 *                 Use to establish baselines and confirm diffs look correct.
 *   "1"          = blocking: fails when diffRatio > MAX_DIFF_RATIO.
 *                 Add this once the parallel T1 regression fixes have
 *                 landed and all screen diffs are clean.
 *
 * SWITCHING TO BLOCKING:
 *   Set IRIS_VISUAL_GATE_BLOCKING=1 in iris-worker's land sequence
 *   (wake.md "Visual regression gate" section). Flip only after a full
 *   report-only run shows every screen at 0% diff.
 *
 * Run:
 *   npx playwright test tests/e2e/c-vs-t1-visual-gate.spec.ts
 *   IRIS_VISUAL_GATE_BLOCKING=1 npx playwright test …
 */

import { test, expect, webkit, chromium, devices, type Browser } from '@playwright/test'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

// ── constants ──────────────────────────────────────────────────────────────

const IPHONE14 = devices['iPhone 14']
const C_URL = SITE
const T1_URL = `${SITE}/?v2=1`

const OUT_DIR = path.resolve('tests/e2e/screenshots/visual-gate')

// pixelmatch per-channel colour threshold (0-1). 0.1 ≈ 10/255 per channel.
// Tight enough to catch layout changes; loose enough for subpixel AA noise.
const PX_THRESHOLD = 0.1

// Maximum fraction of pixels that may differ before we call it a regression.
const MAX_DIFF_RATIO = 0.02

// true = assert diff ≤ MAX_DIFF_RATIO; false = report and always pass.
const BLOCKING = process.env.IRIS_VISUAL_GATE_BLOCKING === '1'

fs.mkdirSync(OUT_DIR, { recursive: true })

// ── helpers ────────────────────────────────────────────────────────────────

/**
 * Launch WebKit if available; fall back to Chromium with a warning.
 *
 * WebKit requires system libraries (libgstaudio, libgsvideo, liblcms2 etc.)
 * that are not installed on this machine without root access. The gate still
 * catches layout regressions in Chromium. For production use, install WebKit
 * deps: `sudo npx playwright install-deps webkit` on the CI/dev box.
 */
async function launchBrowser(): Promise<{ browser: Browser; browserName: string }> {
  try {
    const browser = await webkit.launch({ headless: true })
    return { browser, browserName: 'webkit-iphone14' }
  } catch (e: any) {
    // Missing system libraries → fall back to Chromium + iPhone profile.
    console.warn(
      '[visual-gate] ⚠ WebKit unavailable — falling back to Chromium.\n' +
      '  For true iOS Safari rendering: sudo npx playwright install-deps webkit',
    )
    const browser = await chromium.launch({ headless: true })
    return { browser, browserName: 'chromium-iphone14-fallback' }
  }
}

/** Open a WebKit (or Chromium fallback) iPhone 14 context with the session cookie. */
async function openPage(url: string) {
  const { browser, browserName } = await launchBrowser()
  const ctx = await browser.newContext({
    ...IPHONE14,
    // IPHONE14: viewport 390×844, deviceScaleFactor 3, isMobile, hasTouch,
    // Safari UA. Applied in Chromium fallback too for consistent viewport size.
  })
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

/**
 * Take screenshots for one screen in both arms, diff them, write images.
 * Returns { diffRatio, cPath, t1Path, diffPath }.
 */
async function captureAndDiff(
  screenName: string,
  captureC: () => Promise<Buffer>,
  captureT1: () => Promise<Buffer>,
): Promise<{ diffRatio: number; cPath: string; t1Path: string; diffPath: string }> {
  const cBuf = await captureC()
  const t1Buf = await captureT1()

  const imgC = PNG.sync.read(cBuf)
  const imgT1 = PNG.sync.read(t1Buf)

  // Both arms use the same device profile → same resolution.
  // If sizes differ, something is wrong with the page load; log it.
  const { width, height } = imgC
  if (imgT1.width !== width || imgT1.height !== height) {
    console.error(
      `[${screenName}] SIZE MISMATCH: C=${width}×${height} T1=${imgT1.width}×${imgT1.height}`,
    )
  }

  const diff = new PNG({ width, height })
  const diffPixels = pixelmatch(imgC.data, imgT1.data, diff.data, width, height, {
    threshold: PX_THRESHOLD,
  })
  const diffRatio = diffPixels / (width * height)

  const cPath = path.join(OUT_DIR, `${screenName}-C.png`)
  const t1Path = path.join(OUT_DIR, `${screenName}-T1.png`)
  const diffPath = path.join(OUT_DIR, `${screenName}-diff.png`)

  fs.writeFileSync(cPath, cBuf)
  fs.writeFileSync(t1Path, t1Buf)
  fs.writeFileSync(diffPath, PNG.sync.write(diff))

  return { diffRatio, cPath, t1Path, diffPath }
}

/**
 * Assert or log the diff result depending on BLOCKING mode.
 * Always returns so report-only tests can continue.
 */
function assertDiff(screenName: string, diffRatio: number): void {
  const pct = (diffRatio * 100).toFixed(2)
  const status = diffRatio <= MAX_DIFF_RATIO ? 'MATCH' : 'DIFF'
  console.log(`[visual-gate:${screenName}] ${status} — ${pct}% pixels differ`)

  if (BLOCKING) {
    expect(
      diffRatio,
      `${screenName}: T1 diff ${pct}% exceeds ${(MAX_DIFF_RATIO * 100).toFixed(0)}% threshold — visual regression detected`,
    ).toBeLessThanOrEqual(MAX_DIFF_RATIO)
  }
}

// ── tests ─────────────────────────────────────────────────────────────────

test.describe('C vs T1 visual regression gate (report-only until IRIS_VISUAL_GATE_BLOCKING=1)', () => {

  // ── Screen 1: idle ──────────────────────────────────────────────────────
  // Full page at load — header, bottom bar, any loaded history.
  // No interaction required; captures the first visible state.
  test('idle — full page at load', async () => {
    test.setTimeout(90_000)

    const { diffRatio } = await captureAndDiff(
      'idle',
      async () => {
        const { browser, ctx, page } = await openPage(C_URL)
        await page.waitForTimeout(2_000)
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      },
      async () => {
        const { browser, ctx, page } = await openPage(T1_URL)
        await page.waitForTimeout(2_000)
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      },
    )
    assertDiff('idle', diffRatio)
  })

  // ── Screen 2: bottom-bar ────────────────────────────────────────────────
  // The hold-to-talk / go-live footer area.
  // Scrolls to the bottom to ensure the footer is fully visible.
  test('bottom-bar — idle footer area', async () => {
    test.setTimeout(90_000)

    async function captureBottomBar(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(1_000)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'bottom-bar',
      () => captureBottomBar(C_URL),
      () => captureBottomBar(T1_URL),
    )
    assertDiff('bottom-bar', diffRatio)
  })

  // ── Screen 3: history-loaded ────────────────────────────────────────────
  // After WebSocket history message arrives; scrolled to the bottom so the
  // most recent turns are visible. This is the most common view in production.
  test('history-loaded — WS connected, scrolled to bottom', async () => {
    test.setTimeout(90_000)

    async function captureHistory(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      // Wait for WS history message (proves DO delivered past turns).
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {
        // history message may not arrive on fresh account; continue.
      })
      await page.waitForTimeout(1_500)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(500)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'history-loaded',
      () => captureHistory(C_URL),
      () => captureHistory(T1_URL),
    )
    assertDiff('history-loaded', diffRatio)
  })

  // ── Screen 4: menu-open ─────────────────────────────────────────────────
  // The "…" overflow menu. Contains: Progress, Letters, Billing,
  // Change language, Sign out. Must NOT contain "New chat" (regression guard).
  test('menu-open — overflow menu', async () => {
    test.setTimeout(90_000)

    async function captureMenu(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.locator('[data-testid="more-btn"]').click()
      await page.waitForSelector('[data-testid="more-menu"]', { timeout: 8_000 })
      await page.waitForTimeout(500)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'menu-open',
      () => captureMenu(C_URL),
      () => captureMenu(T1_URL),
    )
    assertDiff('menu-open', diffRatio)
  })

  // ── Screen 5: voice-turn ────────────────────────────────────────────────
  // A completed voice turn showing the user's voice bubble and Karl's reply.
  // Captured from existing history; no new turn is triggered.
  // If history has no voice turns the screenshot shows the latest turns.
  test('voice-turn — user voice bubble and assistant reply', async () => {
    test.setTimeout(90_000)

    async function captureVoiceTurn(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      // Try to scroll to a voice turn if one exists.
      const voiceTurn = page.locator('.turn-user').first()
      const voiceCount = await voiceTurn.count()
      if (voiceCount > 0) {
        await voiceTurn.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'voice-turn',
      () => captureVoiceTurn(C_URL),
      () => captureVoiceTurn(T1_URL),
    )
    assertDiff('voice-turn', diffRatio)
  })

  // ── Screen 6: tool-badge ────────────────────────────────────────────────
  // Quest / tool call badge (success state). Captured from history.
  // If history has no tool badges, screenshots the latest history state.
  test('tool-badge — quest or tool badge in history', async () => {
    test.setTimeout(90_000)

    async function captureToolBadge(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      // Scroll to tool badge if present.
      const badge = page.locator('.tool-badge, .quest-badge, [class*="badge-chip"]').first()
      if (await badge.count() > 0) {
        await badge.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'tool-badge',
      () => captureToolBadge(C_URL),
      () => captureToolBadge(T1_URL),
    )
    assertDiff('tool-badge', diffRatio)
  })

  // ── Screen 7: quiz ──────────────────────────────────────────────────────
  // A quiz widget in progress or quiz results, captured from history.
  // If no quiz exists in history, screenshots the latest history state.
  test('quiz — quiz widget or results from history', async () => {
    test.setTimeout(90_000)

    async function captureQuiz(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      // Scroll to quiz if present.
      const quiz = page.locator('.quiz-entry, .fc-widget, .widget-overlay, [class*="quiz"]').first()
      if (await quiz.count() > 0) {
        await quiz.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'quiz',
      () => captureQuiz(C_URL),
      () => captureQuiz(T1_URL),
    )
    assertDiff('quiz', diffRatio)
  })

  // ── Screen 7b: quiz-results-overlay ────────────────────────────────────
  // Opens a completed quiz from history to show the results overlay.
  // Guards the regrading fix: results screen must show grades at once,
  // with no per-row spinners (fix for Zustand/useState saveState race).
  // Falls back to basic history screenshot if no completed quiz found.
  test('quiz-results-overlay — results overlay from completed history quiz', async () => {
    test.setTimeout(120_000)

    async function captureQuizResultsOverlay(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)

      // Find a completed quiz entry (has "Review" link, not "Start")
      const quizEntries = page.locator('.quiz-entry')
      const count = await quizEntries.count()
      let opened = false
      for (let i = count - 1; i >= 0; i--) {
        const entry = quizEntries.nth(i)
        const linkSpan = entry.locator('.quiz-entry-link')
        if (await linkSpan.count() > 0) {
          await entry.scrollIntoViewIfNeeded()
          await page.waitForTimeout(200)
          await entry.click()
          // Wait for the results overlay to appear
          const results = page.locator('.quiz-overlay .quiz-body-results')
          const appeared = await results.isVisible({ timeout: 8_000 }).catch(() => false)
          if (appeared) {
            opened = true
            break
          }
          // Might have opened an in-progress quiz instead — close it
          const closeBtn = page.locator('.quiz-overlay button[aria-label*="Close"]').first()
          if (await closeBtn.count() > 0) await closeBtn.click()
          await page.waitForTimeout(300)
        }
      }

      if (!opened) {
        // No completed quiz — scroll to bottom and screenshot history
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(400)
      }

      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'quiz-results-overlay',
      () => captureQuizResultsOverlay(C_URL),
      () => captureQuizResultsOverlay(T1_URL),
    )
    assertDiff('quiz-results-overlay', diffRatio)
  })

  // ── Screen 8: word-popover ──────────────────────────────────────────────
  // Taps a German word token to open the word-definition popover.
  // Skips gracefully when no word-token exists in the loaded history.
  test('word-popover — German word definition popover open', async () => {
    test.setTimeout(90_000)

    async function captureWordPopover(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      // Scroll to bottom to find word-tokens in recent history.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(400)

      const tokenLocator = page.locator('.word-token').first()
      if (await tokenLocator.count() === 0) {
        // No word tokens in history — capture latest state as fallback.
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      }

      await tokenLocator.scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      await tokenLocator.click()
      // Wait for the popover to become visible.
      await page.waitForSelector('.word-popover', { state: 'visible', timeout: 5_000 }).catch(() => {})
      await page.waitForTimeout(400)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'word-popover',
      () => captureWordPopover(C_URL),
      () => captureWordPopover(T1_URL),
    )
    assertDiff('word-popover', diffRatio)
  })

  // ── Screen 9: replay-idle ───────────────────────────────────────────────
  // The play (replay) button in idle state — orange ring, transparent background.
  // Skips gracefully when no replay button exists in history.
  test('replay-idle — play button at rest', async () => {
    test.setTimeout(90_000)

    async function captureReplayIdle(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(400)

      const btn = page.locator('.replay').first()
      if (await btn.count() === 0) {
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      }

      await btn.scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'replay-idle',
      () => captureReplayIdle(C_URL),
      () => captureReplayIdle(T1_URL),
    )
    assertDiff('replay-idle', diffRatio)
  })

  // ── Screen 10: replay-playing ───────────────────────────────────────────
  // The play button in playing state — accent-filled ring.
  // Injects the .replay--playing class directly to test the CSS style
  // without needing a live audio stream.
  test('replay-playing — play button while audio is playing', async () => {
    test.setTimeout(90_000)

    async function captureReplayPlaying(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(400)

      const btn = page.locator('.replay').first()
      if (await btn.count() === 0) {
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      }

      await btn.scrollIntoViewIfNeeded()
      // Inject playing state via DOM class (no live audio needed).
      await page.evaluate(() => document.querySelector('.replay')?.classList.add('replay--playing'))
      await page.waitForTimeout(200)
      const buf = await page.screenshot({ fullPage: false })
      // Clean up injected class.
      await page.evaluate(() => document.querySelector('.replay')?.classList.remove('replay--playing'))
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'replay-playing',
      () => captureReplayPlaying(C_URL),
      () => captureReplayPlaying(T1_URL),
    )
    assertDiff('replay-playing', diffRatio)
  })

  // ── Screen 11 (new): quiz-fill-blank ───────────────────────────────────
  // The fill-blank blank (.quiz-blank) in a quiz question sentence.
  // Tries to find and open a quiz with a fill-blank question from history.
  // Falls back to injecting a .quiz-sentence + .quiz-blank into the page DOM
  // so the CSS is always exercised even without a matching quiz in history.
  test('quiz-fill-blank — fill-blank blank alignment in quiz sentence', async () => {
    test.setTimeout(90_000)

    async function captureQuizFillBlank(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)

      // Wait for WS history message.
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)

      // Try: open the first quiz entry in history and check for a fill-blank.
      let foundBlank = false
      const quizEntry = page.locator('.quiz-entry').first()
      if (await quizEntry.count() > 0) {
        await quizEntry.scrollIntoViewIfNeeded()
        await quizEntry.click()
        await page.waitForSelector('.quiz-overlay', { timeout: 8_000 }).catch(() => {})
        await page.waitForTimeout(500)
        if (await page.locator('.quiz-blank').count() > 0) {
          foundBlank = true
          await page.locator('.quiz-blank').first().scrollIntoViewIfNeeded()
          await page.waitForTimeout(200)
        }
      }

      if (!foundBlank) {
        // Fallback: inject a .quiz-sentence with a .quiz-blank directly so the
        // CSS alignment is always tested regardless of history state.
        await page.evaluate(() => {
          const el = document.createElement('div')
          el.id = '__visual-gate-fill-blank'
          el.style.cssText = [
            'position:fixed',
            'bottom:40%',
            'left:50%',
            'transform:translateX(-50%)',
            'background:var(--bg,#fff)',
            'padding:1.5rem 2rem',
            'z-index:9999',
            'border-radius:8px',
            'box-shadow:0 2px 8px rgba(0,0,0,.12)',
            'max-width:360px',
            'text-align:left',
          ].join(';')
          el.innerHTML = [
            '<div class="quiz-sentence">',
            'Mir geht’s gut! Was machen wir jetzt — noch ein Quiz,',
            ' oder einfach <span class="quiz-blank">___</span>?',
            '</div>',
          ].join('')
          document.body.appendChild(el)
        })
        await page.waitForTimeout(400)
      }

      const buf = await page.screenshot({ fullPage: false })

      // Clean up injected element.
      await page.evaluate(() => {
        document.getElementById('__visual-gate-fill-blank')?.remove()
      })

      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'quiz-fill-blank',
      () => captureQuizFillBlank(C_URL),
      () => captureQuizFillBlank(T1_URL),
    )
    assertDiff('quiz-fill-blank', diffRatio)
  })

  // ── Screen 12: replay-finished ──────────────────────────────────────────
  // The play button after audio ends — must return to idle style without
  // requiring a scroll.  Injects then removes .replay--playing to simulate
  // playback ending; asserts the button is back to the accent-ring idle style.
  test('replay-finished — play button after audio ends (no scroll needed)', async () => {
    test.setTimeout(90_000)

    async function captureReplayFinished(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(400)

      const btn = page.locator('.replay').first()
      if (await btn.count() === 0) {
        const buf = await page.screenshot({ fullPage: false })
        await ctx.close(); await browser.close()
        return buf
      }

      await btn.scrollIntoViewIfNeeded()
      // Simulate: add playing class → remove it (simulates playback ending).
      await page.evaluate(() => document.querySelector('.replay')?.classList.add('replay--playing'))
      await page.waitForTimeout(100)
      await page.evaluate(() => document.querySelector('.replay')?.classList.remove('replay--playing'))
      // No scroll — button should be visually idle without scrolling.
      await page.waitForTimeout(200)
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'replay-finished',
      () => captureReplayFinished(C_URL),
      () => captureReplayFinished(T1_URL),
    )
    assertDiff('replay-finished', diffRatio)
  })

  // ── Screen 13: exercise-flashcard ─────────────────────────────────────────
  // A flashcard-matching exercise in history. Guards the card-within-card
  // regression: in C the flashcard is a full-width standalone turn with no
  // outer bubble; T1 must render identically.
  // Falls back to latest history if no flashcard found.
  test('exercise-flashcard — flashcard-matching exercise in history', async () => {
    test.setTimeout(90_000)

    async function captureExercise(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      const widget = page.locator('.fc-widget').first()
      if (await widget.count() > 0) {
        await widget.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(300)
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'exercise-flashcard',
      () => captureExercise(C_URL),
      () => captureExercise(T1_URL),
    )
    assertDiff('exercise-flashcard', diffRatio)
  })

  // ── Screen 14: exercise-gender-pick ──────────────────────────────────────
  // A gender-pick exercise in history. Same card-within-card guard.
  test('exercise-gender-pick — gender-pick exercise in history', async () => {
    test.setTimeout(90_000)

    async function captureGenderPick(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      const widget = page.locator('.gp-widget').first()
      if (await widget.count() > 0) {
        await widget.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(300)
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'exercise-gender-pick',
      () => captureGenderPick(C_URL),
      () => captureGenderPick(T1_URL),
    )
    assertDiff('exercise-gender-pick', diffRatio)
  })

  // ── Screen 15: exercise-freeform ─────────────────────────────────────────
  // A flashcard-freeform (translate) exercise in history.
  test('exercise-freeform — flashcard-freeform exercise in history', async () => {
    test.setTimeout(90_000)

    async function captureFreeform(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)
      const widget = page.locator('.fcf-widget').first()
      if (await widget.count() > 0) {
        await widget.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
        await page.waitForTimeout(300)
      }
      const buf = await page.screenshot({ fullPage: false })
      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'exercise-freeform',
      () => captureFreeform(C_URL),
      () => captureFreeform(T1_URL),
    )
    assertDiff('exercise-freeform', diffRatio)
  })

  // ── Screen 16: exercise-fill-blank-results ────────────────────────────────
  // A completed fill-blank results card (.fb-widget.fb-result) in history.
  // Guards the open-topped frame regression: T1 must show a closed rounded
  // frame with the IRIS label as the seamless top cap (same as C).
  // Falls back to injecting a synthetic .fb-result card if none in history.
  test('exercise-fill-blank-results — fill-blank results top-cap in history', async () => {
    test.setTimeout(90_000)

    async function captureFbResults(url: string): Promise<Buffer> {
      const { browser, ctx, page } = await openPage(url)
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>)
          .some((m) => m.type === 'history'),
        { timeout: 20_000 },
      ).catch(() => {})
      await page.waitForTimeout(1_500)

      // Look for a completed fill-blank results widget in history.
      const fbResult = page.locator('.fb-widget.fb-result').first()
      if (await fbResult.count() > 0) {
        await fbResult.scrollIntoViewIfNeeded()
        await page.waitForTimeout(400)
      } else {
        // Fallback: inject a synthetic fb-result card to test CSS top-cap.
        await page.evaluate(() => {
          const wrapper = document.createElement('div')
          wrapper.id = '__visual-gate-fb-result'
          wrapper.className = 'turn turn-assistant'
          wrapper.style.cssText = 'margin:1rem 0;'
          wrapper.innerHTML = [
            '<div class="role">Iris</div>',
            '<div class="fb-widget fb-result" role="region" aria-label="Fill in the blank results">',
            '  <div class="fb-score-wrap">',
            '    <span class="fb-score-big">2 / 3</span>',
            '    <span class="fb-score-sub">correct</span>',
            '  </div>',
            '  <div class="fb-result-rows">',
            '    <div class="fb-result-row fb-result-row-ok">',
            '      <div class="fb-result-sentence">Das ist ein <strong>Hund</strong>.</div>',
            '    </div>',
            '    <div class="fb-result-row fb-result-row-wrong">',
            '      <div class="fb-result-sentence">Ich kaufe <strong>Brot</strong>.</div>',
            '      <div class="fb-result-answer-row">',
            '        <span class="fb-result-yours">Käse</span>',
            '        <span> → </span>',
            '        <span class="fb-result-correct">Brot</span>',
            '      </div>',
            '    </div>',
            '  </div>',
            '</div>',
          ].join('')
          const container = document.querySelector('.conversation, .chat-wrap, main') ?? document.body
          container.prepend(wrapper)
          wrapper.scrollIntoView({ block: 'center' })
        })
        await page.waitForTimeout(400)
      }

      const buf = await page.screenshot({ fullPage: false })

      // Clean up injected element.
      await page.evaluate(() => {
        document.getElementById('__visual-gate-fb-result')?.remove()
      })

      await ctx.close(); await browser.close()
      return buf
    }

    const { diffRatio } = await captureAndDiff(
      'exercise-fill-blank-results',
      () => captureFbResults(C_URL),
      () => captureFbResults(T1_URL),
    )
    assertDiff('exercise-fill-blank-results', diffRatio)
  })

})
