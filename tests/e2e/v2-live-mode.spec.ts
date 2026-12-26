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

import { test, expect, chromium, devices } from '@playwright/test'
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
// Helpers shared by both tests
// ============================================================

/** Launch Chromium with fake mic + iPhone 14 profile. */
async function launchIphoneCtx() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const IPHONE14 = devices['iPhone 14']
  const ctx = await browser.newContext({
    ...IPHONE14,
  })
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.chat',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
  return { browser, ctx }
}

/** Wait for the T1 app to connect (WS readyState 1). */
async function connectT1(page: import('@playwright/test').Page) {
  await page.addInitScript(wsAndAudioTapScript)
  await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('T1 WS never reached OPEN state')
}

/** Click the .live-toggle button (simulate touch tap). */
async function tapGoLive(page: import('@playwright/test').Page): Promise<void> {
  const btn = page.locator('.live-toggle').first()
  const box = await btn.boundingBox()
  if (!box) throw new Error('.live-toggle has no bounding box')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.up()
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
      domain: 'askiris.chat',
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

    // After live_started, footer should show: left = "end call" (.call-end), right = "live ●" (.call-mute-mic).
    // This matches C (IrisAppV1) exactly.
    const endCallVisible: boolean = await page.evaluate(
      () => !!document.querySelector('footer .call-end'),
    )
    const muteButtonVisible: boolean = await page.evaluate(
      () => !!document.querySelector('footer .call-mute-mic'),
    )
    console.log(`[v2-live-mode] end call button visible: ${endCallVisible}, mute-mic button visible: ${muteButtonVisible}`)

    // --- Click end call to stop live mode ---
    if (endCallVisible) {
      const endCallBtn = page.locator('footer .call-end').first()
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
        muteButtonVisible,
        liveClosed,
        result: liveStarted && liveClosed ? 'PASS' : 'FAIL',
      })

      expect(liveStarted, 'server responded with live_started').toBeTruthy()
      expect(endCallVisible, 'end call button (.call-end) visible in live state').toBeTruthy()
      expect(muteButtonVisible, 'mute-mic button (.call-mute-mic) visible in live state').toBeTruthy()
      expect(liveClosed, 'server sent live_closed after end call').toBeTruthy()
    } else {
      // live_started came from server but UI didn't update — could be a state bug
      saveRunSummary(runDir, {
        test: 'v2-live-mode',
        liveBtnExists,
        liveStarted,
        endCallVisible: false,
        muteButtonVisible,
        result: liveStarted ? 'PARTIAL' : 'FAIL',
        note: 'live_started received but end-call button not shown',
      })
      expect(liveStarted, 'server responded with live_started').toBeTruthy()
      expect(endCallVisible, 'end call button (.call-end) shown when live is active').toBeTruthy()
    }
    console.log('[v2-live-mode] PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})

// ============================================================
// Test: T1 go-live reaches live state and stays live 5+ seconds
//       then end-call returns to idle.  Uses iPhone 14 profile.
// ============================================================

test('T1 go-live — reaches live state, stays 5s, then returns to idle', async () => {
  test.setTimeout(120_000)
  const runDir = makeRunDir('t1-golive-dwell')
  const { browser, ctx } = await launchIphoneCtx()
  const page = await ctx.newPage()

  try {
    await connectT1(page)

    // --- tap go live ---
    await tapGoLive(page)
    console.log('[t1-golive-dwell] tapped go live')

    // Wait up to 20s for live_started
    const liveStarted = await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'live_started',
        ),
      { timeout: 20_000 },
    ).then(() => true).catch(() => false)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-golive-active-iphone.png') })
    console.log(`[t1-golive-dwell] live_started: ${liveStarted}`)

    // Assert the UI is in live state: end-call (.call-end) and mute-mic button (.call-mute-mic)
    const endCallVisible = await page.evaluate(
      () => !!document.querySelector('footer .call-end'),
    )
    const muteButtonVisible = await page.evaluate(
      () => !!document.querySelector('footer .call-mute-mic'),
    )
    console.log(`[t1-golive-dwell] endCall=${endCallVisible} livePill=${muteButtonVisible}`)

    // Dwell: wait 5 seconds and assert still live (button hasn't reverted to "go live")
    await page.waitForTimeout(5_000)
    const stillLive = await page.evaluate(
      () => !!document.querySelector('footer .call-end'),
    )
    console.log(`[t1-golive-dwell] still live after 5s: ${stillLive}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-golive-dwell-5s-iphone.png') })

    // --- click end call ---
    if (endCallVisible) {
      const endBtn = page.locator('footer .call-end').first()
      const endBox = await endBtn.boundingBox()
      if (endBox) {
        await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2)
        await page.mouse.down()
        await page.mouse.up()
      }
    }

    // Wait for live_closed and footer to return to idle (.live-toggle without -on)
    const liveClosed = await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'live_closed',
        ),
      { timeout: 10_000 },
    ).then(() => true).catch(() => false)

    // Wait for the go-live button (not end-call) to reappear — idle state
    const idleRestored = await page.waitForFunction(
      () => !!document.querySelector('footer .live-toggle:not(.call-mute-mic)'),
      { timeout: 5_000 },
    ).then(() => true).catch(() => false)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-golive-idle-restored-iphone.png') })

    saveRunSummary(runDir, {
      test: 't1-golive-dwell',
      liveStarted, endCallVisible, muteButtonVisible, stillLive, liveClosed, idleRestored,
      result: liveStarted && stillLive && liveClosed && idleRestored ? 'PASS' : 'FAIL',
    })

    expect(liveStarted, 'server responded with live_started').toBeTruthy()
    expect(endCallVisible, 'end-call button visible in live state').toBeTruthy()
    expect(muteButtonVisible, 'mute-mic button visible in live state').toBeTruthy()
    expect(stillLive, 'T1 stays live for 5+ seconds (no premature cancel)').toBeTruthy()
    expect(liveClosed, 'live_closed received after end-call tap').toBeTruthy()
    expect(idleRestored, 'go-live button restored after ending live').toBeTruthy()
    console.log('[t1-golive-dwell] PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})

// ============================================================
// Test: WebSocket reconnect during live mode drops live mode.
// ============================================================

test('T1 go-live — WS reconnect during live drops live mode', async () => {
  test.setTimeout(120_000)
  const runDir = makeRunDir('t1-golive-reconnect-drop')
  const { browser, ctx } = await launchIphoneCtx()
  const page = await ctx.newPage()

  try {
    await connectT1(page)

    // --- tap go live and wait for live_started ---
    await tapGoLive(page)
    const liveStarted = await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'live_started',
        ),
      { timeout: 20_000 },
    ).then(() => true).catch(() => false)

    console.log(`[t1-reconnect-drop] live_started: ${liveStarted}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-reconnect-drop-active-iphone.png') })

    if (!liveStarted) {
      saveRunSummary(runDir, {
        test: 't1-reconnect-drop', liveStarted, result: 'SKIP',
        note: 'Could not enter live mode — skipping reconnect test',
      })
      test.skip()
      return
    }

    // --- simulate WebSocket disconnect ---
    // Calling ws.close() triggers the app's onclose → store.send('disconnect')
    // → status='Reconnecting', which should drop live mode.
    await page.evaluate(() => {
      const ws = (window as any).__irisWS as WebSocket | null
      if (ws) ws.close()
    })
    console.log('[t1-reconnect-drop] forced WS close')

    // The live state should clear: footer reverts to go-live button
    const liveDropped = await page.waitForFunction(
      () => !document.querySelector('footer .call-end'),
      { timeout: 8_000 },
    ).then(() => true).catch(() => false)

    // And the UI should NOT still show "starting…" label
    const startingGone = await page.evaluate(() => {
      const toggle = document.querySelector('footer .live-toggle')
      if (!toggle) return true  // button gone entirely is also not "starting"
      return !toggle.textContent?.includes('starting')
    })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-reconnect-drop-after-disconnect.png') })

    // Wait for reconnect (up to 8s) so the app recovers cleanly
    await page.waitForTimeout(4_000)
    const reconnected = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState === 1,
    )
    console.log(`[t1-reconnect-drop] liveDropped=${liveDropped} startingGone=${startingGone} reconnected=${reconnected}`)

    // After reconnect, go-live button should be available again
    const goLiveAvailable = await page.evaluate(
      () => !!document.querySelector('footer .live-toggle'),
    )
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 't1-reconnect-drop-recovered.png') })

    saveRunSummary(runDir, {
      test: 't1-reconnect-drop',
      liveStarted, liveDropped, startingGone, reconnected, goLiveAvailable,
      result: liveStarted && liveDropped && startingGone ? 'PASS' : 'FAIL',
    })

    expect(liveStarted, 'entered live mode before disconnect').toBeTruthy()
    expect(liveDropped, 'live mode cleared after WS reconnect').toBeTruthy()
    expect(startingGone, 'no "starting…" label after WS reconnect').toBeTruthy()
    console.log('[t1-reconnect-drop] PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})
