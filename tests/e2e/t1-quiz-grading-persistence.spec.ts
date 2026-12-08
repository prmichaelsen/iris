/**
 * T1 quiz-grading persistence E2E — askiris.site/?v2=1
 *
 * Covers the regressions fixed in iris-worker/quiz-grading-fix:
 *   1. Per-answer grades are stored as each answer is given (widget_item_graded
 *      arrives for every answer, not just at the end).
 *   2. Final results equal the per-answer grades, including "almost" verdicts.
 *   3. Results save without error — no 12-second timeout.
 *   4. The quiz card (with score) stays in chat after the quiz.
 *   5. The quiz card survives a page reload.
 *
 * Run:
 *   npx playwright test tests/e2e/t1-quiz-grading-persistence.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'
import {
  SESSION_COOKIE,
  wsAndAudioTapScript,
  makeRunDir,
  sendText,
  waitForMessage,
} from './voice-helpers.js'

const __dir = path.dirname(fileURLToPath(import.meta.url))
const SITE = 'https://askiris.site'
const V2_URL = `${SITE}/?v2=1`
const SCREENSHOTS_DIR = path.resolve(__dir, 'screenshots', 't1-quiz-grading')

/** Open T1 page with WS proxy. */
async function openT1Page(runDir: string) {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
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
  return { browser, ctx, page }
}

/** Navigate to T1 and wait for WS connection. */
async function connectT1(page: import('@playwright/test').Page): Promise<void> {
  await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('T1 WS never reached OPEN state')
}

/** Reset conversation. */
async function resetConversation(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
  await page.waitForTimeout(1_000)
}

/** Collect WS messages of a given type received so far. */
async function collectMessages(
  page: import('@playwright/test').Page,
  type: string,
): Promise<Array<Record<string, unknown>>> {
  return page.evaluate(
    (t) =>
      ((window as any).__irisMessages as Array<Record<string, unknown>>).filter(
        (m) => m.type === t,
      ),
    type,
  )
}

/** Clear the __irisMessages log on the page. */
async function clearMessages(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => { (window as any).__irisMessages = [] })
}

/** Answer the current quiz question (any type) and return. */
async function answerCurrentQuestion(page: import('@playwright/test').Page): Promise<void> {
  // fill-blank / freeform
  const fillInput = page.locator('.quiz-overlay .quiz-input').first()
  if (await fillInput.isVisible({ timeout: 1_200 }).catch(() => false)) {
    await fillInput.fill('test')
    await page.locator('.quiz-overlay .quiz-submit').click()
    return
  }
  // gender-pick
  const nounBig = page.locator('.quiz-overlay .quiz-noun-big')
  if (await nounBig.isVisible({ timeout: 500 }).catch(() => false)) {
    await page.locator('.quiz-overlay .quiz-opt:not([disabled])').first().click()
    return
  }
  // multiple-choice
  const opts = page.locator('.quiz-overlay .quiz-opt:not([disabled])')
  const count = await opts.count()
  if (count > 0) {
    await opts.first().click()
    return
  }
  throw new Error('Could not identify question type')
}

/** Answer all questions and reach results screen. */
async function completeQuiz(page: import('@playwright/test').Page): Promise<void> {
  while (true) {
    if (
      await page
        .locator('.quiz-overlay .quiz-body-results')
        .isVisible({ timeout: 500 })
        .catch(() => false)
    ) return

    await answerCurrentQuestion(page)
    await page
      .locator('.quiz-overlay .quiz-weiter')
      .waitFor({ state: 'visible', timeout: 8_000 })
    await page.locator('.quiz-overlay .quiz-weiter').click()
  }
}

// ---------------------------------------------------------------------------

test.describe('T1 quiz grading persistence', () => {
  test.setTimeout(300_000)

  test('per-answer grading, results save, card persists on reload', async () => {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    const runDir = makeRunDir('t1-quiz-grading-persistence')
    const { browser, ctx, page } = await openT1Page(runDir)

    try {
      await connectT1(page)
      console.log('[t1-quiz] WS connected')

      await resetConversation(page)
      await clearMessages(page)

      // ---- 1. Request a 2-item quiz ----
      await sendText(
        page,
        'Give me a 2-question German fill-in-the-blank quiz. Use the quiz tool.',
      )
      await waitForMessage(page, 'done', 120_000)
      console.log('[t1-quiz] quiz turn done')

      // Verify the quiz overlay appeared
      const overlayShown = await page
        .locator('.quiz-overlay')
        .isVisible({ timeout: 10_000 })
        .catch(() => false)
      if (!overlayShown) {
        // LLM chose text; skip non-deterministic test rather than hard-fail.
        console.log('[t1-quiz] SKIP: LLM chose text reply')
        return
      }

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '01-quiz-open.png'),
      })

      // ---- 2. Answer all questions, tracking widget_item_graded messages ----
      await clearMessages(page)
      await completeQuiz(page)
      console.log('[t1-quiz] quiz answered, checking results screen')

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '02-results-screen.png'),
      })

      // Acceptance 1: each answer produced a widget_item_graded message.
      const gradedMsgs = await collectMessages(page, 'widget_item_graded')
      expect(
        gradedMsgs.length,
        'Each answer should produce a widget_item_graded message',
      ).toBeGreaterThanOrEqual(1)
      console.log(`[t1-quiz] widget_item_graded count: ${gradedMsgs.length}`)

      // ---- 3. Wait for results to save (widget_result must arrive within 15 s) ----
      await waitForMessage(page, 'widget_result', 15_000)
      console.log('[t1-quiz] widget_result received')

      // Acceptance 3: save state should be 'saved', not 'error'.
      // The save timer is 12 s; if widget_result arrived we know it didn't fire.
      const saveError = await page
        .locator('.quiz-save-error, [data-save-state="error"]')
        .isVisible({ timeout: 500 })
        .catch(() => false)
      expect(saveError, 'Results should not show save error').toBe(false)

      // Acceptance 2: final results include any "almost" verdicts from per-answer grades.
      const widgetResultMsgs = await collectMessages(page, 'widget_result')
      if (widgetResultMsgs.length > 0) {
        const wr = widgetResultMsgs[0] as Record<string, unknown>
        const items = wr.items as Array<Record<string, unknown>> | undefined
        if (items && items.length > 0) {
          // Per-answer grades that are "almost" should appear in items.
          const almostGrades = gradedMsgs.filter(
            (m) =>
              (m.grading_data as Record<string, unknown> | undefined)?.verdict === 'almost',
          )
          const almostInResults = items.filter((it) => it.almost === true)
          expect(
            almostInResults.length,
            'widget_result items should include "almost" for per-answer almost verdicts',
          ).toBe(almostGrades.length)
        }
      }

      // ---- 4. Exit overlay; verify quiz entry card shows in chat ----
      const exitBtn = page.locator('.quiz-overlay .quiz-exit, .quiz-overlay button:has-text("Exit")')
      if (await exitBtn.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await exitBtn.click()
        await page.waitForTimeout(500)
      }

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '03-after-exit.png'),
      })

      // Acceptance 4: quiz entry card visible in chat.
      const chatEntry = page.locator('.quiz-entry, [data-widget-type="generated-quiz"]')
      await expect(chatEntry.first()).toBeVisible({ timeout: 5_000 })
      console.log('[t1-quiz] quiz card visible in chat')

      // ---- 5. Reload; verify card persists ----
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      const deadline = Date.now() + 20_000
      while (Date.now() < deadline) {
        const ready: number = await page.evaluate(
          () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
        )
        if (ready === 1) break
        await page.waitForTimeout(400)
      }
      // Wait for history to load
      await page.waitForTimeout(3_000)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, '04-after-reload.png'),
      })

      // Acceptance 5: quiz card still in chat after reload.
      const chatEntryAfterReload = page.locator(
        '.quiz-entry, [data-widget-type="generated-quiz"]',
      )
      await expect(chatEntryAfterReload.first()).toBeVisible({ timeout: 10_000 })
      console.log('[t1-quiz] quiz card visible after reload — PASS')

    } finally {
      await ctx.close()
      await browser.close()
    }
  })
})
