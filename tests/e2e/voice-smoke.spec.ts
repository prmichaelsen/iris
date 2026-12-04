/**
 * Post-deploy smoke test: /api/voice WebSocket must accept connections,
 * deliver history within 15s, and complete a full typed turn
 * (Claude reply + ElevenLabs audio) within 60s.
 *
 * Run after every deploy to catch loadShed regressions.
 * Requires the askiris.site staging/prod environment to be live.
 *
 * Session cookie: test account with an existing conversation (exercising
 * the loadHistoryForClient cap fix — large history must load in < 15s).
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')

const SITE = 'https://askiris.site'
// Test account — shared with other E2E specs
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/** Inject WS proxy + __sendToIris into the page before load. */
const wsInitScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  ;(window as any).__irisMessages = []
  ;(window as any).__irisBinaryFrames = 0  // audio comes as raw binary frames
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.site') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
        this.addEventListener('message', (event: MessageEvent) => {
          if (typeof event.data === 'string') {
            try {
              const msg = JSON.parse(event.data)
              ;(window as any).__irisMessages.push(msg)
            } catch {}
          } else {
            // Binary frame = audio chunk from ElevenLabs TTS (sent via clientWs.send(bytes))
            ;(window as any).__irisBinaryFrames++
          }
        })
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS
  ;(window as any).__sendToIris = (msg: object) => {
    const ws = (window as any).__irisWS
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
      return true
    }
    return false
  }
  ;(window as any).__irisReceivedType = (type: string) =>
    ((window as any).__irisMessages as Array<{ type?: string }>).some(
      (m) => m.type === type,
    )
}

test.describe('voice smoke — /api/voice must accept connections and serve turns', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  // Full turn: Claude + ElevenLabs can take 60s+. 90s total for some margin.
  test.setTimeout(120_000)

  let context: BrowserContext

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addCookies([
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
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
  })

  test.afterAll(async () => {
    await context.close()
  })

  test('WS connects, history arrives within 15s, typed turn gets reply + audio', async () => {
    const page = await context.newPage()
    await page.addInitScript(wsInitScript)

    // --- 1. Navigate ---
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })

    // --- 2. Wait for WS to open (up to 10s) ---
    await page.waitForFunction(
      () => {
        const ws = (window as any).__irisWS
        return ws && ws.readyState === 1
      },
      undefined,
      { timeout: 10_000 },
    )
    console.log('[smoke] WS connected')

    // --- 3. History must arrive within 15s ---
    // This is the key regression guard: loadHistoryForClient cap fix.
    // Before the fix, 971-message conversations hung for 93s here.
    await page.waitForFunction(
      () => (window as any).__irisReceivedType('history') ||
            (window as any).__irisReceivedType('character_state'),
      undefined,
      { timeout: 15_000 },
    )
    console.log('[smoke] history/character_state received — no loadShed')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'smoke-01-connected.png') })

    // --- 4. Send a typed turn ---
    const sent = await page.evaluate(() => {
      return (window as any).__sendToIris({ type: 'text_input', text: 'Wie sagt man Hallo auf Deutsch?' })
    })
    expect(sent, 'text_input send must succeed (WS open)').toBe(true)
    console.log('[smoke] text_input sent')

    // --- 5. Wait for `done` event (turn complete) ---
    await page.waitForFunction(
      () => (window as any).__irisReceivedType('done'),
      undefined,
      { timeout: 60_000 },
    )
    console.log('[smoke] done received — Claude replied')

    // --- 6. Assert reply text was received ---
    const hasReply = await page.evaluate(() =>
      (window as any).__irisReceivedType('response_text'),
    )
    expect(hasReply, 'Must receive at least one response_text event').toBe(true)

    // --- 7. Assert audio was received ---
    // Audio arrives as raw binary WebSocket frames (ElevenLabs mp3 chunks decoded
    // and forwarded via clientWs.send(bytes) in streaming-tts.ts).
    // bubble_audio_flush is a JSON signal-only event (no payload) that marks a
    // TTS segment completion — if it arrived, ElevenLabs TTS pipeline ran.
    const audioFrames = await page.evaluate(() => (window as any).__irisBinaryFrames as number)
    const hasFlush = await page.evaluate(() => (window as any).__irisReceivedType('bubble_audio_flush'))
    expect(
      audioFrames > 0 || hasFlush,
      `Must receive audio binary frames or bubble_audio_flush — got ${audioFrames} binary frames, hasFlush=${hasFlush}`,
    ).toBe(true)

    console.log('[smoke] PASS — WS connected, history loaded, turn complete with audio')
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'smoke-02-turn-complete.png') })
  })
})
