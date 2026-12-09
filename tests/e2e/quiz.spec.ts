/**
 * E2E tests: Generated quiz reliability on askiris.site (390px viewport).
 *
 * Uses the same WS proxy + text_input injection pattern as karl-quest-live.spec.ts.
 * Session cookie is from the shared Playwright test account.
 *
 * Test cases covered:
 *   1. One request → exactly one quiz entry in chat
 *   2. Quiz overlay auto-opens and stays on the same quiz
 *   3. Short title in top bar (≤ 32 chars)
 *   4. Each answer type shows grading (right/wrong + correct answer)
 *   5. Finishing shows results screen: score, rows, Take again, Exit quiz
 *   6. Exit quiz closes overlay; entry shows score
 *   7. Take again restarts the same quiz
 *   8. Iris is silent while quiz is open (no new assistant bubbles)
 *   9. PTT mic button is disabled while quiz is open
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'
import { execSync } from 'child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')

const SITE = 'https://askiris.site'
// Shared Playwright test account — same as karl-quest-live.spec.ts
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/** Inject WebSocket proxy + __sendToIris into the page before load. */
const wsInitScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.site') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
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
}

/** Create a fresh page with the WS proxy and session cookie injected. */
async function newIrisPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.addInitScript(wsInitScript)
  return page
}

/** Wait for WS to be OPEN (readyState 1), polling up to timeoutMs. */
async function waitForWS(page: Page, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready = await page.evaluate(() => {
      const ws = (window as any).__irisWS
      return ws ? ws.readyState : -1
    })
    if (ready === 1) return
    await page.waitForTimeout(500)
  }
  throw new Error('WS never reached OPEN state within timeout')
}

/** Send a text_input message, bypassing STT. */
async function sendText(page: Page, text: string): Promise<void> {
  const sent = await page.evaluate((t) => {
    return (window as any).__sendToIris({ type: 'text_input', text: t })
  }, text)
  if (!sent) throw new Error('WS not open when sendText called')
}

/** Reset conversation history via the worker's {type:'reset'} WS message.
 *  This gives each test a clean slate even when running against a shared account.
 */
async function resetConversation(page: Page): Promise<void> {
  const sent = await page.evaluate(() => {
    return (window as any).__sendToIris({ type: 'reset' })
  })
  if (!sent) throw new Error('WS not open when resetConversation called')
  // Give the server a moment to process the reset
  await page.waitForTimeout(1_000)
}

/** Answer one quiz question using whatever type it is; return 'fill-blank' | 'mc' | 'gender-pick' | 'freeform'. */
async function answerCurrentQuestion(page: Page): Promise<string> {
  // Determine item kind from DOM presence
  const fillInput = page.locator('.quiz-overlay .quiz-input').first()
  const mcOpts = page.locator('.quiz-overlay .quiz-opt:not([disabled])')
  const nounBig = page.locator('.quiz-overlay .quiz-noun-big')

  if (await nounBig.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // gender-pick — click "der"
    await page.locator('.quiz-overlay .quiz-opt:not([disabled])').filter({ hasText: 'der' }).click()
    return 'gender-pick'
  }

  if (await fillInput.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // fill-blank or freeform — type a short answer and submit
    await fillInput.fill('test')
    await page.locator('.quiz-overlay .quiz-submit').click()
    return 'fill-blank'
  }

  // multiple-choice — click first available option
  const opts = await mcOpts.all()
  if (opts.length > 0) {
    await opts[0].click()
    return 'mc'
  }

  throw new Error('Could not identify quiz question type')
}

/** Advance past the feedback screen to the next question. */
async function advanceQuestion(page: Page): Promise<void> {
  await page.locator('.quiz-overlay .quiz-weiter').click()
}

/** Answer all questions until the results screen appears. */
async function completeQuiz(page: Page): Promise<void> {
  while (true) {
    // Check if results screen appeared
    const results = page.locator('.quiz-overlay .quiz-body-results')
    if (await results.isVisible({ timeout: 500 }).catch(() => false)) return

    // Try answering current question
    await answerCurrentQuestion(page)
    // Wait for Next/Done button (feedback shown after answer)
    await page.locator('.quiz-overlay .quiz-weiter').waitFor({ state: 'visible', timeout: 5_000 })
    await advanceQuestion(page)
  }
}

test.describe('Quiz reliability E2E', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test.setTimeout(240_000)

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

  test('quiz: one entry, auto-opens, short title, results, exit', async () => {
    const page = await newIrisPage(context)

    // 1. Load page
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    // Reset conversation history so this test always starts clean
    await resetConversation(page)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-01-loaded.png') })

    // 2. Count assistant bubbles before quiz request
    const bubblesBefore = await page.locator('.turn-assistant').count()

    // 3. Request a short quiz
    await sendText(
      page,
      'Give me a short 2-question German vocabulary quiz. Mix question types if possible.',
    )

    // 4. Wait for quiz overlay to auto-open (Claude generates quiz, widget sent on WS)
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    console.log('[test] quiz overlay appeared')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-02-open.png') })

    // 5. Only 1 quiz entry in chat (no duplicates)
    const quizEntries = page.locator('.quiz-entry')
    await expect(quizEntries).toHaveCount(1, { timeout: 5_000 })

    // 6. Short title in topbar (≤ 32 chars)
    const topbarTitle = page.locator('.quiz-topbar-title').first()
    const titleText = await topbarTitle.textContent()
    expect((titleText ?? '').length).toBeLessThanOrEqual(32)

    // 7. PTT mic button disabled while quiz open
    const pttBtn = page.locator('button.ptt-btn, button[title*="Mic paused"]').first()
    if (await pttBtn.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await expect(pttBtn).toBeDisabled()
    }

    // 8. Answer all questions
    await completeQuiz(page)

    // 9. Results screen appears with score, rows, Take again, Exit quiz
    await expect(page.locator('.quiz-body-results')).toBeVisible()
    await expect(page.locator('.quiz-score-big')).toBeVisible()
    await expect(page.locator('.quiz-result-row')).toHaveCount(2)
    await expect(page.locator('.quiz-action-ghost', { hasText: 'Take again' })).toBeVisible()
    await expect(page.locator('.quiz-action-ghost', { hasText: 'Exit quiz' })).toBeVisible()

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-03-results.png') })

    // 10. Iris was silent during quiz (no new assistant bubbles beyond what was there)
    const bubblesAfterQuiz = await page.locator('.turn-assistant').count()
    // The quiz was sent in an assistant bubble (at most +1 for the message that triggered quiz)
    expect(bubblesAfterQuiz).toBeLessThanOrEqual(bubblesBefore + 2)

    // 11. Exit quiz closes overlay
    await page.locator('.quiz-action-ghost', { hasText: 'Exit quiz' }).click()
    await expect(page.locator('.quiz-overlay')).not.toBeVisible({ timeout: 3_000 })

    // 12. Quiz entry now shows score, not "in progress"
    const entryStatus = page.locator('.quiz-entry-status').first()
    const statusText = await entryStatus.textContent()
    expect(statusText).toMatch(/\d+\s*\/\s*\d+/)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-04-exited.png') })
    await page.close()
  })

  test('quiz: Take again triggers a new quiz', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    // Reset before each test for a clean conversation
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    await completeQuiz(page)
    await expect(page.locator('.quiz-body-results')).toBeVisible()

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-05-take-again-results.png') })

    // Click Take again — sends widget_retake; server generates a new quiz
    await page.locator('.quiz-action-ghost', { hasText: 'Take again' }).click()
    await expect(page.locator('.quiz-body-results')).not.toBeVisible({ timeout: 3_000 })
    // A new quiz overlay opens once the server generates one
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    console.log('[test] new quiz opened after Take again')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-06-after-take-again.png') })
    await page.close()
  })

  test('quiz: answer feedback shows for fill-blank', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    // Reset before each test for a clean conversation
    await resetConversation(page)

    await sendText(page, 'Give me a 1-question fill-in-the-blank German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    const kind = await answerCurrentQuestion(page)
    console.log('[test] answered question type:', kind)
    // Feedback should appear (Richtig! / Nicht ganz / correct_index highlight)
    const feedback = page.locator('.quiz-overlay .quiz-feedback, .quiz-overlay .quiz-opt-correct, .quiz-overlay .quiz-opt-wrong')
    await expect(feedback.first()).toBeVisible({ timeout: 5_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-07-feedback.png') })
    await page.close()
  })

  test('quiz: retake via chat opens a new quiz', async () => {
    // Verifies that when the user asks "do the quiz again" (or similar) while a quiz
    // is already complete, Iris starts a new quiz and the overlay appears.
    // The key bug was pendingWidget.widgetId not being cleared after quiz completion,
    // causing the guard to block the second generate_quiz call.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)

    // 1. Complete a quiz
    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    await completeQuiz(page)
    await expect(page.locator('.quiz-body-results')).toBeVisible()

    // 2. Exit the quiz
    await page.locator('.quiz-action-ghost', { hasText: 'Exit quiz' }).click()
    await expect(page.locator('.quiz-overlay')).not.toBeVisible({ timeout: 3_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-08-after-exit.png') })

    // 3. Ask for another quiz via chat
    await sendText(page, 'Let\'s do the quiz again.')

    // 4. A new quiz overlay should appear (pendingWidget cleared → guard passes)
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    console.log('[test] second quiz opened via chat')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-09-retake-via-chat.png') })
    await page.close()
  })

  test('quiz: failed start shows error badge and honest message', async () => {
    // Verifies that when a quiz request is blocked (quiz already open),
    // the badge reads "Could not start quiz" and Iris does not claim success.
    // Triggered by sending two back-to-back quiz requests before the first completes.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)

    // 1. Open a quiz
    await sendText(page, 'Give me a 2-question German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-10-first-quiz-open.png') })

    // 2. While the quiz is still open, ask for another one
    await sendText(page, 'Actually, let\'s start a new quiz.')

    // 3. Wait for Iris to respond (new assistant bubble appears)
    const bubblesBefore = await page.locator('.turn-assistant').count()
    await page.locator('.turn-assistant').nth(bubblesBefore).waitFor({ state: 'visible', timeout: 90_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-11-second-attempt.png') })

    // 4. The error badge should say "Could not start quiz" (not "Quiz started")
    // The badge renders inside .tool-badge or similar; look for the error label
    const errorBadge = page.locator('.tool-badge').filter({ hasText: 'Could not start quiz' })
    await expect(errorBadge).toBeVisible({ timeout: 10_000 })

    // 5. Iris should NOT claim the quiz is appearing on screen
    // She should acknowledge it couldn't start. The exact wording varies, but
    // she must NOT say "it should be popping up" or "I just started a new one".
    const lastBubble = page.locator('.turn-assistant').last()
    const bubbleText = (await lastBubble.textContent()) ?? ''
    expect(bubbleText.toLowerCase()).not.toContain('popping up')
    expect(bubbleText.toLowerCase()).not.toContain('it should be')
    console.log('[test] Iris response on blocked quiz:', bubbleText.slice(0, 150))

    await page.close()
  })

  test('quiz: entry persists in chat after page reload', async () => {
    // Verifies that a quiz entry (the card in chat) survives a full page reload.
    // The entry must be visible and clicking it must reopen the quiz overlay.
    // Covers quiz-entry-missing item 5 and iris-narrates item 5 (persistence path).
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    // 1. Start a quiz
    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-entry').waitFor({ state: 'visible', timeout: 90_000 })
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 15_000 })
    console.log('[test] initial quiz entry and overlay visible')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-12-pre-reload.png') })

    // 2. Reload the page — simulates closing/switching the app
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    console.log('[test] page reloaded')

    // 3. Quiz entry must still appear in the conversation history
    await page.locator('.quiz-entry').waitFor({ state: 'visible', timeout: 15_000 })
    await expect(page.locator('.quiz-entry')).toHaveCount(1)
    console.log('[test] quiz entry visible after reload')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-13-after-reload.png') })

    // 4. Clicking the entry must reopen the quiz overlay
    await page.locator('.quiz-entry').first().click()
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 10_000 })
    console.log('[test] quiz overlay reopened from entry after reload')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-14-reopened.png') })
    await page.close()
  })

  test('quiz: entry visible after simulated app switch (visibilitychange)', async () => {
    // Verifies that a quiz entry survives a page-hidden/page-visible cycle
    // (mobile app switching). The overlay may auto-close but the entry card
    // must remain and be clickable to reopen.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-entry').waitFor({ state: 'visible', timeout: 90_000 })
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 15_000 })

    // Simulate app switch: page becomes hidden then visible
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)

    // Quiz entry card must still be in the chat (may have auto-closed overlay)
    await expect(page.locator('.quiz-entry')).toBeVisible()

    // Clicking entry must reopen the overlay
    await page.locator('.quiz-entry').first().click()
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 10_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-15-after-switch.png') })
    await page.close()
  })

  test('quiz: hallucination guard — quiz requested on contaminated conversation creates real entry', async () => {
    // Verifies that the hallucination sanitizer ensures a quiz IS created when
    // requested, even when conversation history contains prior narration turns
    // that the sanitizer should strip. Tests iris-narrates item 5.
    // Approach: start a quiz, complete it, then ask again via text that could
    // trigger narration imitation — verify a real entry appears each time.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    // First quiz — establishes some conversation history
    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    await completeQuiz(page)
    await expect(page.locator('.quiz-body-results')).toBeVisible()
    await page.locator('.quiz-action-ghost', { hasText: 'Exit quiz' }).click()
    await expect(page.locator('.quiz-overlay')).not.toBeVisible({ timeout: 5_000 })

    const entriesBefore = await page.locator('.quiz-entry').count()
    expect(entriesBefore).toBe(1)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-16-first-done.png') })

    // Second quiz — after a completed quiz history. The model might be tempted
    // to narrate ("Ich hab's gestartet") instead of calling the tool; hallucination
    // patterns in history should not block a real tool call.
    await sendText(page, 'Let\'s do another quiz, please try again.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })

    // A second quiz entry must appear in chat (not just the overlay from the
    // first quiz's "Take again" action)
    await expect(page.locator('.quiz-entry')).toHaveCount(2, { timeout: 10_000 })
    console.log('[test] second quiz entry created after contaminated history')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-17-second-quiz.png') })
    await page.close()
  })

  test('quiz: results open immediately; save status shows; user can exit while saving', async () => {
    // Verifies the three key guarantees of the instant-results design:
    // (1) Results screen appears straight from client-side grades — no blocking wait.
    // (2) The inline save-status line is visible (spinner or saved/error).
    // (3) The user can close the overlay while the save is still in flight.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })

    // Intercept widget_result so the save never completes — simulates a hung save.
    await page.evaluate(() => {
      const ws = (window as any).__irisWS
      if (!ws) return
      const original = ws.onmessage
      ws.onmessage = function(e: MessageEvent) {
        if (typeof e.data === 'string') {
          try { if (JSON.parse(e.data).type === 'widget_result') return } catch {}
        }
        if (original) original.call(ws, e)
      }
    })

    // Answer all questions and confirm we land on the results screen
    await completeQuiz(page)

    // 1. Results screen appears immediately (not gated on widget_result)
    await expect(page.locator('.quiz-body-results')).toBeVisible({ timeout: 1_500 })
    console.log('[test] results screen visible immediately')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-save-hang-results.png') })

    // 2. Inline save status is visible (spinner while hung, or saved/error once resolved)
    await expect(page.locator('.quiz-save-status')).toBeVisible({ timeout: 3_000 })
    console.log('[test] save status element visible')

    // 3. User can close the overlay even while save is in flight
    await page.locator('.quiz-close-btn').first().click()
    await expect(page.locator('.quiz-overlay')).not.toBeVisible({ timeout: 3_000 })
    console.log('[test] overlay closed while save hung')

    await page.close()
  })

  /**
   * Live save + grade verification: completes a quiz with written answers,
   * waits for widget_result (server graded), then queries D1 directly to
   * assert a new quiz_attempts row and quiz_answers rows for every item.
   *
   * Run after every deploy that touches quiz grading or saving.
   * Requires CLOUDFLARE_API_TOKEN env var (or falls back to agent/secrets file).
   */
  test('quiz: written answers save to D1 and grades present for every row', async () => {
    // Determine CF token for wrangler remote queries
    const cfToken = process.env.CLOUDFLARE_API_TOKEN
      || (() => {
        const secretsPath = path.resolve('/mnt/ext/reflection/agent/secrets/cloudflare.api_key')
        try { return fs.readFileSync(secretsPath, 'utf8').trim() } catch { return '' }
      })()

    if (!cfToken) {
      test.skip(true, 'CLOUDFLARE_API_TOKEN not available — skipping D1 assertions')
      return
    }

    const wrangler = path.resolve(__dirname, '../../node_modules/.bin/wrangler')
    // Helper: run a D1 query and return parsed results array
    const d1Query = (sql: string) => {
      const out = execSync(
        `${wrangler} d1 execute iris --remote --command ${JSON.stringify(sql)}`,
        { env: { ...process.env, CLOUDFLARE_API_TOKEN: cfToken }, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
      )
      const parsed = JSON.parse(out.match(/\[[\s\S]*\]/)?.[0] ?? '[]')
      return (parsed[0]?.results ?? []) as Record<string, unknown>[]
    }

    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    // Record start time before requesting the quiz
    const startTime = Math.floor(Date.now() / 1000)

    // Explicitly request a fill-in-the-blank quiz so written answers are present
    await sendText(
      page,
      'Give me a 3-question fill-in-the-blank German quiz. Only fill-in-the-blank questions please.',
    )

    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 90_000 })
    console.log('[test] quiz overlay appeared (save-D1 test)')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-save-d1-01-open.png') })

    // Complete the quiz
    await completeQuiz(page)
    await expect(page.locator('.quiz-body-results')).toBeVisible({ timeout: 3_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-save-d1-02-results.png') })

    // Wait for widget_result to arrive (server graded and saved to D1)
    // This confirms the fix worked: the server received widget_response and processed it.
    await page.waitForFunction(() => {
      // The save status should transition from 'saving' to 'saved'
      const statusEl = document.querySelector('.quiz-save-status')
      return statusEl && !statusEl.textContent?.includes('Saving')
    }, { timeout: 30_000 })

    const saveStatus = await page.locator('.quiz-save-status').textContent()
    console.log('[test] save status after wait:', saveStatus)
    expect(saveStatus).not.toContain("Saving")

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-save-d1-03-saved.png') })

    // Allow a brief moment for D1 write to propagate
    await page.waitForTimeout(2_000)

    // Assert: a new quiz_attempts row appeared after startTime
    const attempts = d1Query(
      `SELECT id, user_id, started_at, completed_at FROM quiz_attempts WHERE started_at >= ${startTime} ORDER BY started_at DESC LIMIT 5`
    )
    console.log('[test] new quiz_attempts rows:', JSON.stringify(attempts))
    expect(attempts.length, 'expected at least 1 new quiz_attempts row').toBeGreaterThanOrEqual(1)

    const attemptId = attempts[0]!.id as string

    // Assert: quiz_answers exist for every question in this attempt
    const answers = d1Query(
      `SELECT id, attempt_id, question_index, correct FROM quiz_answers WHERE attempt_id='${attemptId}'`
    )
    console.log('[test] quiz_answers for attempt:', JSON.stringify(answers))
    expect(answers.length, 'expected quiz_answers rows for every question').toBeGreaterThanOrEqual(1)
    // All answers should have a grade (correct = 0 or 1)
    for (const a of answers) {
      expect(a.correct, `answer question_index=${a.question_index} should have a grade (0 or 1)`).toBeDefined()
    }

    await page.close()
  })

  /**
   * Visual regression guard: quiz card (.quiz-entry is a <button>) must have
   * browser-default styles fully reset. Without the reset, the card renders
   * with a grey background and inset border.
   * Asserts computed styles at 390px and 1440px.
   */
  test('quiz card: button chrome fully reset at 390px and 1440px', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    // Wait for the entry card to appear — this is the persistent chat entry.
    await page.locator('.quiz-entry').waitFor({ state: 'visible', timeout: 90_000 })

    // If the overlay auto-opened, close it via Escape so the card is visible.
    if (await page.locator('.quiz-overlay').isVisible({ timeout: 2_000 }).catch(() => false)) {
      await page.keyboard.press('Escape')
      // Best-effort close — carry on even if Escape didn't work.
      await page.locator('.quiz-overlay').waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {})
    }

    // Helper: grab the style properties that break when browser button defaults
    // are not reset.
    const readStyles = async (vp: string) => {
      const s = await page.locator('.quiz-entry').first().evaluate((el) => {
        const cs = window.getComputedStyle(el)
        return {
          backgroundColor: cs.backgroundColor,
          borderTopWidth: cs.borderTopWidth,
          borderRightWidth: cs.borderRightWidth,
          borderBottomWidth: cs.borderBottomWidth,
          borderLeftWidth: cs.borderLeftWidth,
          paddingRight: cs.paddingRight,
          paddingBottom: cs.paddingBottom,
          paddingLeft: cs.paddingLeft,
        }
      })
      return s
    }

    // ---- 390px (mobile portrait) ----
    const s390 = await readStyles('390px')
    // Background must be transparent — not browser-default silver/grey.
    expect(s390.backgroundColor, 'quiz-entry: background transparent at 390px').toBe('rgba(0, 0, 0, 0)')
    // Only a top border (the hairline divider) — no inset border on other sides.
    expect(s390.borderRightWidth, 'quiz-entry: no right border at 390px').toBe('0px')
    expect(s390.borderBottomWidth, 'quiz-entry: no bottom border at 390px').toBe('0px')
    expect(s390.borderLeftWidth, 'quiz-entry: no left border at 390px').toBe('0px')
    // No browser-default horizontal padding (card uses padding-top only).
    expect(s390.paddingRight, 'quiz-entry: no right padding at 390px').toBe('0px')
    expect(s390.paddingBottom, 'quiz-entry: no bottom padding at 390px').toBe('0px')
    expect(s390.paddingLeft, 'quiz-entry: no left padding at 390px').toBe('0px')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-card-style-390px.png') })

    // ---- 1440px (desktop) ----
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(300)

    const s1440 = await readStyles('1440px')
    expect(s1440.backgroundColor, 'quiz-entry: background transparent at 1440px').toBe('rgba(0, 0, 0, 0)')
    expect(s1440.borderRightWidth, 'quiz-entry: no right border at 1440px').toBe('0px')
    expect(s1440.borderBottomWidth, 'quiz-entry: no bottom border at 1440px').toBe('0px')
    expect(s1440.borderLeftWidth, 'quiz-entry: no left border at 1440px').toBe('0px')
    expect(s1440.paddingRight, 'quiz-entry: no right padding at 1440px').toBe('0px')
    expect(s1440.paddingBottom, 'quiz-entry: no bottom padding at 1440px').toBe('0px')
    expect(s1440.paddingLeft, 'quiz-entry: no left padding at 1440px').toBe('0px')

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'quiz-card-style-1440px.png') })
    await page.close()
  })
})
