/**
 * Quiz-start audio timing measurement: C vs T1.
 *
 * Directive (2026-12-08): addendum to audio-path-measurement spec.
 * A quiz-start turn has the shape: lead-in text → quiz tool call → done.
 * On real iOS, T1's blob fallback plays the lead-in only at `done`
 * (after the quiz opens), because the AudioContext is re-suspended
 * and streaming fails. This spec measures the timing on Chromium to
 * confirm whether C speaks the lead-in BEFORE the tool_start badge or
 * only after the quiz opens (done event).
 *
 * Arms: C (IrisAppV1) and T1 (IrisAppV2 / ?v2=1) on
 *   - Chromium-desktop (1280×720)
 *   - Chromium-iPhone  (Chromium + iPhone 14 UA/viewport)
 *
 * WebKit arms are skipped (no system libs on this Linux host — same
 * constraint as audio-path-measurement.spec.ts).
 *
 * Metrics per turn:
 *   firstSourceStartMs  — Date.now() at first AudioBufferSourceNode.start()
 *   toolStartMs         — Date.now() when tool_start WS message arrives
 *   toolBadgeMs         — Date.now() when tool_badge WS message arrives
 *   doneEventMs         — Date.now() when done WS message arrives
 *   isStreamingPath     — firstSourceStartMs < doneEventMs
 *   leadsToolStart      — firstSourceStartMs < toolStartMs
 *                         (true = lead-in audio played before badge appeared)
 *
 * Run:
 *   npx playwright test tests/e2e/quiz-audio-timing.spec.ts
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
  sendText,
} from './voice-helpers.js'

const C_URL  = SITE
const T1_URL = `${SITE}/?v2=1`

const SCREENSHOTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  'screenshots',
  'quiz-audio-timing',
)
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

const RESULTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '..',
  '..',
  'test-results',
  'quiz-audio-timing',
)
fs.mkdirSync(RESULTS_DIR, { recursive: true })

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

/** Reset per-turn counters between turns. */
async function resetTurnCounters(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const tap = (window as any).__irisTap
    if (tap) {
      tap.sourcesStarted = 0
      tap.firstSourceCtxState = 'unknown'
      tap.firstSourceStartMs = null
    }
    ;(window as any).__irisBinaryFrames = 0
    // Remove prior done/tool_start/tool_badge messages.
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      const t = msgs[i].type
      if (t === 'done' || t === 'tool_start' || t === 'tool_badge') {
        msgs.splice(i, 1)
      }
    }
  })
}

/** Collect full quiz-turn metrics from page state. */
async function collectQuizTurnMetrics(page: import('@playwright/test').Page): Promise<{
  binaryFrames: number
  sourcesStarted: number
  firstSourceCtxState: string
  firstSourceStartMs: number | null
  toolStartMs: number | null
  toolBadgeMs: number | null
  doneEventMs: number | null
  isStreamingPath: boolean | null
  leadsToolStart: boolean | null
  msBefore: number | null
}> {
  return page.evaluate(() => {
    const tap = (window as any).__irisTap as {
      sourcesStarted?: number
      firstSourceCtxState?: string
      firstSourceStartMs?: number | null
    } | null
    const msgs = ((window as any).__irisMessages ?? []) as Array<{
      type?: string
      _ts?: number
    }>

    const toolStartMsg  = msgs.find((m) => m.type === 'tool_start')
    const toolBadgeMsg  = msgs.find((m) => m.type === 'tool_badge')
    const doneEvents    = msgs.filter((m) => m.type === 'done')

    const toolStartMs  = toolStartMsg?._ts  ?? null
    const toolBadgeMs  = toolBadgeMsg?._ts  ?? null
    const doneEventMs  = doneEvents.length > 0
      ? (doneEvents[doneEvents.length - 1]._ts ?? null)
      : null

    const firstSourceStartMs = tap?.firstSourceStartMs ?? null
    const isStreamingPath =
      firstSourceStartMs !== null && doneEventMs !== null
        ? firstSourceStartMs < doneEventMs
        : null
    const leadsToolStart =
      firstSourceStartMs !== null && toolStartMs !== null
        ? firstSourceStartMs < toolStartMs
        : null
    const msBefore =
      firstSourceStartMs !== null && toolStartMs !== null
        ? toolStartMs - firstSourceStartMs
        : null

    return {
      binaryFrames:        ((window as any).__irisBinaryFrames ?? 0) as number,
      sourcesStarted:      (tap?.sourcesStarted ?? 0) as number,
      firstSourceCtxState: (tap?.firstSourceCtxState ?? 'unknown') as string,
      firstSourceStartMs,
      toolStartMs,
      toolBadgeMs,
      doneEventMs,
      isStreamingPath,
      leadsToolStart,
      msBefore, // positive = audio before badge; negative = audio after badge started
    }
  })
}

// ---------------------------------------------------------------------------
// Arms table
// ---------------------------------------------------------------------------

const ARMS: Array<{ arm: string; url: string; profile: object }> = [
  { arm: 'C-Chromium-desktop',  url: C_URL,  profile: DESKTOP_PROFILE },
  { arm: 'T1-Chromium-desktop', url: T1_URL, profile: DESKTOP_PROFILE },
  { arm: 'C-Chromium-iPhone',   url: C_URL,  profile: IPHONE_PROFILE  },
  { arm: 'T1-Chromium-iPhone',  url: T1_URL, profile: IPHONE_PROFILE  },
]

// Quiz trigger that reliably invokes the quiz tool.
const QUIZ_PROMPT = 'Give me a short 2-question German vocabulary quiz, please.'

// ---------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------

test.describe('Quiz-start audio timing — Chromium arms', () => {
  test.setTimeout(240_000) // quiz generation can take ~60s

  for (const { arm, url, profile } of ARMS) {
    test(`${arm} — quiz-start turn audio timing`, async () => {
      const isIPhone = arm.includes('iPhone')
      const runDir = makeRunDir(`quiz-${arm}`)

      const browser = await chromium.launch({
        headless: true,
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          '--autoplay-policy=no-user-gesture-required',
        ],
      })

      const ctx = await browser.newContext({
        ...profile,
        recordVideo: {
          dir: runDir,
          size: { width: isIPhone ? 390 : 1280, height: isIPhone ? 844 : 720 },
        },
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

      // Fresh conversation.
      await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
      await page.waitForTimeout(1_500)

      // Reset counters, then fire the quiz-start prompt.
      await resetTurnCounters(page)
      await sendText(page, QUIZ_PROMPT)

      // Wait for done (quiz generation can be slow).
      await page.waitForFunction(
        () => ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === 'done'),
        { timeout: 180_000 },
      )
      // Extra wait for blob-fallback playback to finish.
      await page.waitForTimeout(1_000)

      const metrics = await collectQuizTurnMetrics(page)
      console.log(`[${arm}] quiz-start metrics:`, JSON.stringify(metrics))

      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${arm}-quiz-start.png`) })

      const result = { arm, url, prompt: QUIZ_PROMPT, ...metrics }
      saveRunSummary(runDir, result)
      fs.writeFileSync(
        path.join(RESULTS_DIR, `${arm}-quiz-start.json`),
        JSON.stringify(result, null, 2),
      )

      // Log the key timing relationship.
      const { leadsToolStart, msBefore, isStreamingPath, firstSourceStartMs, toolStartMs, doneEventMs } = metrics
      console.log(`[${arm}] RESULT:`)
      console.log(`  firstSourceStartMs = ${firstSourceStartMs}`)
      console.log(`  toolStartMs        = ${toolStartMs}`)
      console.log(`  doneEventMs        = ${doneEventMs}`)
      console.log(`  isStreamingPath    = ${isStreamingPath}`)
      console.log(`  leadsToolStart     = ${leadsToolStart} (audio before badge: ${msBefore}ms)`)

      // On Chromium (streaming always works), audio must play during the reply,
      // before or at done. No assertion on leadsToolStart since tool_start may
      // arrive before the first audio chunk on fast models — the streaming vs
      // blob-fallback distinction is what matters. Report both.
      expect(metrics.binaryFrames, `${arm}: server must send TTS frames`).toBeGreaterThan(0)
      expect(metrics.sourcesStarted, `${arm}: audio must play`).toBeGreaterThan(0)
      expect(metrics.isStreamingPath, `${arm}: Chromium must stream`).toBe(true)

      await ctx.close()
      await browser.close()
    })
  }
})
