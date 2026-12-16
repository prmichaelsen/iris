/**
 * Live check (askiris.chat): V2 word-order grammar lesson.
 *
 * Originator feedback 2026-12-15 (conversation YfAToQDIAlUFDRF3): teach
 * the verb-second rule as a structured lesson, not ad hoc. This spec:
 *   1. sends a V2 mistake ("Heute ich gehe ins Kino.") and records whether
 *      Iris offers the V2 lesson (LLM behaviour: logged, not asserted);
 *   2. asks for the lesson and asserts the lesson card shows the 0089
 *      content (fronted object example, subject-behind-verb rule).
 *
 * Uses the Playwright test account session (same as karl-quest-live) with
 * iris-grammar-lessons T1 granted by email override 2026-12-16.
 * Run: npx playwright test tests/e2e/v2-grammar-lesson-live.spec.ts
 */
import { test, expect, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SHOTS = path.resolve(__dirname, 'screenshots')
const SITE = 'https://askiris.chat'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

async function send(page: Page, text: string) {
  const ok = await page.evaluate(
    (t) => (window as any).__sendToIris({ type: 'text_input', text: t }),
    text,
  )
  expect(ok, 'text_input sent over open WS').toBe(true)
}

async function lastAssistantText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const turns = document.querySelectorAll('.turn-assistant')
    const last = turns[turns.length - 1]
    return last?.textContent ?? ''
  })
}

test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
})

test.describe('V2 grammar lesson live', () => {
  test.setTimeout(240_000)

  test('Iris offers and shows the V2 lesson card with the new content', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      permissions: ['microphone'],
    })
    await context.addCookies([{
      name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat',
      path: '/', httpOnly: true, secure: true, sameSite: 'Lax',
    }])
    const page = await context.newPage()
    await page.addInitScript(() => {
      const OrigWS = window.WebSocket
      ;(window as any).__irisWS = null
      class PatchedWS extends OrigWS {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols)
          ;(window as any).__irisWS = this
        }
      }
      ;(window as any).WebSocket = PatchedWS
      ;(window as any).__sendToIris = (msg: object) => {
        const ws = (window as any).__irisWS
        if (ws && ws.readyState === 1) { ws.send(JSON.stringify(msg)); return true }
        return false
      }
    })
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await page.waitForFunction(() => (window as any).__irisWS?.readyState === 1, null, { timeout: 30_000 })
    await page.waitForTimeout(8_000) // let chat history finish loading before counting turns
    // Mic gate covers the chat until getUserMedia succeeds (fake device).
    const enableMic = page.locator('button.mic-gate-btn, button:has-text("Enable microphone")')
    if (await enableMic.isVisible().catch(() => false)) {
      await enableMic.click()
      await page.waitForFunction(() => !document.querySelector('button.mic-gate-btn'), null, { timeout: 10_000 })
        .catch(() => {})
    }

    // 1. V2 mistake: does Iris offer the lesson?
    const before = await page.locator('.turn-assistant').count()
    await send(page, 'Heute ich gehe ins Kino.')
    await page.waitForFunction(
      (n) => document.querySelectorAll('.turn-assistant').length > n,
      before, { timeout: 90_000 },
    )
    await page.waitForTimeout(8_000) // let the streamed reply finish
    const reply = await lastAssistantText(page)
    console.log('[v2-live] reply to mistake:', reply)
    console.log('[v2-live] offered lesson:', /lesson|Lektion/i.test(reply))
    await page.screenshot({ path: path.join(SHOTS, 'v2-live-01-offer.png') })

    // 2. Ask for the lesson: the card must show the 0089 content.
    // The test account's single conversation may already hold an earlier
    // run's lesson turn (cards are not restored on reload), so say it was
    // closed to get a fresh start_grammar_lesson call.
    await send(page, 'I closed the lesson. Please start the V2 word order grammar lesson again from the beginning.')
    const card = page.getByTestId('lesson-card').last()
    await expect(card).toBeVisible({ timeout: 120_000 })
    await expect(card.getByTestId('lesson-card-title')).toContainText('V2 Word Order')
    await expect(card).toContainText('the subject moves behind it')
    await expect(card).toContainText('Den Kaffee')
    await expect(card).toContainText('weil and dass')
    // The drill overlay opens right after the card; close it so the card
    // in the chat is visible for the screenshot.
    const closeDrill = page.locator('.quiz-close-btn').first()
    await closeDrill.waitFor({ state: 'visible', timeout: 60_000 }).catch(() => {})
    if (await closeDrill.isVisible().catch(() => false)) {
      await page.screenshot({ path: path.join(SHOTS, 'v2-live-02-drill.png') })
      await closeDrill.click()
      await page.waitForTimeout(1_000)
    }
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(SHOTS, 'v2-live-03-lesson-card.png') })
    await card.screenshot({ path: path.join(SHOTS, 'v2-live-04-card-only.png') })
    await context.close()
  })
})
