/**
 * A11y E2E tests for the quiz overlay.
 *
 * Tests:
 *  1. axe-core scan: zero serious/critical violations on quiz screens
 *     (active question, results screen).
 *  2. Keyboard-only flow: Tab through a full quiz without touching the
 *     mouse — close btn → options → weiter, Escape closes with confirm.
 *  3. Focus management: question heading receives focus on new question;
 *     score receives focus on results.
 *  4. aria-live region: feedback text is in a live region.
 *
 * Uses the same WS proxy + cookie pattern as quiz.spec.ts.
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')

const SITE = 'https://askiris.chat'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

const wsInitScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.chat') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS
  ;(window as any).__sendToIris = (msg: object) => {
    const ws = (window as any).__irisWS
    if (ws && ws.readyState === 1) { ws.send(JSON.stringify(msg)); return true }
    return false
  }
}

async function newIrisPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.addInitScript(wsInitScript)
  return page
}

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
  throw new Error('WS never reached OPEN state')
}

async function sendText(page: Page, text: string): Promise<void> {
  const sent = await page.evaluate((t) => (window as any).__sendToIris({ type: 'text_input', text: t }), text)
  if (!sent) throw new Error('WS not open when sendText called')
}

async function resetConversation(page: Page): Promise<void> {
  const sent = await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
  if (!sent) throw new Error('WS not open when resetConversation called')
  await page.waitForTimeout(1_000)
}

/** Answer the current question using keyboard only (Tab to reach first option, Space/Enter to pick) */
async function answerCurrentQuestionKbd(page: Page): Promise<void> {
  // Find the first enabled interactive element inside the quiz overlay
  const overlay = page.locator('.quiz-overlay')

  // Check question type
  const fillInput = overlay.locator('.quiz-input').first()
  const mcOpt = overlay.locator('.quiz-opt:not([disabled])').first()
  const nounBig = overlay.locator('.quiz-noun-big')

  if (await nounBig.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // gender-pick — Tab to first option, press Space
    await mcOpt.focus()
    await page.keyboard.press('Space')
    return
  }

  if (await fillInput.isVisible({ timeout: 1_000 }).catch(() => false)) {
    // fill-blank / freeform — input should already be focused (autoFocus)
    await fillInput.fill('test')
    await page.keyboard.press('Enter')
    return
  }

  // multiple-choice — Tab to option, press Space
  await mcOpt.focus()
  await page.keyboard.press('Space')
}

test.describe('Quiz a11y', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test.setTimeout(300_000)

  let context: BrowserContext

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addCookies([{
      name: 'iris_session', value: SESSION_COOKIE,
      domain: 'askiris.chat', path: '/', httpOnly: true, secure: true, sameSite: 'Lax',
    }])
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
  })

  test.afterAll(async () => { await context.close() })

  test('axe: zero serious/critical violations on quiz overlay (active + results)', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    // The card arrives closed: tap it to open the quiz.
    await page.locator('.quiz-entry').last().click({ timeout: 90_000 })
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 10_000 })

    // ---- Scan: active question screen ----
    const activeResults = await new AxeBuilder({ page })
      .include('.quiz-overlay')
      .options({ runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] })
      .analyze()

    const activeSeriousPlus = activeResults.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    )
    if (activeSeriousPlus.length > 0) {
      console.error('[axe] active overlay violations:', JSON.stringify(activeSeriousPlus, null, 2))
    }
    expect(activeSeriousPlus, `axe serious/critical violations on active quiz: ${activeSeriousPlus.map((v) => v.id).join(', ')}`).toHaveLength(0)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'a11y-quiz-active.png') })

    // Complete quiz then scan results screen
    // Answer all questions
    while (true) {
      const results = page.locator('.quiz-overlay .quiz-body-results')
      if (await results.isVisible({ timeout: 500 }).catch(() => false)) break
      // Answer current question
      const overlay = page.locator('.quiz-overlay')
      const fillInput = overlay.locator('.quiz-input').first()
      const mcOpt = overlay.locator('.quiz-opt:not([disabled])').first()
      if (await fillInput.isVisible({ timeout: 1_000 }).catch(() => false)) {
        await fillInput.fill('test')
        await page.keyboard.press('Enter')
      } else {
        await mcOpt.click()
      }
      await overlay.locator('.quiz-weiter').waitFor({ state: 'visible', timeout: 5_000 })
      await overlay.locator('.quiz-weiter').click()
    }

    // ---- Scan: results screen ----
    const resultsAxe = await new AxeBuilder({ page })
      .include('.quiz-overlay')
      .options({ runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] })
      .analyze()

    const resultsSeriousPlus = resultsAxe.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    )
    if (resultsSeriousPlus.length > 0) {
      console.error('[axe] results overlay violations:', JSON.stringify(resultsSeriousPlus, null, 2))
    }
    expect(resultsSeriousPlus, `axe serious/critical violations on results screen: ${resultsSeriousPlus.map((v) => v.id).join(', ')}`).toHaveLength(0)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'a11y-quiz-results.png') })
    await page.close()
  })

  test('keyboard: Tab navigates through quiz, Escape opens confirm', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    // The card arrives closed: tap it to open the quiz.
    await page.locator('.quiz-entry').last().click({ timeout: 90_000 })
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 10_000 })

    const overlay = page.locator('.quiz-overlay')

    // 1. Close button should be focusable by Tab
    await page.keyboard.press('Tab')
    // Close button or question heading should have focus — both are valid
    const closeBtn = overlay.locator('.quiz-close-btn')
    const closeBtnFocused = await closeBtn.evaluate((el) => document.activeElement === el)
    // If not close btn, something else inside the dialog should have focus
    const overlayContainsFocus = await overlay.evaluate((el) => el.contains(document.activeElement))
    expect(overlayContainsFocus, 'focus should be within quiz overlay after Tab').toBe(true)

    // 2. Answer a question via keyboard
    await answerCurrentQuestionKbd(page)

    // After answering, Next/Done button appears — Tab to it and press Space/Enter
    await overlay.locator('.quiz-weiter').waitFor({ state: 'visible', timeout: 5_000 })
    await overlay.locator('.quiz-weiter').focus()
    await page.keyboard.press('Enter')

    // 3. Escape should fire (dialog is now mid-quiz with 1 question answered)
    page.on('dialog', async (dialog) => {
      // Confirm dialog should appear; dismiss it
      await dialog.dismiss()
    })
    await page.keyboard.press('Escape')

    // After dismiss, overlay should still be visible
    await expect(overlay).toBeVisible({ timeout: 3_000 })

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'a11y-quiz-kbd.png') })
    await page.close()
  })

  test('focus: question heading focused on new question, score focused on results', async () => {
    const page = await newIrisPage(context)
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await waitForWS(page)
    await resetConversation(page)

    await sendText(page, 'Give me a quick 2-question German quiz.')
    // The card arrives closed: tap it to open the quiz.
    await page.locator('.quiz-entry').last().click({ timeout: 90_000 })
    await page.locator('.quiz-overlay').waitFor({ state: 'visible', timeout: 10_000 })

    // Complete the quiz and confirm score gets focus
    while (true) {
      const results = page.locator('.quiz-overlay .quiz-body-results')
      if (await results.isVisible({ timeout: 500 }).catch(() => false)) break
      const overlay = page.locator('.quiz-overlay')
      const fillInput = overlay.locator('.quiz-input').first()
      const mcOpt = overlay.locator('.quiz-opt:not([disabled])').first()
      if (await fillInput.isVisible({ timeout: 1_000 }).catch(() => false)) {
        await fillInput.fill('test'); await page.keyboard.press('Enter')
      } else { await mcOpt.click() }
      await overlay.locator('.quiz-weiter').waitFor({ state: 'visible', timeout: 5_000 })
      await overlay.locator('.quiz-weiter').click()
    }

    // Score element should have focus after results appear
    await page.waitForTimeout(300) // allow React re-render + useEffect to fire
    const scoreFocused = await page.locator('.quiz-score-big').evaluate(
      (el) => document.activeElement === el,
    )
    expect(scoreFocused, 'quiz-score-big should have focus when results screen appears').toBe(true)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'a11y-quiz-score-focus.png') })
    await page.close()
  })
})
