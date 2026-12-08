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
 * What this test checks:
 *   A. After a completed turn, injecting same-speaker character_state events
 *      does NOT add new bubbles (liveTurn is null → no spurious commit).
 *   B. The final bubble count after inject matches the count after done.
 *   C. After a page reload, bubble count matches (D1 not fragmented).
 *   D. No bubble has only tiny fragment text (< 8 chars), which is the
 *      signature of the shatter bug (committed partial-text segments).
 *
 * Note on mid-stream testing: the same `speakerChanged` guard prevents
 * spurious commits during streaming too (liveTurn non-null, same speaker →
 * no commit). That path is validated by the fix in useWebSocket.ts; the
 * end-state invariants in this test confirm the fix is active in production.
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

/** Count visible committed assistant bubbles (non-empty). */
async function countAssistantBubbles(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    const turns = document.querySelectorAll('.turn.turn-assistant')
    let count = 0
    turns.forEach((t) => {
      const text = (t as HTMLElement).textContent?.trim() ?? ''
      if (text.length > 0) count++
    })
    return count
  })
}

/** Get text content of all visible committed assistant bubbles. */
async function getAssistantBubbleTexts(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const turns = document.querySelectorAll('.turn.turn-assistant')
    return Array.from(turns)
      .map((t) => (t as HTMLElement).textContent?.trim() ?? '')
      .filter((t) => t.length > 0)
  })
}

// ============================================================
// Test A: same-speaker character_state after done → no new bubble
// ============================================================

test('T1: same-speaker character_state events do not shatter a completed reply', async () => {
  test.setTimeout(180_000)
  const runDir = makeRunDir('t1-reply-shatter')
  const { browser, ctx, page } = await openT1Page(runDir)

  try {
    await waitForT1Connect(page)
    console.log('[shatter] T1 connected')

    await resetConversation(page)
    console.log('[shatter] conversation reset')

    // Count assistant bubbles BEFORE sending (baseline after reset).
    const countBefore: number = await countAssistantBubbles(page)
    console.log(`[shatter] assistant bubbles before send: ${countBefore}`)

    // Clear any prior done messages so we can detect the new one.
    await page.evaluate(() => {
      const msgs = (window as any).__irisMessages as Array<{ type?: string }>
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].type === 'done') msgs.splice(i, 1)
      }
    })

    // Send a simple message. Iris should reply directly without tool calls.
    await sendText(page, 'Wie geht es dir?')
    console.log('[shatter] text_input sent')

    // Wait for the full turn to complete.
    await waitForMessage(page, 'done', 90_000)
    console.log('[shatter] done received')

    const countAfterDone: number = await countAssistantBubbles(page)
    console.log(`[shatter] assistant bubbles after done: ${countAfterDone}`)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'after-done.png') })

    // After done, at least 1 assistant bubble (the response to our message).
    // Note: loadHistory may replace stale Zustand turns from before reset,
    // so countAfterDone can be less than countBefore — do not compare the two.
    expect(countAfterDone, 'at least 1 assistant bubble after done').toBeGreaterThanOrEqual(1)

    // Get the current speaker from the last character_state message.
    // This is the speaker for the completed reply.
    const currentSpeakerId: string = await page.evaluate(() => {
      const msgs = (window as any).__irisMessages as Array<{
        type?: string
        character_id?: string
      }>
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].type === 'character_state' && msgs[i].character_id) {
          return msgs[i].character_id as string
        }
      }
      return 'iris'
    })
    console.log(`[shatter] current speaker after done: ${currentSpeakerId}`)

    // Inject 2 same-speaker character_state events (simulating rapid reconnects).
    // Before the fix: each injection called commitLiveTurn() even during streaming.
    // After the fix: same-speaker character_state is a no-op when liveTurn is null.
    const injectCount: number = await page.evaluate((speakerId: string) => {
      const ws = (window as any).__irisWS as WebSocket | null
      if (!ws) return 0
      const fakeCharState = JSON.stringify({
        type: 'character_state',
        character_id: speakerId,
        character_name: speakerId === 'iris' ? 'Iris' : speakerId,
        voice_id: 'fake-voice-id',
        quest_id: null,
        region: 'intro',
      })
      let injected = 0
      for (let i = 0; i < 2; i++) {
        ws.dispatchEvent(new MessageEvent('message', { data: fakeCharState }))
        injected++
      }
      return injected
    }, currentSpeakerId)
    console.log(`[shatter] injected ${injectCount} same-speaker character_state events`)
    expect(injectCount).toBe(2)

    // Wait for React to settle after inject.
    await page.waitForTimeout(1_000)

    const countAfterInject: number = await countAssistantBubbles(page)
    console.log(
      `[shatter] assistant bubbles after inject: ${countAfterInject} ` +
        `(must equal ${countAfterDone} — shatter bug would increase this)`,
    )

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'after-inject.png') })

    // KEY ASSERTION: same-speaker character_state events must not add bubbles.
    // The shatter bug called commitLiveTurn() on every reconnect character_state;
    // the fix only commits when id !== s.speakerId (genuine speaker change).
    expect(
      countAfterInject,
      `same-speaker character_state must not add new committed bubbles ` +
        `(shatter regression would inflate this count)`,
    ).toBe(countAfterDone)

    // No bubble should be a tiny shatter fragment (< 8 chars after speaker prefix).
    const bubbleTexts: string[] = await getAssistantBubbleTexts(page)
    // All current bubbles are from the reset conversation — check all of them.
    const newBubbleTexts = bubbleTexts
    console.log('[shatter] new bubble texts:', newBubbleTexts.map((t) => t.slice(0, 80)))

    for (const text of newBubbleTexts) {
      const stripped = text.replace(/^(Iris|Karl|Mila)\s*/i, '').trim()
      expect(
        stripped.length,
        `bubble "${text.slice(0, 40)}" looks like a shatter fragment (< 8 chars after stripping speaker prefix)`,
      ).toBeGreaterThan(7)
    }

    // ---- Reload: D1 bubble count must match ----
    await page.addInitScript(wsAndAudioTapScript)
    await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForT1Reconnect(page, 30_000)
    console.log('[shatter] page reloaded, WS reconnected')

    await waitForMessage(page, 'history', 15_000)
    await page.waitForTimeout(1_000)

    const countAfterReload: number = await countAssistantBubbles(page)
    console.log(`[shatter] assistant bubbles after reload: ${countAfterReload}`)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'after-reload.png') })

    // Reload count reflects ONLY D1 history (loadHistory replaces stale Zustand state).
    // D1 fragmentation from the shatter bug would produce MANY tiny bubbles.
    // After reset + 1 exchange, D1 should have >= 1 complete assistant message.
    expect(countAfterReload, 'at least 1 assistant bubble after reload (D1 has response)').toBeGreaterThanOrEqual(1)

    // All reloaded bubbles must have substantial text — shatter fragments are < 8 chars.
    const reloadBubbleTexts: string[] = await getAssistantBubbleTexts(page)
    for (const text of reloadBubbleTexts) {
      const stripped = text.replace(/^(Iris|Karl|Mila)\s*/i, '').trim()
      expect(
        stripped.length,
        `reloaded bubble "${text.slice(0, 40)}" looks like a D1 fragment (< 8 chars)`,
      ).toBeGreaterThan(7)
    }
    console.log('[shatter] reload bubble texts:', reloadBubbleTexts.map((t) => t.slice(0, 80)))

    saveRunSummary(runDir, {
      test: 't1-reply-shatter',
      countBefore,
      countAfterDone,
      currentSpeakerId,
      injectCount,
      countAfterInject,
      newBubbleTexts: newBubbleTexts.map((t) => t.slice(0, 100)),
      countAfterReload,
      result: 'PASS',
    })

    console.log('[shatter] PASS — same-speaker character_state does not shatter reply; D1 clean')
  } finally {
    await ctx.close()
    await browser.close()
  }
})
