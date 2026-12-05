/**
 * E2E: Flashcard widget persistence across reload / app-switch.
 *
 * Covers:
 *   1. Start flashcard widget, answer 2 cards, reload — widget still visible
 *      (early-persist stub is in D1; no empty IRIS bubble).
 *   2. No duplicate user messages after reload (setHistory([]) on onopen;
 *      server replays from D1 as single source).
 *   3. Visibility-change (simulated app-switch) — widget still visible after
 *      re-focus.
 *   4. Completed widget result persists through reload.
 *
 * Uses the same WS-proxy + text_input pattern as quiz.spec.ts.
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

const SITE = 'https://askiris.site'
const SESSION_COOKIE = '82wRgWBC0IzZT9UvmL_JfUDFnueCxCW6bKV6z4EA2jU'

/** Inject WebSocket proxy into the page before load. */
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

async function newIrisPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.addInitScript(wsInitScript)
  return page
}

async function waitForWS(page: Page, timeoutMs = 20_000): Promise<void> {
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

async function sendText(page: Page, text: string): Promise<void> {
  const sent = await page.evaluate((t) => {
    return (window as any).__sendToIris({ type: 'text_input', text: t })
  }, text)
  if (!sent) throw new Error('WS not open when sendText called')
}

async function resetConversation(page: Page): Promise<void> {
  const sent = await page.evaluate(() => {
    return (window as any).__sendToIris({ type: 'reset' })
  })
  if (!sent) throw new Error('WS not open when resetConversation called')
  await page.waitForTimeout(1_000)
}

/** Count assistant turns visible in the chat history. */
async function countAssistantTurns(page: Page): Promise<number> {
  return page.locator('.turn.turn-assistant').count()
}

/** Count user turns visible in the chat history. */
async function countUserTurns(page: Page): Promise<number> {
  return page.locator('.turn.turn-user').count()
}

/** Wait for a flashcard widget to be visible (the fc-widget class). */
async function waitForFlashcard(page: Page, timeoutMs = 30_000): Promise<void> {
  await page.waitForSelector('.fc-widget', { timeout: timeoutMs })
}

/** Submit answers to 2 flashcard cards by clicking the first option on each. */
async function answerTwoFlashcards(page: Page): Promise<void> {
  for (let i = 0; i < 2; i++) {
    // Wait for an enabled flashcard option
    await page.waitForSelector('.fc-option:not([disabled])', { timeout: 10_000 })
    const opts = await page.locator('.fc-option:not([disabled])').all()
    if (opts.length === 0) break
    await opts[0].click()
    // Brief pause for the card animation/advance
    await page.waitForTimeout(400)
  }
}

/** Answer all cards on the current page and wait for the result screen. */
async function answerAllFlashcards(page: Page, maxCards = 20): Promise<void> {
  for (let i = 0; i < maxCards; i++) {
    const result = await page.locator('.fc-result').first().isVisible({ timeout: 300 }).catch(() => false)
    if (result) break
    const opts = await page.locator('.fc-option:not([disabled])').all()
    if (opts.length === 0) break
    await opts[0].click()
    await page.waitForTimeout(500)
  }
}

test.describe('Flashcard widget persistence', () => {
  let context: BrowserContext

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    })
    await context.addCookies([{
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.site',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }])
  })

  test.afterAll(async () => {
    await context.close()
  })

  test('flashcard widget persists through reload — no empty bubble, no duplicates', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    // Reset to clean state
    await resetConversation(page)

    // Ask for a flashcard quiz (small count so it's fast)
    await sendText(page, 'Give me a quick flashcard matching quiz, 3 cards')

    // Wait for the flashcard widget to appear
    await waitForFlashcard(page, 40_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-01-widget-appeared.png'),
      fullPage: false,
    })

    // Count turns before answering
    const userTurnsBefore = await countUserTurns(page)

    // Answer 2 of the cards
    await answerTwoFlashcards(page)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-02-answered-2.png'),
      fullPage: false,
    })

    // ── RELOAD ──
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    await page.addInitScript(wsInitScript)
    await waitForWS(page, 20_000)

    // Wait for history to load
    await page.waitForTimeout(2_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-03-after-reload.png'),
      fullPage: false,
    })

    // 1. Flashcard widget should still be visible (no empty IRIS bubble in its place)
    const fcVisible = await page.locator('.fc-widget').first().isVisible({ timeout: 5_000 }).catch(() => false)
    expect(fcVisible, 'flashcard widget should be visible after reload').toBe(true)

    // 2. No empty assistant turns (every assistant .turn must have text or a widget)
    const emptyAssistantTurns = await page.evaluate(() => {
      const turns = Array.from(document.querySelectorAll('.turn.turn-assistant'))
      return turns.filter((t) => {
        const hasText = (t.querySelector('.text')?.textContent?.trim() ?? '') !== ''
        const hasWidget = t.querySelector('.fc-widget, .fcf-widget, .gp-widget, .def-widget, .fb-widget, .quiz-entry') !== null
        return !hasText && !hasWidget
      }).length
    })
    expect(emptyAssistantTurns, 'no empty assistant bubbles after reload').toBe(0)

    // 3. No duplicate user messages — count of user turns after reload
    //    should equal count before reload (server replays from D1, not from client state)
    const userTurnsAfter = await countUserTurns(page)
    expect(userTurnsAfter, 'user message count should not grow on reload').toBeLessThanOrEqual(userTurnsBefore)

    await page.close()
  })

  test('flashcard widget persists through visibility change (app-switch simulation)', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)
    await sendText(page, 'Start a flashcard quiz, 3 cards')
    await waitForFlashcard(page, 40_000)

    // Simulate app-switch: set document to hidden, then visible again
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'hidden' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Wait for reconnect
    await waitForWS(page, 20_000)
    await page.waitForTimeout(2_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-04-after-visibility-change.png'),
      fullPage: false,
    })

    // Widget should still be visible after app-switch
    const fcVisible = await page.locator('.fc-widget').first().isVisible({ timeout: 5_000 }).catch(() => false)
    expect(fcVisible, 'flashcard widget visible after app-switch').toBe(true)

    // No empty assistant bubbles
    const emptyAssistantTurns = await page.evaluate(() => {
      const turns = Array.from(document.querySelectorAll('.turn.turn-assistant'))
      return turns.filter((t) => {
        const hasText = (t.querySelector('.text')?.textContent?.trim() ?? '') !== ''
        const hasWidget = t.querySelector('.fc-widget, .fcf-widget, .gp-widget, .def-widget, .fb-widget, .quiz-entry') !== null
        return !hasText && !hasWidget
      }).length
    })
    expect(emptyAssistantTurns, 'no empty assistant bubbles after app-switch').toBe(0)

    await page.close()
  })

  test('in-progress flashcard resumes at correct card after app-switch reconnect', async () => {
    // Bug: widget always started at card 1 after reconnect because FlashcardActive
    // had no initialIndex prop — widgetInProgress data from server was never passed.
    // Fix: FlashcardActive now accepts initialIndex + savedAnswers; App.tsx looks up
    // widgetInProgress and passes them; key includes resumeIndex to force remount.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)
    await sendText(page, 'Give me a quick flashcard matching quiz, 3 cards')
    await waitForFlashcard(page, 40_000)

    // Confirm we start at card 1
    const counterBefore = await page.locator('.fc-header-counter').first().textContent({ timeout: 5_000 })
    expect(counterBefore?.trim(), 'should start at card 1').toBe('1 / 3')

    // Answer 2 cards — advances to card 3
    await answerTwoFlashcards(page)
    await page.waitForTimeout(200)

    // Verify we're now at card 3 before the app-switch
    const counterAtThree = await page.locator('.fc-header-counter').first().textContent({ timeout: 5_000 })
    expect(counterAtThree?.trim(), 'should be at card 3 after answering 2').toBe('3 / 3')

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-resume-01-at-card-3.png'),
      fullPage: false,
    })

    // ── Simulate app-switch (visibility hidden → visible, WS drops and reconnects) ──
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'hidden' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Wait for WS to reconnect and server to replay widget_in_progress
    await waitForWS(page, 20_000)
    await page.waitForTimeout(2_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-resume-02-after-switch.png'),
      fullPage: false,
    })

    // ── Core assertion: widget must resume at card 3, not card 1 ──
    const counterAfter = await page.locator('.fc-header-counter').first().textContent({ timeout: 8_000 })
    expect(counterAfter?.trim(), 'widget must resume at card 3 after app-switch — not reset to card 1').toBe('3 / 3')

    // The unanswered card should have enabled options (not disabled)
    const enabledOpts = await page.locator('.fc-option:not([disabled])').count()
    expect(enabledOpts, 'unanswered card 3 should have enabled options').toBeGreaterThan(0)

    // Answer the last card and verify result appears
    await page.locator('.fc-option:not([disabled])').first().click()
    await page.waitForTimeout(500)
    const resultVisible = await page.locator('.fc-result').first().isVisible({ timeout: 10_000 }).catch(() => false)
    expect(resultVisible, 'result should appear after answering the final card').toBe(true)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-resume-03-result.png'),
      fullPage: false,
    })

    await page.close()
  })

  test('zero-answer app-switch: opened-but-not-started set restores at card 1', async () => {
    // Regression: a set that was opened (widget_session row created) but not
    // started (current_item = 0, no widget_answers rows) was silently lost after
    // app-switch / reconnect. The restore path skipped sessions with no answers,
    // so the widget disappeared. Now widget_in_progress always includes the
    // widget payload regardless of answer count; the client injects it back into
    // the history turn so the user can continue from card 1.
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)
    await sendText(page, 'Give me a quick flashcard matching quiz, 3 cards')
    await waitForFlashcard(page, 40_000)

    // Verify we start at card 1 — no answers yet.
    const counterBefore = await page.locator('.fc-header-counter').first().textContent({ timeout: 5_000 })
    expect(counterBefore?.trim(), 'should start at card 1 of 3').toBe('1 / 3')

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-zero-answer-01-card1-before-switch.png'),
      fullPage: false,
    })

    // ── Simulate app-switch WITHOUT answering any cards ──
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'hidden' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get() { return 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })

    // Wait for WS to reconnect and server to replay widget_in_progress.
    await waitForWS(page, 20_000)
    await page.waitForTimeout(2_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-zero-answer-02-after-switch.png'),
      fullPage: false,
    })

    // Widget must still be visible at card 1.
    const fcVisible = await page.locator('.fc-widget').first().isVisible({ timeout: 5_000 }).catch(() => false)
    expect(fcVisible, 'flashcard widget must be visible after zero-answer app-switch').toBe(true)

    const counterAfter = await page.locator('.fc-header-counter').first().textContent({ timeout: 8_000 })
    expect(counterAfter?.trim(), 'widget must remain at card 1 after zero-answer app-switch').toBe('1 / 3')

    // Options on card 1 must be enabled (not disabled / already-answered).
    const enabledOpts = await page.locator('.fc-option:not([disabled])').count()
    expect(enabledOpts, 'card 1 should have enabled options after restore').toBeGreaterThan(0)

    // Confirm the user can still answer — advance to card 2.
    await page.locator('.fc-option:not([disabled])').first().click()
    await page.waitForTimeout(400)
    const counterAfterAnswer = await page.locator('.fc-header-counter').first().textContent({ timeout: 5_000 })
    expect(counterAfterAnswer?.trim(), 'should advance to card 2 after answering').toBe('2 / 3')

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-zero-answer-03-answered-card1.png'),
      fullPage: false,
    })

    await page.close()
  })

  test('completed flashcard result persists through reload', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)

    await resetConversation(page)
    await sendText(page, 'Start a flashcard quiz, 3 cards')
    await waitForFlashcard(page, 40_000)

    // Answer all cards (click first option repeatedly until result appears)
    // FlashcardResult uses class "fc-widget fc-result" (not fc-results).
    const maxAttempts = 10
    for (let i = 0; i < maxAttempts; i++) {
      const result = await page.locator('.fc-result').first().isVisible({ timeout: 500 }).catch(() => false)
      if (result) break
      const opts = await page.locator('.fc-option:not([disabled])').all()
      if (opts.length === 0) break
      await opts[0].click()
      await page.waitForTimeout(400)
    }

    // Verify result is showing before reload
    const resultBefore = await page.locator('.fc-result').first().isVisible({ timeout: 8_000 }).catch(() => false)
    expect(resultBefore, 'result should appear after answering all cards').toBe(true)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-05-results-before-reload.png'),
      fullPage: false,
    })

    // Reload
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    await page.addInitScript(wsInitScript)
    await waitForWS(page, 20_000)
    await page.waitForTimeout(2_000)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-persist-06-results-after-reload.png'),
      fullPage: false,
    })

    // Result should still be showing after reload
    const resultAfter = await page.locator('.fc-result').first().isVisible({ timeout: 5_000 }).catch(() => false)
    expect(resultAfter, 'completed result should be visible after reload').toBe(true)

    await page.close()
  })

  test('iOS WebKit: selection outline does not carry over to next card after tap', async ({ browser }) => {
    // Verify item 1 fix: @media (hover:hover) guard on .fc-option:hover means
    // tap-triggered hover states do not bleed onto the next card.
    const iosCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      isMobile: true,
      hasTouch: true,
    })
    await iosCtx.addCookies([{
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.site',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }])
    const page = await newIrisPage(iosCtx)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)
    await sendText(page, 'Give me a quick flashcard matching quiz, 5 cards')
    await waitForFlashcard(page, 40_000)

    // Use tap() to simulate a touch event (not click) — closest to real iOS behavior
    await page.waitForSelector('.fc-option:not([disabled])', { timeout: 10_000 })
    const opts = await page.locator('.fc-option:not([disabled])').all()
    if (opts.length > 0) {
      await opts[0].tap()
    }
    // Wait for card to advance (400ms timeout in component + buffer)
    await page.waitForTimeout(700)

    // After advancing to the next card, no option should have the accent border
    // from iOS sticky hover. All options on the new card should have --border color.
    const hasAccentBorder = await page.evaluate(() => {
      const accentColor = getComputedStyle(document.documentElement)
        .getPropertyValue('--accent').trim()
      const opts = Array.from(document.querySelectorAll('.fc-option:not([disabled])'))
      return opts.some((el) => {
        const bc = getComputedStyle(el).borderColor
        // Check whether the computed border matches the accent color (#c75d3a → rgb(199,93,58))
        return bc.includes('199') && bc.includes('93') && bc.includes('58')
      })
    })
    expect(hasAccentBorder, 'no option on the next card should have accent border after iOS tap').toBe(false)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-ios-no-hover-carryover.png'),
      fullPage: false,
    })
    await page.close()
    await iosCtx.close()
  })

  test('two sets in a row: each set result in own bubble (item 3 fix)', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    // First set
    await sendText(page, 'Start a flashcard quiz, 3 cards')
    await waitForFlashcard(page, 40_000)
    await answerAllFlashcards(page)

    // Wait for first result screen and debrief
    await page.locator('.fc-result').first().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(5_000) // allow debrief to arrive

    // Second set
    await sendText(page, 'Give me another flashcard quiz, 3 cards')
    await waitForFlashcard(page, 40_000)
    await answerAllFlashcards(page)
    await page.locator('.fc-result').last().waitFor({ timeout: 15_000 })
    await page.waitForTimeout(3_000) // allow debrief to arrive

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'fc-two-sets-01-both-results.png'),
      fullPage: true,
    })

    // Both result widgets should be in their OWN full-width exercise bubbles.
    // Count distinct .fc-result elements — there must be exactly 2.
    const resultCount = await page.locator('.fc-result').count()
    expect(resultCount, 'both set results should be visible').toBe(2)

    // The debrief bubble (last assistant turn with text) must NOT contain a widget.
    const lastAssistantText = await page.evaluate(() => {
      const turns = Array.from(document.querySelectorAll('.turn.turn-assistant'))
      // Find the last assistant turn that has non-empty text
      for (let i = turns.length - 1; i >= 0; i--) {
        const text = turns[i].querySelector('.text')?.textContent?.trim() ?? ''
        if (text) {
          // Check whether this turn's DOM also contains a fc-widget (which would be the bug)
          return { text, hasWidget: turns[i].querySelector('.fc-widget') !== null }
        }
      }
      return null
    })
    if (lastAssistantText) {
      expect(lastAssistantText.hasWidget, 'debrief bubble must not contain a flashcard widget').toBe(false)
    }

    await page.close()
  })
})
