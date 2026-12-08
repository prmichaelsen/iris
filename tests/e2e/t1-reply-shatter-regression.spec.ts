/**
 * T1 reply-shatter regression test.
 *
 * Reproduces the bug introduced in commit 5510dbc (go-live fix, 2026-12-08):
 * the character_state handler called commitLiveTurn() unconditionally, so
 * every same-speaker reconnect character_state during streaming pushed a
 * partial-text fragment into turns[], producing N bubbles for one Iris reply.
 *
 * Fix: character_state only commits the live turn when the speaker actually
 * changes (id !== s.speakerId). Reconnect character_state (same speaker)
 * leaves liveTurn intact so text accumulates correctly to `done`.
 *
 * Test approach:
 *   1. Connect to T1 (?v2=1), record initial assistant-bubble count.
 *   2. Send a text message; wait for first response_text (streaming started).
 *   3. Inject TWO fake same-speaker character_state messages mid-stream
 *      (simulates rapid getUserMedia-induced reconnects in live mode).
 *   4. Wait for `done`.
 *   5. Assert assistant-bubble count increased by exactly 1, not 2+.
 *   6. Reload the page; assert the reply still appears as exactly 1 bubble.
 *
 * Run:
 *   npx playwright test tests/e2e/t1-reply-shatter-regression.spec.ts
 *
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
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
  waitForMessage,
  sendText,
  resetConversation,
} from './voice-helpers.js'

const V2_URL = `${SITE}/?v2=1`
const SCREENSHOTS_DIR = path.resolve(__dir, 'screenshots', 'shatter-regression')
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

async function openT1Page(runDir: string) {
  const browser = await chromium.launch({ headless: true })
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
  return { browser, ctx, page }
}

async function waitForT1Connect(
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
  throw new Error('T1 WS never reached OPEN state within timeout')
}

async function waitForT1Reconnect(
  page: import('@playwright/test').Page,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('T1 WS never reached OPEN state after reconnect')
}

// ============================================================
// Test: streamed reply renders as exactly one bubble
// even after multiple mid-stream reconnect character_state events
// ============================================================

test('T1: one reply = one bubble despite same-speaker character_state mid-stream', async () => {
  test.setTimeout(180_000)
  const runDir = makeRunDir('t1-reply-shatter')
  const { browser, ctx, page } = await openT1Page(runDir)

  try {
    await waitForT1Connect(page)
    console.log('[shatter] T1 connected')

    // Reset conversation for a clean slate.
    await resetConversation(page)
    console.log('[shatter] conversation reset')

    // Count assistant bubbles before we send anything.
    const countBefore: number = await page.evaluate(
      () => document.querySelectorAll('.turn.turn-assistant').length,
    )
    console.log(`[shatter] assistant bubbles before: ${countBefore}`)

    // Send a message that reliably produces a medium-length Iris reply.
    await sendText(page, 'Zähle langsam von eins bis fünf auf Deutsch.')
    console.log('[shatter] text_input sent')

    // Wait until streaming has started (first response_text delta received).
    await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'response_text',
        ),
      { timeout: 60_000 },
    )
    console.log('[shatter] first response_text received — streaming started')

    // Inject TWO fake same-speaker character_state messages mid-stream.
    // This simulates what the DO sends on rapid reconnects in live mode
    // (getUserMedia drops the WebSocket briefly on iOS, reconnect →
    // character_state with same Iris speaker → previously triggered
    // commitLiveTurn → partial-text bubble).
    const injectCount: number = await page.evaluate(() => {
      const ws = (window as any).__irisWS as WebSocket | null
      if (!ws) return 0
      const fakeCharState = JSON.stringify({
        type: 'character_state',
        character_id: 'iris',
        character_name: 'Iris',
        voice_id: 'fake-voice-id',
        quest_id: null,
        region: 'intro',
      })
      let injected = 0
      // Dispatch twice to simulate two rapid reconnects.
      for (let i = 0; i < 2; i++) {
        const event = new MessageEvent('message', { data: fakeCharState })
        ws.dispatchEvent(event)
        injected++
      }
      return injected
    })
    console.log(`[shatter] injected ${injectCount} fake character_state events mid-stream`)
    expect(injectCount, 'fake character_state events injected').toBe(2)

    // Clear the done message from before (if any) so we can detect the new one.
    await page.evaluate(() => {
      const msgs = (window as any).__irisMessages as Array<{ type?: string }>
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].type === 'done') msgs.splice(i, 1)
      }
    })

    // Wait for done — the full turn should complete.
    await waitForMessage(page, 'done', 90_000)
    console.log('[shatter] done received')

    // Count assistant bubbles after the turn.
    const countAfter: number = await page.evaluate(
      () => document.querySelectorAll('.turn.turn-assistant').length,
    )
    console.log(`[shatter] assistant bubbles after: ${countAfter}`)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'after-done.png'),
    })

    const newBubbles = countAfter - countBefore
    console.log(`[shatter] new bubbles added: ${newBubbles} (expected: 1)`)

    expect(
      newBubbles,
      `exactly 1 new assistant bubble after done (got ${newBubbles}; shatter = >1)`,
    ).toBe(1)

    // ---- Part 2: reload asserts history also shows 1 bubble ----
    await page.addInitScript(wsAndAudioTapScript)
    await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForT1Reconnect(page, 30_000)
    console.log('[shatter] page reloaded, WS reconnected')

    // Wait for history message.
    await waitForMessage(page, 'history', 15_000)
    await page.waitForTimeout(1_000)

    // Count bubbles after reload — the reply should appear as 1 bubble,
    // not as fragments (which would happen if D1 had multiple rows).
    const countAfterReload: number = await page.evaluate(
      () => document.querySelectorAll('.turn.turn-assistant').length,
    )
    console.log(`[shatter] assistant bubbles after reload: ${countAfterReload}`)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'after-reload.png'),
    })

    expect(
      countAfterReload,
      `same number of assistant bubbles after reload (D1 not fragmented)`,
    ).toBe(countAfter)

    saveRunSummary(runDir, {
      test: 't1-reply-shatter',
      countBefore,
      countAfter,
      newBubbles,
      injectCount,
      countAfterReload,
      result: 'PASS',
    })

    console.log('[shatter] PASS — 1 reply = 1 bubble, D1 clean')
  } finally {
    await ctx.close()
    await browser.close()
  }
})
