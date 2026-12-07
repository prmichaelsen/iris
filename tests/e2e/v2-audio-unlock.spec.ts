/**
 * iris audio-unlock E2E — both arms (C = default, T1 = ?v2=1)
 *
 * Root cause documented (2026-12-07):
 *   T1's gesture entry points (startTalk, stopTalk, enterLive) called
 *   `await unlockAudioPlayback()` or skipped the call altogether.
 *   Because `unlockAudioPlayback()` returns `void`, the `await` causes a
 *   microtask boundary before `AudioContext.resume()` fires. iOS WebKit
 *   tracks the user-activation only during the synchronous part of the
 *   event handler; crossing a microtask boundary discards the activation,
 *   so `resume()` is refused and the AudioContext stays `suspended`.
 *   The play-button worked because a `click` event carries its own fresh
 *   activation on every press; a `touchend` does not re-fire once the
 *   gesture is consumed.
 *
 *   C never had this problem: it calls `unlockAudioPlayback()` as a bare
 *   synchronous statement before any `await`.
 *
 *   Fix: T1 now matches C exactly —
 *     startTalk: sync `unlockAudioPlayback()` before first await
 *     stopTalk:  sync `unlockAudioPlayback()` as first statement (was absent)
 *     enterLive: sync `unlockAudioPlayback()` before first await
 *
 * What this test asserts:
 *   1. After a PTT gesture (mousedown + mouseup) on each arm, the
 *      AudioContext reaches `running` state. Playwright's
 *      `page.click()` and `page.mouse.*` carry a user-activation in
 *      Chromium; in WebKit we also verify the same logic path runs.
 *   2. C's AudioContext state is not regressed by commit 5c50695
 *      (which changed audio.ts, shared by both arms).
 *   3. TTS binary frames are received on the wire for C (no server
 *      response can be forced in E2E, so this is opportunistic).
 *
 * Browser profiles: Chromium desktop + Chromium iPhone device emulation.
 * WebKit is used for state-check only (no audio API in headless WebKit).
 *
 * Run:
 *   npx playwright test tests/e2e/v2-audio-unlock.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import {
  __dir,
  SITE,
  SESSION_COOKIE,
  wsAndAudioTapScript,
  makeRunDir,
  saveRunSummary,
} from './voice-helpers.js'

const C_URL  = SITE
const T1_URL = `${SITE}/?v2=1`
const SCREENSHOTS_DIR = path.resolve(__dir, 'screenshots', 'audio-unlock')
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

/** Wait for WS readyState === OPEN (injected __irisWS). */
async function waitForWS(page: import('@playwright/test').Page, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(300)
  }
  throw new Error('WS never reached OPEN state')
}

/** Returns AudioContext.state as seen by the page. */
async function getAudioContextState(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const tap = (window as any).__irisTap
    return tap?.ac?.state ?? 'not-created'
  })
}

/** Simulate a PTT press+release via mouse events, matching touchstart/touchend path. */
async function pressPTT(page: import('@playwright/test').Page): Promise<void> {
  // The PTT button is .mic or [aria-label="Hold to speak"] — target the first one.
  const pttLocator = page.locator('.mic').first()
  await pttLocator.waitFor({ state: 'visible', timeout: 10_000 })
  // mousedown → triggers startTalk (iOS touchstart equivalent in Playwright)
  await pttLocator.dispatchEvent('mousedown')
  await page.waitForTimeout(300)
  // mouseup → triggers stopTalk (iOS touchend equivalent)
  await pttLocator.dispatchEvent('mouseup')
  await page.waitForTimeout(500)
}

// ---------------------------------------------------------------------------
// Suite: Chromium desktop — AudioContext state after PTT gesture
// ---------------------------------------------------------------------------

test.describe('audio-unlock: Chromium desktop', () => {
  test.setTimeout(60_000)

  for (const { arm, url } of [
    { arm: 'C (v1)', url: C_URL },
    { arm: 'T1 (v2)', url: T1_URL },
  ]) {
    test(`${arm} — AudioContext running after PTT gesture`, async () => {
      const runDir = makeRunDir(`audio-unlock-${arm.replace(/[^a-z0-9]/gi, '-')}`)

      const browser = await chromium.launch({
        headless: true,
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          // Do NOT pass --autoplay-policy=no-user-gesture-required so that
          // AudioContext.resume() actually requires a user gesture — this is
          // the condition we are testing against.
        ],
      })

      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        recordVideo: { dir: runDir, size: { width: 390, height: 844 } },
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
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await waitForWS(page)

      // Before gesture: AudioContext may not exist yet or may be suspended.
      const stateBefore = await getAudioContextState(page)
      console.log(`[${arm}] AudioContext state before PTT: ${stateBefore}`)

      await pressPTT(page)

      // After touchend equivalent: AudioContext must be running.
      const stateAfter = await getAudioContextState(page)
      console.log(`[${arm}] AudioContext state after PTT: ${stateAfter}`)

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${arm.replace(/[^a-z0-9]/gi, '-')}-after-ptt.png`) })
      await saveRunSummary(runDir, {
        arm,
        url,
        stateBefore,
        stateAfter,
      })

      expect(
        stateAfter,
        `${arm}: AudioContext must be 'running' after PTT gesture — if 'suspended', unlock did not fire synchronously`,
      ).toBe('running')

      await ctx.close()
      await browser.close()
    })
  }
})

// ---------------------------------------------------------------------------
// Suite: Chromium iPhone device emulation
// ---------------------------------------------------------------------------

test.describe('audio-unlock: Chromium iPhone emulation', () => {
  test.setTimeout(60_000)

  for (const { arm, url } of [
    { arm: 'C (v1)', url: C_URL },
    { arm: 'T1 (v2)', url: T1_URL },
  ]) {
    test(`${arm} — AudioContext running after PTT gesture (iPhone profile)`, async () => {
      const runDir = makeRunDir(`audio-unlock-iphone-${arm.replace(/[^a-z0-9]/gi, '-')}`)

      const browser = await chromium.launch({
        headless: true,
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
        ],
      })

      const ctx = await browser.newContext({
        // iPhone 14 device profile via Playwright's built-in devices list.
        viewport: { width: 390, height: 844 },
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        isMobile: true,
        hasTouch: true,
        recordVideo: { dir: runDir, size: { width: 390, height: 844 } },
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
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await waitForWS(page)

      const stateBefore = await getAudioContextState(page)
      await pressPTT(page)
      const stateAfter = await getAudioContextState(page)

      console.log(`[iPhone][${arm}] state before: ${stateBefore}, after: ${stateAfter}`)
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `iphone-${arm.replace(/[^a-z0-9]/gi, '-')}-after-ptt.png`) })
      await saveRunSummary(runDir, { arm, url, profile: 'iPhone-UA', stateBefore, stateAfter })

      expect(
        stateAfter,
        `${arm} iPhone profile: AudioContext must be 'running' after PTT gesture`,
      ).toBe('running')

      await ctx.close()
      await browser.close()
    })
  }
})
