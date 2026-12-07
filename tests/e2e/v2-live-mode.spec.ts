/**
 * iris v2 parity test — live mode (server-VAD real-time STT).
 *
 * Verifies that the "go live" button exists, can be clicked, and
 * that the DO responds with live_started / live_closed messages.
 *
 * Uses ?v2=1 override to bypass the closed iris-architecture-v2 weblab gate.
 *
 * Live mode requires a real microphone (or fake audio device). This test
 * uses --use-fake-device-for-media-stream so getUserMedia() succeeds without
 * physical hardware. The fake device sends silence, which is enough to verify
 * the protocol handshake (live_start → live_started).
 *
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
 * Run: npx playwright test tests/e2e/v2-live-mode.spec.ts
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

const V2_URL = `${SITE}/?v2=1`
const SCREENSHOTS_DIR = path.resolve(__dir, 'screenshots')
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

/** Wait for the v2 WS to reach OPEN state. */
async function waitForV2Connect(
  page: import('@playwright/test').Page,
  timeoutMs = 30_000,
): Promise<void> {
  await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('v2 WS never reached OPEN state within timeout')
}

// ============================================================
// Test: live mode button exists and protocol handshake works.
// ============================================================

test('v2 live mode — button exists, start/stop handshake', async () => {
  test.setTimeout(90_000)
  const runDir = makeRunDir('v2-live-mode')

  // Launch with fake mic (no real microphone needed).
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: runDir, size: { width: 390, height: 844 } },
  })
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.site',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)

  try {
    await waitForV2Connect(page)
    console.log('[v2-live-mode] WS connected')

    // --- Verify go-live button exists in idle state ---
    // Footer idles with two buttons: hold-to-talk (left) and go-live (.live-toggle, right).
    const goLiveBtn = page.locator('.live-toggle').first()
    const liveBtnExists: boolean = await goLiveBtn.isVisible().catch(() => false)
    console.log(`[v2-live-mode] go-live button visible: ${liveBtnExists}`)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'v2-live-mode-initial.png'),
    })

    if (!liveBtnExists) {
      // If button is not found, fail with a helpful message.
      saveRunSummary(runDir, {
        test: 'v2-live-mode',
        liveBtnExists: false,
        result: 'FAIL',
        note: 'No .live-toggle button found in v2 footer — live mode not wired up',
      })
      expect(liveBtnExists, 'go-live button (.live-toggle) exists in v2 footer').toBeTruthy()
      return
    }

    // --- Click go live (simulate user activation via page.mouse) ---
    const box = await goLiveBtn.boundingBox()
    if (!box) throw new Error('live button has no bounding box')
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.up()
    console.log('[v2-live-mode] clicked go live')

    // Wait up to 20s for live_started message from server.
    const liveStarted: boolean = await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'live_started',
        ),
      { timeout: 20_000 },
    ).then(() => true).catch(() => false)
    console.log(`[v2-live-mode] live_started received: ${liveStarted}`)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'v2-live-mode-active.png'),
    })

    // After live_started, footer should show: left = "end call" (.mic-live), right = "live ●" (.live-toggle-on).
    // This matches C (IrisAppV1) exactly.
    const endCallVisible: boolean = await page.evaluate(
      () => !!document.querySelector('footer .mic-live'),
    )
    const livePillVisible: boolean = await page.evaluate(
      () => !!document.querySelector('footer .live-toggle-on'),
    )
    console.log(`[v2-live-mode] end call button visible: ${endCallVisible}, live-pill visible: ${livePillVisible}`)

    // --- Click end call to stop live mode ---
    if (endCallVisible) {
      const endCallBtn = page.locator('footer .mic-live').first()
      const endBox = await endCallBtn.boundingBox()
      if (endBox) {
        await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2)
        await page.mouse.down()
        await page.mouse.up()
        console.log('[v2-live-mode] clicked end call')
      }

      // Wait for live_closed message.
      const liveClosed: boolean = await page.waitForFunction(
        () =>
          ((window as any).__irisMessages as Array<{ type?: string }>).some(
            (m) => m.type === 'live_closed',
          ),
        { timeout: 10_000 },
      ).then(() => true).catch(() => false)
      console.log(`[v2-live-mode] live_closed received: ${liveClosed}`)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'v2-live-mode-after-stop.png'),
      })

      saveRunSummary(runDir, {
        test: 'v2-live-mode',
        liveBtnExists,
        liveStarted,
        endCallVisible,
        livePillVisible,
        liveClosed,
        result: liveStarted && liveClosed ? 'PASS' : 'FAIL',
      })

      expect(liveStarted, 'server responded with live_started').toBeTruthy()
      expect(endCallVisible, 'end call button (.mic-live) visible in live state').toBeTruthy()
      expect(livePillVisible, 'live pill (.live-toggle-on) visible in live state').toBeTruthy()
      expect(liveClosed, 'server sent live_closed after end call').toBeTruthy()
    } else {
      // live_started came from server but UI didn't update — could be a state bug
      saveRunSummary(runDir, {
        test: 'v2-live-mode',
        liveBtnExists,
        liveStarted,
        endCallVisible: false,
        livePillVisible,
        result: liveStarted ? 'PARTIAL' : 'FAIL',
        note: 'live_started received but end-call button not shown',
      })
      expect(liveStarted, 'server responded with live_started').toBeTruthy()
      expect(endCallVisible, 'end call button (.mic-live) shown when live is active').toBeTruthy()
    }
    console.log('[v2-live-mode] PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})
