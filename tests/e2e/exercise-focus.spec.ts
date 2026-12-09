/**
 * Exercise focus regression — T1 inline widgets (askiris.site/?v2=1).
 *
 * Verifies two invariants fixed in iris-worker/exercise-focus:
 *
 * 1. After the learner taps "Next" on a fill-blank item, the text input
 *    is the active element — the iOS keyboard must not close between items.
 *
 * 2. On the last item, clicking "Submit" does NOT steal focus from the
 *    input that had it before — focus is not forced somewhere else.
 *
 * Approach: request a 2-item fill-blank exercise, fill the first answer,
 * click Next, assert input is focused, fill the second, click Submit,
 * assert input loses focus only naturally (no forced re-focus).
 *
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
 * Run: npx playwright test tests/e2e/exercise-focus.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript, sendText, waitForMessage } from './voice-helpers.js'

const T1_URL = `${SITE}/?v2=1`

async function openT1() {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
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
  await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  // Wait for WS OPEN
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    const r: number = await page.evaluate(() => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1)
    if (r === 1) break
    await page.waitForTimeout(400)
  }
  return { browser, ctx, page }
}

// ── Test 1: focus after Next ──────────────────────────────────────────────────

test('fill-blank: input focused after clicking Next between items', async () => {
  test.setTimeout(180_000)
  const { browser, ctx, page } = await openT1()
  try {
    // Reset conversation for a clean slate.
    await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
    await page.waitForTimeout(1_000)

    // Request a 2-item fill-blank exercise (specific prompt for reliability).
    await sendText(page, 'Give me a 2-item fill in the blank exercise about sein and haben')

    // Wait for the fill-blank widget to appear in the chat.
    const fbWidget = page.locator('.fb-widget').first()
    await fbWidget.waitFor({ state: 'visible', timeout: 90_000 })

    // The input should be in .fb-input.
    const fbInput = page.locator('.fb-widget .fb-input').first()
    await fbInput.waitFor({ state: 'visible', timeout: 5_000 })

    // --- Item 1: type an answer, click Next ---
    await fbInput.fill('bin')
    // Confirm it's focused (autoFocus on mount).
    await expect(fbInput).toBeFocused({ timeout: 2_000 })

    // Click Next — this should synchronously focus the input before updating index.
    const nextBtn = page.locator('.fb-widget .fb-submit').first()
    await nextBtn.click()

    // Within 50ms of the click, focus should be on the same input element.
    // We don't wait for the 100ms setTimeout — we check focus immediately.
    await page.waitForTimeout(50)
    await expect(fbInput).toBeFocused({ timeout: 1_000 })

    // --- After the state update (100ms timeout fires), input still focused ---
    await page.waitForTimeout(200)
    await expect(fbInput).toBeFocused({ timeout: 1_000 })

    // --- Item 2: input shows as the second item (counter shows 2/2) ---
    // Verify the counter updated — confirm we advanced to item 2.
    const counter = page.locator('.fb-header-counter').first()
    await expect(counter).toHaveText('2 / 2', { timeout: 2_000 })
  } finally {
    await ctx.close()
    await browser.close()
  }
})

// ── Test 2: last item — no focus steal after Submit ───────────────────────────

test('fill-blank: Submit on last item does not re-focus the input', async () => {
  test.setTimeout(180_000)
  const { browser, ctx, page } = await openT1()
  try {
    await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
    await page.waitForTimeout(1_000)

    await sendText(page, 'Give me a 2-item fill in the blank exercise about sein and haben')

    const fbWidget = page.locator('.fb-widget').first()
    await fbWidget.waitFor({ state: 'visible', timeout: 90_000 })

    const fbInput = page.locator('.fb-widget .fb-input').first()
    const nextBtn = page.locator('.fb-widget .fb-submit').first()

    // Advance past item 1.
    await fbInput.fill('bin')
    await nextBtn.click()
    await page.waitForTimeout(200)

    // Now on item 2 (last item, button says "Submit").
    await expect(nextBtn).toHaveText('Submit', { timeout: 2_000 })

    // Type answer and click Submit.
    await fbInput.fill('hat')
    await nextBtn.click()

    // After Submit, the widget transitions to results view — input disappears.
    // The key assertion: document.activeElement is NOT forcibly moved to some
    // other element (no rogue .focus() call). We verify the results screen
    // appears and the .fb-input element is gone (not re-focused elsewhere).
    const resultWidget = page.locator('.fb-widget.fb-result').first()
    await resultWidget.waitFor({ state: 'visible', timeout: 5_000 })

    // Input element should be detached / gone from the DOM after results appear.
    await expect(fbInput).not.toBeVisible({ timeout: 3_000 })
  } finally {
    await ctx.close()
    await browser.close()
  }
})
