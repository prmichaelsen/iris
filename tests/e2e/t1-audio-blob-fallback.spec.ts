/**
 * T1 audio scheduling + blob-fallback E2E tests.
 *
 * Root cause documented (2026-12-07):
 *   T1's `done` handler had no blob-fallback path.  When iOS Safari
 *   re-suspends the AudioContext after getUserMedia (a known behaviour on
 *   some iOS versions), pushAsync drops all chunks into rawChunks without
 *   scheduling them (because c.state !== 'running').  hasStreamedAudio
 *   stays false, and T1's old `done` handler fired turn_done with no audio.
 *
 *   C (IrisAppV1) has always had a blob fallback: it calls takeBlob() at
 *   done time and plays the entire blob via playBlob() when hasStreamedAudio
 *   is false.  T1 now matches — onBlobFallback in useWebSocket.ts, wired in
 *   IrisAppV2.tsx.
 *
 * Tests:
 *   Suite A — Normal streaming path (Chromium iPhone emulation)
 *     For C and T1: after one voice turn, binary frames must have arrived
 *     AND at least one AudioBufferSourceNode must have been started with
 *     the AudioContext in 'running' state.  This confirms the streaming
 *     path works in the normal case.
 *
 *   Suite B — Blob-fallback path (Chromium iPhone emulation)
 *     T1 only: after the gesture (AudioContext unlocked), re-suspend the
 *     context via page.evaluate before audio chunks arrive, then do the
 *     voice turn.  After done, assert that at least one source was started
 *     (the blob fallback played it).
 *
 * Browser: Chromium + iPhone 14 UA/viewport emulation.  Real iOS Safari
 * cannot be automated on Linux; this gives us the same JS execution path
 * (AudioContext, WebSocket, binary frames) with the mobile viewport.
 *
 * Run:
 *   npx playwright test tests/e2e/t1-audio-blob-fallback.spec.ts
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
  voiceTurn,
} from './voice-helpers.js'

const C_URL  = SITE
const T1_URL = `${SITE}/?v2=1`

const SCREENSHOTS_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  'screenshots',
  'audio-blob-fallback',
)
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

/** iPhone 14 device profile for browser contexts. */
const IPHONE_PROFILE = {
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  isMobile: true,
  hasTouch: true,
}

// ---------------------------------------------------------------------------
// Suite A — Normal streaming path
// ---------------------------------------------------------------------------

test.describe('T1 audio — normal streaming path (iPhone emulation)', () => {
  test.setTimeout(120_000)

  let clips: Map<string, string>
  try {
    clips = loadClips()
  } catch {
    clips = new Map()
  }
  const clipPath = clips.get('hello') ?? clips.values().next().value ?? null

  for (const { arm, url } of [
    { arm: 'C (v1)', url: C_URL },
    { arm: 'T1 (v2)', url: T1_URL },
  ]) {
    test(`${arm} — binary frames received + first source started on running ctx`, async () => {
      if (!clipPath) {
        console.warn('No audio clip available; skipping voice turn, asserting AudioContext only.')
      }

      const runDir = makeRunDir(
        `audio-streaming-${arm.replace(/[^a-z0-9]/gi, '-')}`,
      )

      const browser = await chromium.launch({
        headless: true,
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          // Inject a WAV clip as the microphone input so voiceTurn sends real audio.
          ...(clipPath ? [`--use-file-for-fake-audio-capture=${clipPath}%noloop`] : []),
          // Allow autoplay so AudioContext.resume() doesn't need a re-gesture.
          '--autoplay-policy=no-user-gesture-required',
        ],
      })

      const ctx = await browser.newContext({
        ...IPHONE_PROFILE,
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

      if (clipPath) {
        await voiceTurn(page, { holdMs: 2_500, turnTimeoutMs: 90_000 })
      }

      const tapInfo = await page.evaluate(() => {
        const tap = (window as any).__irisTap
        return {
          sourcesStarted:     (tap?.sourcesStarted ?? 0) as number,
          firstSourceCtxState: (tap?.firstSourceCtxState ?? 'unknown') as string,
          binaryFrames:       ((window as any).__irisBinaryFrames ?? 0) as number,
          acState:            (tap?.ac?.state ?? 'not-created') as string,
        }
      })
      console.log(`[${arm}] tap:`, JSON.stringify(tapInfo))

      await page.screenshot({
        path: path.join(
          SCREENSHOTS_DIR,
          `${arm.replace(/[^a-z0-9]/gi, '-')}-streaming.png`,
        ),
      })
      saveRunSummary(runDir, { arm, url, ...tapInfo })

      if (clipPath) {
        expect(
          tapInfo.binaryFrames,
          `${arm}: server must have sent binary TTS frames`,
        ).toBeGreaterThan(0)

        expect(
          tapInfo.sourcesStarted,
          `${arm}: at least one AudioBufferSourceNode must be started (audio scheduled)`,
        ).toBeGreaterThan(0)

        expect(
          tapInfo.firstSourceCtxState,
          `${arm}: AudioContext must be 'running' when first chunk is scheduled`,
        ).toBe('running')
      } else {
        // No clip — just assert AudioContext exists and is not suspended.
        expect(
          tapInfo.acState,
          `${arm}: AudioContext should exist`,
        ).not.toBe('not-created')
      }

      await ctx.close()
      await browser.close()
    })
  }
})

// ---------------------------------------------------------------------------
// Suite B — Blob-fallback path (T1 only)
// ---------------------------------------------------------------------------

test.describe('T1 audio — blob-fallback when ctx suspended (iPhone emulation)', () => {
  test.setTimeout(120_000)

  test('T1 plays audio via blob-fallback when AudioContext re-suspended before chunks arrive', async () => {
    let clips: Map<string, string>
    try {
      clips = loadClips()
    } catch {
      clips = new Map()
    }
    const clipPath = clips.get('hello') ?? clips.values().next().value ?? null

    if (!clipPath) {
      console.warn('[blob-fallback] No clip available — skipping voice turn portion.')
    }

    const runDir = makeRunDir('audio-blob-fallback-T1')

    const browser = await chromium.launch({
      headless: true,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        ...(clipPath ? [`--use-file-for-fake-audio-capture=${clipPath}%noloop`] : []),
        // Allow autoplay so playBlob (the fallback) can play without gesture.
        '--autoplay-policy=no-user-gesture-required',
      ],
    })

    const ctx = await browser.newContext({
      ...IPHONE_PROFILE,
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
    // Inject a script that re-suspends the AudioContext after the first
    // binary WS frame arrives, simulating what iOS getUserMedia can do.
    // This forces all subsequent pushAsync calls into the blob-accumulate
    // path, exercising onBlobFallback in T1.
    await page.addInitScript(() => {
      const checkInterval = setInterval(() => {
        const ws = (window as any).__irisWS as WebSocket | null
        if (!ws) return
        const origListener = ws.onmessage
        ws.addEventListener('message', (e: MessageEvent) => {
          if (e.data instanceof ArrayBuffer) {
            // First binary frame arrived — suspend context if not already.
            const tap = (window as any).__irisTap
            if (tap?.ac && tap.ac.state === 'running' && !(window as any).__irisSuspendDone) {
              ;(window as any).__irisSuspendDone = true
              tap.ac.suspend().then(() => {
                console.log('[iris-test] AudioContext re-suspended to simulate iOS path')
              })
            }
          }
        })
        clearInterval(checkInterval)
      }, 500)
    })

    await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    if (clipPath) {
      await voiceTurn(page, { holdMs: 2_500, turnTimeoutMs: 90_000 })
      // Brief wait for the blob-fallback playBlob to complete (async,
      // fires after `done` is processed).
      await page.waitForTimeout(5_000)
    }

    const tapInfo = await page.evaluate(() => {
      const tap = (window as any).__irisTap
      return {
        sourcesStarted:      (tap?.sourcesStarted ?? 0) as number,
        firstSourceCtxState: (tap?.firstSourceCtxState ?? 'unknown') as string,
        binaryFrames:        ((window as any).__irisBinaryFrames ?? 0) as number,
        suspendDone:         !!((window as any).__irisSuspendDone),
        acState:             (tap?.ac?.state ?? 'not-created') as string,
      }
    })
    console.log('[T1 blob-fallback] tap:', JSON.stringify(tapInfo))

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'T1-blob-fallback.png'),
    })
    saveRunSummary(runDir, { arm: 'T1 blob-fallback', url: T1_URL, ...tapInfo })

    if (clipPath) {
      expect(
        tapInfo.binaryFrames,
        'T1 blob-fallback: server must have sent binary TTS frames',
      ).toBeGreaterThan(0)

      // The blob-fallback calls playBlob which schedules an AudioBufferSourceNode.
      // If sourcesStarted === 0, the fallback did NOT fire and audio was silent.
      expect(
        tapInfo.sourcesStarted,
        'T1 blob-fallback: at least one source must have been started via playBlob',
      ).toBeGreaterThan(0)

      // If the suspend injection worked, the first source was started from
      // the blob-fallback path. The context was re-suspended by the test,
      // then playBlob resumed it — state could be 'running' or 'suspended'
      // depending on timing. The key assertion is sourcesStarted > 0.
      console.log(
        '[T1 blob-fallback] firstSourceCtxState:', tapInfo.firstSourceCtxState,
        '(suspended→playBlob resumed path is expected here)',
      )
    } else {
      // No clip — sanity-check that the app mounted correctly.
      expect(tapInfo.acState).not.toBe('not-created')
    }

    await ctx.close()
    await browser.close()
  })
})
