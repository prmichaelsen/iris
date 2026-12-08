/**
 * Audio path measurement: C vs T1, streaming vs blob-fallback.
 *
 * Directive (2026-12-08): measure which reply-audio path plays for C and T1
 * on desktop Chromium and WebKit iPhone device profile.  No product code
 * changes; test code only.
 *
 * Arms:
 *   C   = askiris.site          (IrisAppV1 + worker/index.ts /api/voice)
 *   T1  = askiris.site/?v2=1    (IrisAppV2 + IrisConversationDO /api/voice-v2)
 *
 * Engines:
 *   Chromium-desktop  — Chromium, default 1280×720 viewport, desktop UA
 *   WebKit-iPhone     — WebKit, iPhone 14 device profile (390×844, mobile UA)
 *
 * Input type:
 *   text_input turns via WS (all engines support this; exercises the same
 *   server-side TTS → binary-frame → AudioContext path as voice turns).
 *
 * Key metrics per turn (from __irisTap + __irisMessages):
 *   binaryFrames      — count of binary WS frames received (TTS chunks)
 *   sourcesStarted    — AudioBufferSourceNode.start() call count
 *   firstSourceCtxState — AudioContext.state at first source.start()
 *   firstSourceStartMs  — Date.now() at first source.start()
 *   doneEventMs         — Date.now() of the 'done' WS message
 *   isStreamingPath     — firstSourceStartMs < doneEventMs
 *                         (true = streaming; false = blob fallback)
 *
 * Run:
 *   npx playwright test tests/e2e/audio-path-measurement.spec.ts
 *
 * WebKit limitation: Playwright's WebKit on Linux uses GTK/WPE WebKit,
 * not Apple's iOS WebKit.  It does NOT replicate iOS autoplay-policy gates
 * or the iOS audio-session behaviour that re-suspends AudioContext after
 * getUserMedia.  Results for WebKit arms tell us whether Playwright
 * WebKit's AudioContext behaves like Chromium (both running in a
 * permissive headless environment), not whether real iPhone Safari will
 * stream or fall back.
 */

import { test, expect, chromium, webkit } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import {
  SITE,
  SESSION_COOKIE,
  wsAndAudioTapScript,
  makeRunDir,
  saveRunSummary,
  sendText,
  waitForMessage,
  loadClips,
  voiceTurn,
} from './voice-helpers.js'

const C_URL  = SITE
const T1_URL = `${SITE}/?v2=1`

const SCREENSHOTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  'screenshots',
  'audio-path-measurement',
)
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

const RESULTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '..',
  '..',
  'test-results',
  'audio-path-measurement',
)
fs.mkdirSync(RESULTS_DIR, { recursive: true })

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

/** Collect per-turn metrics from the page's tap state. */
async function collectTapMetrics(page: import('@playwright/test').Page): Promise<{
  binaryFrames: number
  sourcesStarted: number
  firstSourceCtxState: string
  firstSourceStartMs: number | null
  doneEventMs: number | null
  isStreamingPath: boolean | null
  acState: string
}> {
  return page.evaluate(() => {
    const tap = (window as any).__irisTap as {
      sourcesStarted?: number
      firstSourceCtxState?: string
      firstSourceStartMs?: number | null
      ac?: AudioContext | null
    } | null
    const msgs = ((window as any).__irisMessages ?? []) as Array<{
      type?: string
      _ts?: number
    }>
    // Use the LAST done event's timestamp (each turn has one).
    const doneEvents = msgs.filter((m) => m.type === 'done')
    const doneEventMs = doneEvents.length > 0
      ? (doneEvents[doneEvents.length - 1]._ts ?? null)
      : null

    const firstSourceStartMs = tap?.firstSourceStartMs ?? null
    const isStreamingPath =
      firstSourceStartMs !== null && doneEventMs !== null
        ? firstSourceStartMs < doneEventMs
        : null

    return {
      binaryFrames:        ((window as any).__irisBinaryFrames ?? 0) as number,
      sourcesStarted:      (tap?.sourcesStarted ?? 0) as number,
      firstSourceCtxState: (tap?.firstSourceCtxState ?? 'unknown') as string,
      firstSourceStartMs,
      doneEventMs,
      isStreamingPath,
      acState:             (tap?.ac?.state ?? 'not-created') as string,
    }
  })
}

/** Reset per-turn counters between turns in the same session. */
async function resetTurnCounters(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const tap = (window as any).__irisTap
    if (tap) {
      tap.sourcesStarted = 0
      tap.firstSourceCtxState = 'unknown'
      tap.firstSourceStartMs = null
    }
    ;(window as any).__irisBinaryFrames = 0
    // Remove prior 'done' messages so the next turn's doneEventMs is clean.
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'done') msgs.splice(i, 1)
    }
  })
}

/** iPhone 14 device profile. */
const IPHONE_PROFILE = {
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  isMobile: true,
  hasTouch: true,
}

/** Desktop 1280×720 profile. */
const DESKTOP_PROFILE = {
  viewport: { width: 1280, height: 720 },
}

// ---------------------------------------------------------------------------
// Arms table
// ---------------------------------------------------------------------------

const CHROMIUM_ARMS: Array<{ arm: string; url: string }> = [
  { arm: 'C-Chromium-desktop',  url: C_URL  },
  { arm: 'T1-Chromium-desktop', url: T1_URL },
  { arm: 'C-Chromium-iPhone',   url: C_URL  },
  { arm: 'T1-Chromium-iPhone',  url: T1_URL },
]

const WEBKIT_ARMS: Array<{ arm: string; url: string }> = [
  { arm: 'C-WebKit-iPhone',  url: C_URL  },
  { arm: 'T1-WebKit-iPhone', url: T1_URL },
]

// ---------------------------------------------------------------------------
// Chromium arms (text_input turns + voice turns where clip available)
// ---------------------------------------------------------------------------

test.describe('Audio path — Chromium arms', () => {
  test.setTimeout(180_000)

  let clips: Map<string, string>
  try { clips = loadClips() } catch { clips = new Map() }
  // A short clip that gets a 1-sentence response — minimises turn time.
  const clipPath = clips.get('enough') ?? clips.values().next().value ?? null

  for (const { arm, url } of CHROMIUM_ARMS) {
    const isIPhone = arm.includes('iPhone')

    test(`${arm} — text turns audio path`, async () => {
      const runDir = makeRunDir(arm)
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
        ...(isIPhone ? IPHONE_PROFILE : DESKTOP_PROFILE),
        recordVideo: { dir: runDir, size: { width: isIPhone ? 390 : 1280, height: isIPhone ? 844 : 720 } },
      })
      await ctx.addCookies([{
        name: 'iris_session', value: SESSION_COOKIE,
        domain: 'askiris.site', path: '/',
        httpOnly: true, secure: true, sameSite: 'Lax',
      }])

      const page = await ctx.newPage()
      await page.addInitScript(wsAndAudioTapScript)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await waitForWS(page)

      // Reset conversation for clean slate.
      await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
      await page.waitForTimeout(1_500)

      const turnResults: object[] = []

      // Turn 1 — short text
      await resetTurnCounters(page)
      await sendText(page, 'Wie sagt man "good morning" auf Deutsch?')
      await waitForMessage(page, 'done', 90_000)
      await page.waitForTimeout(500) // let playBlob finish if fallback
      const t1 = await collectTapMetrics(page)
      console.log(`[${arm}] turn 1 text:`, JSON.stringify(t1))
      turnResults.push({ turn: 1, input: 'text', ...t1 })

      // Turn 2 — another text turn
      await resetTurnCounters(page)
      await sendText(page, 'Und wie sagt man "good night"?')
      await waitForMessage(page, 'done', 90_000)
      await page.waitForTimeout(500)
      const t2 = await collectTapMetrics(page)
      console.log(`[${arm}] turn 2 text:`, JSON.stringify(t2))
      turnResults.push({ turn: 2, input: 'text', ...t2 })

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${arm}-text-turns.png`) })
      saveRunSummary(runDir, { arm, url, turns: turnResults })
      fs.writeFileSync(
        path.join(RESULTS_DIR, `${arm}-text-turns.json`),
        JSON.stringify({ arm, url, turns: turnResults }, null, 2),
      )

      // Basic assertions: server sent audio and something played.
      for (const t of [t1, t2]) {
        const info = t as typeof t1
        expect(info.binaryFrames, `${arm}: server must send TTS binary frames`).toBeGreaterThan(0)
        expect(info.sourcesStarted, `${arm}: audio must play (sourcesStarted > 0)`).toBeGreaterThan(0)
      }

      await ctx.close()
      await browser.close()
    })

    // Voice turns — Chromium only (WebKit has no fake-capture flag).
    if (clipPath) {
      test(`${arm} — voice turn audio path`, async () => {
        const runDir = makeRunDir(`${arm}-voice`)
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
          ...(isIPhone ? IPHONE_PROFILE : DESKTOP_PROFILE),
          recordVideo: { dir: runDir, size: { width: isIPhone ? 390 : 1280, height: isIPhone ? 844 : 720 } },
        })
        await ctx.addCookies([{
          name: 'iris_session', value: SESSION_COOKIE,
          domain: 'askiris.site', path: '/',
          httpOnly: true, secure: true, sameSite: 'Lax',
        }])

        const page = await ctx.newPage()
        await page.addInitScript(wsAndAudioTapScript)
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
        await waitForWS(page)

        await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
        await page.waitForTimeout(1_500)

        // Voice turn via PTT mic button.
        await resetTurnCounters(page)
        await voiceTurn(page, { holdMs: 2_500, turnTimeoutMs: 90_000 })
        await page.waitForTimeout(500)
        const vt = await collectTapMetrics(page)
        console.log(`[${arm}] voice turn:`, JSON.stringify(vt))

        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${arm}-voice-turn.png`) })
        saveRunSummary(runDir, { arm, url, turn: { input: 'voice', ...vt } })
        fs.writeFileSync(
          path.join(RESULTS_DIR, `${arm}-voice-turn.json`),
          JSON.stringify({ arm, url, turn: { input: 'voice', ...vt } }, null, 2),
        )

        expect(vt.binaryFrames, `${arm}: voice turn must receive TTS frames`).toBeGreaterThan(0)
        expect(vt.sourcesStarted, `${arm}: voice turn must play audio`).toBeGreaterThan(0)

        await ctx.close()
        await browser.close()
      })
    }
  }
})

// ---------------------------------------------------------------------------
// WebKit arms (text_input turns only — no fake mic capture on WebKit)
// ---------------------------------------------------------------------------

test.describe('Audio path — WebKit arms', () => {
  test.setTimeout(180_000)

  for (const { arm, url } of WEBKIT_ARMS) {
    test(`${arm} — text turns audio path`, async () => {
      let browser: import('@playwright/test').Browser
      try {
        browser = await webkit.launch({ headless: true })
      } catch (err) {
        console.warn(`[${arm}] WebKit launch failed: ${err}. Skipping.`)
        test.skip()
        return
      }

      const runDir = makeRunDir(arm)
      const ctx = await browser.newContext({
        ...IPHONE_PROFILE,
        recordVideo: { dir: runDir, size: { width: 390, height: 844 } },
      })
      await ctx.addCookies([{
        name: 'iris_session', value: SESSION_COOKIE,
        domain: 'askiris.site', path: '/',
        httpOnly: true, secure: true, sameSite: 'Lax',
      }])

      const page = await ctx.newPage()
      await page.addInitScript(wsAndAudioTapScript)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await waitForWS(page)

      await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
      await page.waitForTimeout(1_500)

      const turnResults: object[] = []

      await resetTurnCounters(page)
      await sendText(page, 'Wie sagt man "good morning" auf Deutsch?')
      await waitForMessage(page, 'done', 90_000)
      await page.waitForTimeout(1_000)
      const t1 = await collectTapMetrics(page)
      console.log(`[${arm}] turn 1 text:`, JSON.stringify(t1))
      turnResults.push({ turn: 1, input: 'text', ...t1 })

      await resetTurnCounters(page)
      await sendText(page, 'Und wie sagt man "good night"?')
      await waitForMessage(page, 'done', 90_000)
      await page.waitForTimeout(1_000)
      const t2 = await collectTapMetrics(page)
      console.log(`[${arm}] turn 2 text:`, JSON.stringify(t2))
      turnResults.push({ turn: 2, input: 'text', ...t2 })

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${arm}-text-turns.png`) })
      saveRunSummary(runDir, { arm, url, turns: turnResults })
      fs.writeFileSync(
        path.join(RESULTS_DIR, `${arm}-text-turns.json`),
        JSON.stringify({ arm, url, turns: turnResults }, null, 2),
      )

      // WebKit in headless: audio might not play at all (no audio device).
      // Log but don't fail on sourcesStarted — the binary frame count is the
      // signal that the server side works.
      console.log(`[${arm}] binaryFrames t1=${t1.binaryFrames} t2=${t2.binaryFrames}`)
      console.log(`[${arm}] sourcesStarted t1=${t1.sourcesStarted} t2=${t2.sourcesStarted}`)

      await ctx.close()
      await browser.close()
    })
  }
})
