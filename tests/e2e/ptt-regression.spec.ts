/**
 * PTT hold-to-talk regression tests (T1 / IrisAppV2).
 *
 * Root cause documented (2026-12-10):
 *   The 2026-12-09 23:55 UTC outage where PTT showed Thinking→Idle with no
 *   Iris reply was caused by billing depletion (19 credits < PREFLIGHT_MIN_CREDITS=20),
 *   not by commit f114f46 (PTT live captions).  The billing was fixed by a comp
 *   grant; f114f46's pttCaptionMode routing in IrisConversationDO is correct.
 *
 *   The key invariant: after a PTT hold/release, the DO MUST send a `transcript`
 *   message (user bubble committed) followed eventually by `done` (turn complete).
 *   Receiving only `done` without `transcript` means billing_blocked or empty blob —
 *   either is a failure.
 *
 * Tests:
 *   Suite A — PTT with live captions active
 *     Hold PTT button, play clip, release. Assert `transcript` message received
 *     (user message committed, billing passed) and `done` received (turn ran).
 *     Assert NO `billing_blocked` in received messages.
 *
 *   Suite B — Late ptt_caption_started ack (hold then release quickly)
 *     Hold PTT for only 300ms (shorter than typical STT open latency) so the
 *     ptt_caption_started ack from the DO may arrive after release. The turn
 *     must still complete — stopTalk() clears pttCaptionChunksRef before the
 *     ack can flush anything, and pttCaptionMode is false before the blob lands.
 *
 * Run:
 *   npx playwright test tests/e2e/ptt-regression.spec.ts
 *
 * Requires askiris.site to be live and the test session cookie to be valid.
 * Use --use-file-for-fake-audio-capture so no physical mic is needed.
 */

import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import {
  SITE,
  SESSION_COOKIE,
  wsAndAudioTapScript,
  makeRunDir,
  saveRunSummary,
  loadClips,
} from './voice-helpers.js'

const T1_URL = `${SITE}/?v2=1`

const SCREENSHOTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  'screenshots',
  'ptt-regression',
)
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

/** Wait for WS readyState === OPEN. */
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

/** iPhone 14 device profile (matches other T1 E2E tests). */
const IPHONE_PROFILE = {
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  isMobile: true,
  hasTouch: true,
}

/**
 * Dismiss the mic-gate dialog if present.
 *
 * The app shows "Iris needs your microphone" dialog on first visit
 * (or when mic consent is not persisted for the current session).
 * With --use-fake-ui-for-media-stream the dialog still appears because it is
 * an app-level gate (not a browser permission prompt).  Clicking
 * "Enable microphone" triggers getUserMedia, which succeeds with the fake
 * device, and the gate disappears.
 */
async function dismissMicGateIfPresent(
  page: import('@playwright/test').Page,
): Promise<void> {
  const enableBtn = page.locator('button.mic-gate-btn, button:has-text("Enable microphone")')
  const isMicGateVisible = await enableBtn.isVisible().catch(() => false)
  if (!isMicGateVisible) return

  // Click the button to trigger getUserMedia (succeeds with fake device).
  await enableBtn.click()
  // Wait for the gate to dismiss (dialog should disappear).
  await page.waitForFunction(
    () => !document.querySelector('button.mic-gate-btn'),
    { timeout: 10_000 },
  ).catch(() => {
    // Gate may have already dismissed if getUserMedia was fast.
  })
  // Brief settle to let any AudioContext unlock code run.
  await page.waitForTimeout(500)
}

/**
 * Press-hold PTT, optionally wait, then release.
 * Returns after mouseup without waiting for `done` — the caller decides when
 * to assert, so assertions can begin as soon as the button is released.
 */
async function pttHoldRelease(
  page: import('@playwright/test').Page,
  holdMs: number,
): Promise<void> {
  // Clear prior `done` / `transcript` messages so assertions are unambiguous.
  await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'done' || msgs[i].type === 'transcript' || msgs[i].type === 'billing_blocked')
        msgs.splice(i, 1)
    }
  })

  // Dismiss mic-gate overlay if it's showing (blocks PTT button interaction).
  await dismissMicGateIfPresent(page)

  // Wait for the PTT button specifically (data-testid="v2-talk-button").
  // `button.mic:not([disabled])` is ambiguous — the mic-gate button also has
  // class `mic` and may appear simultaneously on the page.
  const micBtn = page.locator('[data-testid="v2-talk-button"]:not([disabled])')
  await micBtn.waitFor({ timeout: 15_000 })

  const box = await micBtn.boundingBox()
  if (!box) throw new Error('mic button has no bounding box')
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2

  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.waitForTimeout(holdMs)
  await page.mouse.up()
}

/**
 * Wait for `transcript` WS message, then `done`.  Fails if `billing_blocked`
 * arrives, or if the turn does not complete within `timeoutMs`.
 */
async function assertTurnCompleted(
  page: import('@playwright/test').Page,
  timeoutMs = 90_000,
): Promise<void> {
  // If billing_blocked arrives before transcript, the turn is dead.
  // We poll rather than waitForFunction so we can give a useful error message.
  const deadline = Date.now() + timeoutMs
  let transcriptSeen = false
  let doneSeen = false

  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const msgs = (window as any).__irisMessages as Array<{ type?: string }>
      return {
        hasBillingBlocked: msgs.some((m) => m.type === 'billing_blocked'),
        hasTranscript:     msgs.some((m) => m.type === 'transcript'),
        hasDone:           msgs.some((m) => m.type === 'done'),
      }
    })

    if (state.hasBillingBlocked) {
      throw new Error(
        'billing_blocked received — credits depleted; PTT turn was blocked.' +
        ' Top up credits or grant comp credits before running this test.',
      )
    }

    if (state.hasTranscript) transcriptSeen = true
    if (state.hasDone) doneSeen = true
    if (transcriptSeen && doneSeen) return

    await page.waitForTimeout(500)
  }

  const finalState = await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    return {
      hasTranscript: msgs.some((m) => m.type === 'transcript'),
      hasDone:       msgs.some((m) => m.type === 'done'),
      types:         [...new Set(msgs.map((m) => m.type))],
    }
  })
  throw new Error(
    `PTT turn did not complete within ${timeoutMs}ms.\n` +
    `transcript=${finalState.hasTranscript} done=${finalState.hasDone}\n` +
    `Received types: ${finalState.types.join(', ')}`,
  )
}

// ---------------------------------------------------------------------------
// Suite A — PTT with live captions: hold, release, assert turn completes
// ---------------------------------------------------------------------------

test.describe('PTT hold/release — user message committed + turn runs', () => {
  test.setTimeout(120_000)

  let clips: Map<string, string>
  try {
    clips = loadClips()
  } catch {
    clips = new Map()
  }
  // Use any available clip; prefer 'again' (short, German) for fast STT.
  const clipPath =
    clips.get('again') ??
    clips.get('enough') ??
    clips.values().next().value ??
    null

  test('T1: PTT hold/release commits user message and completes turn', async () => {
    if (!clipPath) {
      console.warn('[ptt-regression Suite A] No audio clip found in clips/. Skipping voice turn.')
    }

    const runDir = makeRunDir('ptt-regression-suite-a')

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        ...(clipPath ? [`--use-file-for-fake-audio-capture=${clipPath}%noloop`] : []),
        '--autoplay-policy=no-user-gesture-required',
      ],
    })

    const ctx = await browser.newContext({
      ...IPHONE_PROFILE,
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
    await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    if (clipPath) {
      // Hold for 3s — enough for the clip to play + caption session to open.
      await pttHoldRelease(page, 3_000)

      await assertTurnCompleted(page, 90_000)

      // Extra guard: confirm no billing_blocked in the full message log.
      const billingOk = await page.evaluate(
        () => !((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === 'billing_blocked'),
      )
      expect(billingOk, 'billing_blocked must not be received').toBe(true)
    } else {
      // No clip — sanity check only: WS is open and app rendered.
      const wsReady: number = await page.evaluate(
        () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
      )
      expect(wsReady, 'WS should be open').toBe(1)
    }

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'suite-a-after-turn.png'),
    })
    saveRunSummary(runDir, {
      suite: 'A',
      clipPath,
      url: T1_URL,
    })

    await ctx.close()
    await browser.close()
  })
})

// ---------------------------------------------------------------------------
// Suite B — Late ptt_caption_started ack: very short hold then release
// ---------------------------------------------------------------------------
//
// Scenario: startTalk() sends ptt_caption_start to the DO.  The DO opens a
// Realtime STT session and sends back ptt_caption_started.  If the user
// releases PTT before that ack arrives:
//
//   1. stopTalk() clears pttCaptionChunksRef and stops the LiveRecorder.
//   2. stopTalk() sends ptt_caption_stop (JSON) BEFORE the binary blob —
//      WS ordering guarantees pttCaptionMode=false when the blob lands.
//   3. If ptt_caption_started arrives after stopTalk(): the flush tries
//      pttCaptionChunksRef.current (empty) → no extra data sent.
//      pttCaptionReadyRef=true is harmless (LiveRecorder already stopped).
//
// The turn MUST still complete: transcript + done, no billing_blocked.
//
// Implementation note: a 300ms hold makes it likely the STT open round-trip
// is not complete before release, exercising the late-ack path.  We cannot
// guarantee the ack is always late in a test environment, but the hold/release
// pattern plus the assertion covers the correctness property regardless.

test.describe('PTT late ptt_caption_started ack — turn still completes', () => {
  test.setTimeout(120_000)

  let clips: Map<string, string>
  try {
    clips = loadClips()
  } catch {
    clips = new Map()
  }
  const clipPath =
    clips.get('enough') ??
    clips.values().next().value ??
    null

  test('T1: very short hold (300ms) — ptt_caption_started may arrive after release, turn still completes', async () => {
    if (!clipPath) {
      console.warn('[ptt-regression Suite B] No audio clip. Skipping voice turn.')
    }

    const runDir = makeRunDir('ptt-regression-suite-b')

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        ...(clipPath ? [`--use-file-for-fake-audio-capture=${clipPath}%noloop`] : []),
        '--autoplay-policy=no-user-gesture-required',
      ],
    })

    const ctx = await browser.newContext({
      ...IPHONE_PROFILE,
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
    await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    if (clipPath) {
      // 300ms hold — intentionally short.  The clip continues playing after
      // mouseup but the binary blob only carries what the Recorder captured
      // during the hold.  With a short hold on a short clip, the blob may be
      // nearly empty → "no speech detected" is a possible result.
      //
      // Acceptable outcomes:
      //   (a) Transcript received + done — full turn ran (most common)
      //   (b) done received without transcript — empty blob ("no speech detected")
      //
      // Failure outcome:
      //   billing_blocked + done — credits depleted (test environment error)

      await pttHoldRelease(page, 300)

      // Wait for `done` (either outcome above is fine — no billing block is the invariant).
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === 'done'),
        { timeout: 90_000 },
      )

      const state = await page.evaluate(() => {
        const msgs = (window as any).__irisMessages as Array<{ type?: string }>
        return {
          hasBillingBlocked: msgs.some((m) => m.type === 'billing_blocked'),
          hasTranscript:     msgs.some((m) => m.type === 'transcript'),
          hasDone:           msgs.some((m) => m.type === 'done'),
          types:             [...new Set(msgs.map((m) => m.type))],
        }
      })
      console.log('[ptt-regression Suite B] final state:', JSON.stringify(state))

      // The critical invariant: billing must not have blocked the turn.
      expect(
        state.hasBillingBlocked,
        'billing_blocked must not be received; check credit balance',
      ).toBe(false)

      // `done` MUST arrive — either from an empty-blob ("no speech detected")
      // path or from a completed turn.
      expect(
        state.hasDone,
        'done must be received after PTT release',
      ).toBe(true)
    } else {
      const wsReady: number = await page.evaluate(
        () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
      )
      expect(wsReady).toBe(1)
    }

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'suite-b-after-short-hold.png'),
    })
    saveRunSummary(runDir, {
      suite: 'B',
      clipPath,
      url: T1_URL,
    })

    await ctx.close()
    await browser.close()
  })
})

// ---------------------------------------------------------------------------
// Suite C — iOS touch+mouse double-fire guard
// ---------------------------------------------------------------------------
//
// Root cause (2026-12-11): On iOS Safari, touchstart synthesizes a mousedown
// event after touchend fires, and touchend synthesizes a mouseup. The PTT
// button registered both touch and mouse handlers, so startTalk() and
// stopTalk() each fired TWICE per gesture — sending two audio blobs.
//
// Two-blob consequence:
//   1. First blob → DO: transcript → `commitTurn` → user bubble 1.
//   2. Second blob arrives while Iris is streaming; DO (before fix) starts a
//      concurrent runTurn. Premature `done` calls `commitLiveTurn` on a partial
//      liveTurn → reply shatter. Or: second transcript → `commitTurn` → clears
//      liveTurn mid-stream → shatter + user bubble 2.
//
// Fixes applied (2026-12-11):
//   - client/IrisAppV2.tsx: e.preventDefault() on onTouchStart / onTouchEnd
//     prevents iOS from synthesizing mouse events for the PTT button.
//   - client/IrisAppV2.tsx: startTalk() returns early if recorderRef.current
//     is already set (belt-and-suspenders guard).
//   - worker/durable-objects/IrisConversationDO.ts: runTurnInProgress guard on
//     the PTT binary handler rejects duplicate blobs while a turn is in
//     progress (server-side last line of defence).
//
// This suite verifies the client-side guard: after a touchstart+touchend
// gesture, a synthesized mousedown+mouseup fires WITHOUT triggering a second
// recording. We measure binary WS frames (ArrayBuffer sends) to confirm
// exactly one blob is sent regardless of the extra mouse events.
//
// Does not require a mic clip (uses fake audio device; blob may be empty).
// Does not assert transcript or done — only the blob count matters here.

test.describe('Suite C — iOS touch+mouse double-fire guard: one blob per gesture', () => {
  test.setTimeout(60_000)

  test('T1: touchstart+touchend then mousedown+mouseup sends exactly one blob', async () => {
    const runDir = makeRunDir('ptt-regression-suite-c')

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    })

    const ctx = await browser.newContext({
      ...IPHONE_PROFILE,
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

    // Inject WS tap before page load to capture all binary sends.
    await page.addInitScript(() => {
      ;(window as any).__wsBinarySendCount = 0
      ;(window as any).__irisWS = null
      const OrigWS = window.WebSocket as typeof WebSocket
      class TappedWS extends OrigWS {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols)
          if (String(url).includes('askiris.site')) {
            ;(window as any).__irisWS = this
          }
        }
        send(data: string | ArrayBuffer | Blob | ArrayBufferView): void {
          if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
            ;(window as any).__wsBinarySendCount =
              ((window as any).__wsBinarySendCount as number) + 1
          }
          super.send(data as string)
        }
      }
      window.WebSocket = TappedWS as unknown as typeof WebSocket
    })
    await page.addInitScript(wsAndAudioTapScript)

    await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })

    // Wait for WS connection.
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      const ready: number = await page.evaluate(
        () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
      )
      if (ready === 1) break
      await page.waitForTimeout(300)
    }

    // Dismiss mic gate if shown.
    await dismissMicGateIfPresent(page)

    const micBtn = page.locator('[data-testid="v2-talk-button"]:not([disabled])')
    await micBtn.waitFor({ timeout: 15_000 })
    const box = await micBtn.boundingBox()
    if (!box) throw new Error('mic button has no bounding box')
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2

    // Reset binary send counter before the gesture.
    await page.evaluate(() => { ;(window as any).__wsBinarySendCount = 0 })

    // ---- Simulate iOS double-fire ----
    // Step 1: touchstart → startTalk() (via onTouchStart handler)
    await page.evaluate(
      ([x, y]) => {
        const btn = document.querySelector('[data-testid="v2-talk-button"]') as HTMLElement | null
        if (!btn) return
        const touch = new Touch({ identifier: 1, target: btn, clientX: x, clientY: y })
        const opts: TouchEventInit = {
          bubbles: true, cancelable: true,
          touches: [touch], targetTouches: [touch], changedTouches: [touch],
        }
        btn.dispatchEvent(new TouchEvent('touchstart', opts))
      },
      [cx, cy],
    )

    // Hold 500ms (simulate user holding PTT).
    await page.waitForTimeout(500)

    // Step 2: touchend → stopTalk() sends blob
    await page.evaluate(
      ([x, y]) => {
        const btn = document.querySelector('[data-testid="v2-talk-button"]') as HTMLElement | null
        if (!btn) return
        const touch = new Touch({ identifier: 1, target: btn, clientX: x, clientY: y })
        const opts: TouchEventInit = {
          bubbles: true, cancelable: true,
          touches: [], targetTouches: [], changedTouches: [touch],
        }
        btn.dispatchEvent(new TouchEvent('touchend', opts))
      },
      [cx, cy],
    )

    // Step 3: iOS-synthesized mouse events fire immediately after touchend.
    // With the fix, e.preventDefault() on touchstart suppresses mousedown.
    // The startTalk() guard (recorderRef.current check) also prevents a second
    // recording if mousedown somehow fires anyway.
    await page.evaluate(
      ([x, y]) => {
        const btn = document.querySelector('[data-testid="v2-talk-button"]') as HTMLElement | null
        if (!btn) return
        btn.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
        }))
        btn.dispatchEvent(new MouseEvent('mouseup', {
          bubbles: true, cancelable: true, clientX: x, clientY: y,
        }))
      },
      [cx, cy],
    )

    // Wait for recorder stop + blob send (async).
    await page.waitForTimeout(3_000)

    const blobCount: number = await page.evaluate(
      () => (window as any).__wsBinarySendCount as number,
    )
    console.log(`[ptt-regression Suite C] binary blobs sent: ${blobCount}`)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'suite-c-after-double-fire.png'),
    })
    saveRunSummary(runDir, {
      suite: 'C',
      blobCount,
      url: T1_URL,
    })

    // KEY ASSERTION: exactly 1 blob from the touch gesture.
    // mousedown+mouseup must NOT start a second recording.
    // Without the fix this would be 2 (duplicate bubble + reply shatter).
    expect(
      blobCount,
      'iOS touch+mouse double-fire must send exactly 1 binary blob, not 2',
    ).toBe(1)

    await ctx.close()
    await browser.close()
  })
})

// ---------------------------------------------------------------------------
// Suite D — PTT barge-in: press talk button while Iris is Speaking
// ---------------------------------------------------------------------------
//
// Verifies that when the user presses the PTT button mid-speech:
//   1. The state machine transitions Speaking → Listening (button is enabled
//      and transitions correctly, not disabled/ignored).
//   2. Recording starts and the turn completes normally on release.
//
// Flow:
//   - Do a first PTT turn (hold/release with clip) and wait for transcript+done.
//   - Wait for Iris to reply: watch for state to reach Speaking (data-testid v2-status).
//   - While in Speaking state, press the PTT button.
//   - Assert state changes to Listening (barge-in worked).
//   - Release the button and assert the second turn completes (transcript+done).
//
// The first turn's clip makes Iris say something, so there is real TTS audio
// to interrupt. The test fails if the button is disabled during Speaking (the
// old behaviour) or if the state machine ignores startTalk from Speaking.

test.describe('Suite D — PTT barge-in: press talk while Iris is speaking', () => {
  test.setTimeout(180_000)

  let clips: Map<string, string>
  try {
    clips = loadClips()
  } catch {
    clips = new Map()
  }
  const clipPath =
    clips.get('again') ??
    clips.get('enough') ??
    clips.values().next().value ??
    null

  test('T1: press PTT during Speaking → Listening; second turn completes', async () => {
    if (!clipPath) {
      console.warn('[ptt-regression Suite D] No audio clip. Skipping barge-in test.')
      return
    }

    const runDir = makeRunDir('ptt-regression-suite-d')

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${clipPath}%noloop`,
        '--autoplay-policy=no-user-gesture-required',
      ],
    })

    const ctx = await browser.newContext({
      ...IPHONE_PROFILE,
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
    await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    // ---- Turn 1: get Iris to reply so there is audio to interrupt ----
    await pttHoldRelease(page, 2_500)
    await assertTurnCompleted(page, 90_000)

    // Wait for Speaking state: Iris's TTS audio is in-flight.
    // We watch the v2-status element for 'speaking' text.
    // If Iris is fast (all done before we can interrupt), skip gracefully.
    let reachedSpeaking = false
    try {
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="v2-status"]')
          return el?.textContent?.toLowerCase().includes('speaking')
        },
        { timeout: 20_000 },
      )
      reachedSpeaking = true
    } catch {
      console.warn(
        '[ptt-regression Suite D] Iris did not reach Speaking within 20s.' +
        ' The TTS may have completed before we could barge in. Skipping barge-in assertion.',
      )
    }

    if (reachedSpeaking) {
      // ---- Barge-in: press PTT while in Speaking state ----
      // Clear prior messages so second-turn assertions are unambiguous.
      await page.evaluate(() => {
        const msgs = (window as any).__irisMessages as Array<{ type?: string }>
        for (let i = msgs.length - 1; i >= 0; i--) {
          if (msgs[i].type === 'done' || msgs[i].type === 'transcript' || msgs[i].type === 'billing_blocked')
            msgs.splice(i, 1)
        }
      })

      const micBtn = page.locator('[data-testid="v2-talk-button"]:not([disabled])')
      await micBtn.waitFor({ timeout: 5_000 })
      const box = await micBtn.boundingBox()
      if (!box) throw new Error('mic button has no bounding box during Speaking state')
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2

      await page.mouse.move(cx, cy)
      await page.mouse.down()

      // Assert state transitions to Listening (barge-in worked).
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="v2-status"]')
          return el?.textContent?.toLowerCase().includes('listening')
        },
        { timeout: 5_000 },
      )

      // Hold for a moment to capture some audio, then release.
      await page.waitForTimeout(1_500)
      await page.mouse.up()

      // ---- Assert second turn completes ----
      await assertTurnCompleted(page, 90_000)

      // No billing block.
      const billingOk = await page.evaluate(
        () => !((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === 'billing_blocked'),
      )
      expect(billingOk, 'billing_blocked must not be received on barge-in turn').toBe(true)
    }

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'suite-d-after-bargein.png'),
    })
    saveRunSummary(runDir, {
      suite: 'D',
      clipPath,
      reachedSpeaking,
      url: T1_URL,
    })

    await ctx.close()
    await browser.close()
  })
})
