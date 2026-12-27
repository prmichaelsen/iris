/**
 * quiz-reopen-live-live.spec.ts — live check that a generated quiz names
 * the task in every freeform and multiple-choice prompt (2026-12-22).
 * Uses text-only mode and the shared E2E account against askiris.chat.
 * Prints each generated item's prompt and saves screenshots to
 * tests/e2e/screenshots/quiz-reopen-live/.
 * Run: npx playwright test tests/e2e/quiz-reopen-live-live.spec.ts
 */
import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers'

const SHOTS = path.resolve('tests/e2e/screenshots/quiz-reopen-live')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(240_000)

test('generated quiz keeps answers across close and reopen', async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat', path: '/',
    httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)
  await page.goto(SITE, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    await fetch('/api/settings', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text_only_mode: true }),
    })
    for (const k of Object.keys(localStorage)) if (k.startsWith('iris.textOnlyMode.')) localStorage.removeItem(k)
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  const gateBtn = page.getByTestId('mic-gate-type-instead')
  if (await gateBtn.isVisible({ timeout: 8000 }).catch(() => false)) await gateBtn.click()
  const input = page.getByLabel('Message Iris')
  await expect(input).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('v2-status')).toHaveText('Idle', { timeout: 30_000 })

  const before = await page.evaluate(() => ((window as any).__irisMessages as unknown[]).length)
  await input.fill('Ich gehe mit dem Hund im Park spazieren. Please make me a 5 question quiz on the dative case: "in dem" contractions, "mit dem", and "bei der". Include a gender-pick question.')
  await input.press('Enter')
  await page.waitForFunction(
    (n) => ((window as any).__irisMessages as Array<{ type?: string; widget?: { type?: string } }>)
      .slice(n).some((m) => m.type === 'widget' && m.widget?.type === 'generated-quiz'),
    before, { timeout: 150_000 },
  )
  const shot = (n: string) => page.screenshot({ path: path.join(SHOTS, n + '.png') })
  await page.waitForTimeout(1500)
  // Answer one item.
  const answerOne = async () => {
    const inputEl = page.locator('.quiz-overlay input.quiz-input')
    const opts = page.locator('.quiz-overlay button.quiz-opt:not([disabled])')
    await expect(inputEl.or(opts.first())).toBeVisible({ timeout: 15_000 })
    if (await inputEl.isVisible()) {
      await inputEl.fill('dem Hund')
      await page.locator('.quiz-overlay').getByRole('button', { name: 'Check' }).click()
    } else {
      await opts.first().click()
    }
  }
  const next = page.locator('.quiz-overlay').getByRole('button', { name: /^(Next|Done)$/ })
  // The card arrives closed: tap Start quiz (or Continue) to open it.
  await page.locator('.quiz-entry').last().click({ timeout: 20_000 })
  await expect(page.locator('.quiz-overlay')).toBeVisible({ timeout: 20_000 })
  await shot('01-item1')
  for (let i = 0; i < 3; i++) {
    await answerOne()
    await expect(next).toBeVisible({ timeout: 60_000 })
    await next.click()
  }
  // Item 4: answer it, then close without pressing Next (the originator's case).
  await answerOne()
  await expect(next).toBeVisible({ timeout: 60_000 })
  await shot('02-item4-answered')
  await page.locator('.quiz-overlay').getByRole('button', { name: 'Close' }).first().click()
  await page.locator('button.btn-primary', { hasText: 'Close quiz' }).click()
  await expect(page.locator('.quiz-overlay')).toBeHidden({ timeout: 10_000 })
  await shot('03-closed')
  const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('quiz-')).map((k) => [k, (localStorage.getItem(k) ?? '').slice(0, 120)]))
  console.log('LOCALSTORAGE', JSON.stringify(saved))
  // Reopen
  await page.getByRole('button', { name: /^Continue quiz/ }).first().click()
  await expect(page.locator('.quiz-overlay')).toBeVisible({ timeout: 10_000 })
  await shot('04-reopened')
  // Answer item 4 again, item 5 (and any further items) to the end.
  for (let i = 0; i < 10; i++) {
    await answerOne()
    await expect(next).toBeVisible({ timeout: 60_000 })
    const label = (await next.textContent())?.trim()
    await next.click()
    if (label === 'Done') break
  }
  await page.waitForTimeout(2500)
  await shot('05-results')
  const rows = await page.evaluate(() => document.body.innerText)
  console.log('RESULTS TEXT\n' + rows.slice(0, 1500))
  expect(rows).not.toMatch(/\(empty\)/)
  await browser.close()
})
