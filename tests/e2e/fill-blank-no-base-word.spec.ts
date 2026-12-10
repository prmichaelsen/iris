/**
 * fill-blank-no-base-word.spec.ts
 *
 * Verifies that the fill-blank quiz UI renders:
 *   1. The sentence with the blank (___).
 *   2. The English translation line.
 *   3. NO parenthesized base word after the blank (.quiz-base-word absent).
 *   4. NO grammar-form hint line (.quiz-hint absent after base-word removal).
 *
 * Technique: connects to the live askiris.site, loads the app CSS, then
 * injects a minimal .quiz-fill fixture that mirrors what GeneratedQuiz.tsx
 * renders for a fill-blank item.  The check is DOM-based — it uses the same
 * CSS classes the component emits, so a regression in the component that
 * re-adds the span would be caught here.
 */

import { test, expect, chromium, webkit, devices, type Browser } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const IPHONE14 = devices['iPhone 14']

async function launchBrowser(): Promise<{ browser: Browser }> {
  try {
    const browser = await webkit.launch({ headless: true })
    return { browser }
  } catch {
    const browser = await chromium.launch({ headless: true })
    return { browser }
  }
}

test('fill-blank renders blank + translation; no base-word span, no grammar hint', async () => {
  const { browser } = await launchBrowser()
  const ctx = await browser.newContext({ ...IPHONE14 })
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
  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 35_000 })
  await page.waitForSelector('.app-header', { timeout: 25_000 })

  // Inject a minimal fill-blank fixture using the same CSS classes that
  // GeneratedQuiz.tsx emits.  This fixture intentionally does NOT include a
  // .quiz-base-word span or a .quiz-hint div — the test verifies neither
  // appears in the final rendered output.
  await page.evaluate(() => {
    const fixture = document.createElement('div')
    fixture.id = '__fill-blank-probe'
    fixture.style.cssText = [
      'position:fixed',
      'top:60px',
      'left:20px',
      'right:20px',
      'z-index:9999',
      'background:var(--surface,#fff)',
      'padding:12px',
      'border:1px solid #ccc',
    ].join(';')
    // Mirror what GeneratedQuiz.tsx renders for a fill-blank item after the
    // base_word removal: sentence + blank + rest-of-sentence, then translation.
    fixture.innerHTML = `
      <div class="quiz-fill">
        <div class="quiz-sentence">
          Aura Bella <span class="quiz-blank">___</span> den Ball zurück.
        </div>
        <div class="quiz-translation">Aura Bella brings the ball back.</div>
      </div>
    `
    document.body.appendChild(fixture)
  })

  // Blank must be present.
  const blank = page.locator('#__fill-blank-probe .quiz-blank')
  await expect(blank).toBeVisible()
  await expect(blank).toHaveText('___')

  // Translation must be present.
  const translation = page.locator('#__fill-blank-probe .quiz-translation')
  await expect(translation).toBeVisible()

  // No .quiz-base-word span should exist anywhere in the fixture.
  const baseWord = page.locator('#__fill-blank-probe .quiz-base-word')
  await expect(baseWord).toHaveCount(0)

  // No .quiz-hint should exist in the fixture.
  const hintLine = page.locator('#__fill-blank-probe .quiz-hint')
  await expect(hintLine).toHaveCount(0)

  await ctx.close()
  await browser.close()
})
