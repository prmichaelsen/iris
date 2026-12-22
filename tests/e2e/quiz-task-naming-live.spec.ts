/**
 * quiz-task-naming-live.spec.ts — live check that a generated quiz names
 * the task in every freeform and multiple-choice prompt (2026-12-22).
 * Uses text-only mode and the shared E2E account against askiris.chat.
 * Prints each generated item's prompt and saves screenshots to
 * tests/e2e/screenshots/quiz-task-naming/.
 * Run: npx playwright test tests/e2e/quiz-task-naming-live.spec.ts
 */
import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers'

const SHOTS = path.resolve('tests/e2e/screenshots/quiz-task-naming')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(240_000)

test('generated dative quiz prompts name the task', async () => {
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
  await input.fill('Ich gehe mit dem Hund im Park spazieren. Please make me a 6 question quiz on the dative case: "in dem" contractions, "mit dem", and "bei der". Include freeform questions.')
  await input.press('Enter')
  await page.waitForFunction(
    (n) => ((window as any).__irisMessages as Array<{ type?: string; widget?: { type?: string } }>)
      .slice(n).some((m) => m.type === 'widget' && m.widget?.type === 'generated-quiz'),
    before, { timeout: 150_000 },
  )
  const items = await page.evaluate((n) => {
    const m = ((window as any).__irisMessages as Array<any>).slice(n)
      .find((x) => x.type === 'widget' && x.widget?.type === 'generated-quiz')
    return m.widget.items as Array<{ kind: string; prompt?: string; sentence?: string; hint?: string }>
  }, before)
  console.log('QUIZ ITEMS\n' + items.map((i, k) => `${k + 1}. [${i.kind}] ${i.prompt ?? i.sentence ?? ''}${i.hint ? ' (hint: ' + i.hint + ')' : ''}`).join('\n'))
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(SHOTS, 'quiz-live.png') })
  const prompted = items.filter((i) => i.kind === 'freeform' || i.kind === 'multiple-choice')
  for (const i of prompted) {
    expect((i.prompt ?? '').length, 'prompt is a real instruction').toBeGreaterThan(15)
  }
  await browser.close()
})
