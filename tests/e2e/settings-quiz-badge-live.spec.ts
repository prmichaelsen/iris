/* @scry.entry
id: code.iris-settings-quiz-badge-live-spec~cdef6acc
kind: code
status: active
weight: 0.5
tags: ["topic:iris", "iris", "topic:testing", "testing", "topic:quiz", "quiz", "topic:settings", "settings"]
summary: >
  Live check on askiris.chat with the shared E2E account: the Settings
  speed gate and fonts at four screen sizes, a quiz in typed chat and on a
  call that stays closed until Start quiz, and no empty space under its
  badge. Also: screenshots, iris-speaking-speed, live quiz check.
rationale: >
  Reusable proof that a quiz does not open by itself on the live site.
applies: >
  verifying iris quiz opening, Settings gating or fonts on production
seeded_questions:
  - "How do I check on the live site that a quiz stays closed?"
  - "iris live settings speed gate screenshots"
@scry.entry.end */
/**
 * IRIS_PHASE=before|after  — after asserts the new behaviour.
 * IRIS_SPEED=shown|hidden  — whether the Settings speed section should show.
 * IRIS_QUIZ_CLIP=<wav>     — run the on-a-call quiz check with this clip.
 */
import { test, expect, chromium, type Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript, navigateAndConnect, sendText, resetConversation } from './voice-helpers'

const PHASE = process.env.IRIS_PHASE === 'after' ? 'after' : 'before'
const SPEED = process.env.IRIS_SPEED === 'hidden' ? 'hidden' : 'shown'
const SHOTS = path.resolve('tests/e2e/screenshots/settings-quiz-badge')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(240_000)

const SIZES = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
  ultrawide: { width: 3440, height: 1440 },
  portrait: { width: 1080, height: 1920 },
}

async function open(args: string[] = []) {
  const browser = await chromium.launch({ args })
  const ctx = await browser.newContext({ viewport: SIZES.phone, permissions: ['microphone'] })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat', path: '/',
    httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  await ctx.addInitScript(wsAndAudioTapScript)
  const page = await ctx.newPage()
  await navigateAndConnect(page)
  return { browser, page }
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('settings: speed gate and fonts', async () => {
  const { browser, page } = await open()
  console.log('site', SITE, 'phase', PHASE, 'speed', SPEED)
  await page.getByTestId('more-btn').click()
  await page.getByTestId('settings-btn').click()
  await expect(page.getByRole('switch', { name: 'Text-only mode' })).toBeVisible()
  const speedLabel = page.getByText('SPEAKING SPEED')
  if (SPEED === 'shown') await expect(speedLabel).toBeVisible()
  else {
    await expect(speedLabel).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Play sample' })).toHaveCount(0)
  }
  const fonts = await page.evaluate(() => Object.fromEntries(
    ['.settings-row-sub', '.settings-sample-text', '.settings-section-label', '.settings-speed-seg', '.settings-speed-side']
      .map((s) => {
        const el = document.querySelector(s)
        return [s, el ? getComputedStyle(el).fontFamily.split(',')[0] : null]
      }),
  ))
  console.log('fonts', JSON.stringify(fonts))
  if (PHASE === 'after') {
    expect(fonts['.settings-row-sub']).toBe('Georgia')
    if (SPEED === 'shown') {
      expect(fonts['.settings-sample-text']).toBe('Georgia')
      expect(fonts['.settings-speed-seg']).toBe('system-ui')
      expect(fonts['.settings-speed-side']).toBe('system-ui')
    }
    expect(fonts['.settings-section-label']).toBe('system-ui')
  }
  for (const [name, size] of Object.entries(SIZES)) {
    await page.setViewportSize(size)
    await page.waitForTimeout(300)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: path.join(SHOTS, `settings-${PHASE}-speed-${SPEED}-${name}.png`) })
  }
  await browser.close()
})

async function checkQuizCard(page: Page, label: string) {
  const card = page.locator('.quiz-entry').last()
  await card.waitFor({ state: 'visible', timeout: 90_000 })
  await page.waitForTimeout(8_000) // let the reply finish
  const opened = await page.locator('.quiz-overlay').count()
  console.log(label, 'quiz overlay open before any tap:', opened)
  await page.screenshot({ path: path.join(SHOTS, `${label}-${PHASE}-before-tap-phone.png`) })
  if (PHASE === 'before') {
    if (opened) {
      await page.locator('.quiz-overlay').getByRole('button', { name: 'Close' }).first().click()
      const confirm = page.locator('button', { hasText: 'Close quiz' })
      if (await confirm.isVisible().catch(() => false)) await confirm.click()
    }
  } else {
    expect(opened).toBe(0)
  }
  // The bubble that carries the badge: one translate button per text, none alone.
  const bubble = page.locator('.turn-assistant', { hasText: 'Quiz started' }).last()
  if (await bubble.count()) {
    await bubble.scrollIntoViewIfNeeded()
    const m = await bubble.evaluate((el) => ({
      height: Math.round(el.getBoundingClientRect().height),
      translate: el.querySelectorAll('.translate-swap-btn').length,
      text: (el.textContent ?? '').slice(0, 200),
    }))
    console.log(label, 'badge bubble', JSON.stringify(m))
    await page.screenshot({ path: path.join(SHOTS, `${label}-${PHASE}-badge-phone.png`) })
    await page.setViewportSize(SIZES.desktop)
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(SHOTS, `${label}-${PHASE}-badge-desktop.png`) })
    await page.setViewportSize(SIZES.phone)
    await page.waitForTimeout(500)
  }
  if (PHASE === 'after') {
    await card.click()
    await expect(page.locator('.quiz-overlay')).toBeVisible({ timeout: 10_000 })
    await page.screenshot({ path: path.join(SHOTS, `${label}-after-after-tap-phone.png`) })
  }
}

test('quiz in typed chat stays closed until Start quiz', async () => {
  test.skip(process.env.IRIS_SKIP_CHAT === '1')
  const { browser, page } = await open()
  await resetConversation(page)
  await sendText(page, 'Lass uns ein Quiz machen. Nur zwei Fragen.')
  await checkQuizCard(page, 'chat')
  await browser.close()
})

test('quiz asked for on a call stays closed until Start quiz', async () => {
  const clip = process.env.IRIS_QUIZ_CLIP
  test.skip(!clip)
  const { browser, page } = await open([
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${clip}%noloop`,
    '--autoplay-policy=no-user-gesture-required',
  ])
  // The shared account may be in text-only mode, which has no call button.
  const setTextOnly = (on: boolean) => page.evaluate(async (v) => {
    await fetch('/api/settings', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text_only_mode: v }),
    })
  }, on)
  const wasTextOnly = await page.evaluate(async () =>
    (await (await fetch('/api/settings', { credentials: 'include' })).json()).text_only_mode === true)
  try {
    await setTextOnly(false)
    await navigateAndConnect(page)
    await resetConversation(page)
    await page.getByRole('button', { name: /go live/i }).click({ timeout: 20_000 })
    await checkQuizCard(page, 'call')
    const end = page.getByRole('button', { name: /end/i }).first()
    if (await end.isVisible().catch(() => false)) await end.click()
  } finally {
    await setTextOnly(wasTextOnly)
    await browser.close()
  }
})
