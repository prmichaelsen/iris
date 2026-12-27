/* @scry.entry
id: code.iris-conjugation-card-live-spec~f4efa5cc
kind: code
status: active
weight: 0.5
tags: ["topic:iris", "iris", "topic:testing", "testing", "topic:drill", "drill"]
summary: >
  Live check on askiris.chat with the shared E2E account: a conjugation drill
  asked for in typed chat or on a call shows a card and stays closed until
  Start drill, keeps the card after close and reload, at five screen sizes.
  Also: conjugation card, live call drill, IRIS_DRILL_CLIP, screenshots.
rationale: >
  Reusable proof that a drill does not open by itself or end a live call.
applies: >
  verifying iris drill opening on production, checking a call survives an exercise
seeded_questions:
  - "How do I check on the live site that a drill stays closed?"
  - "iris live conjugation card call check"
@scry.entry.end */
/**
 * IRIS_DRILL_CLIP=<wav> — also run the on-a-call check with this clip.
 */
import { test, expect, chromium, type Page } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SESSION_COOKIE, wsAndAudioTapScript, navigateAndConnect, sendText, resetConversation } from './voice-helpers'

const SHOTS = path.resolve('tests/e2e/screenshots/conjugation-card')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(240_000)

const SIZES = {
  phone: { width: 390, height: 844 },
  narrow: { width: 320, height: 640 },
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

async function checkStaysClosed(page: Page, label: string) {
  const card = page.getByRole('button', { name: /^Start drill:/ }).last()
  await card.waitFor({ state: 'visible', timeout: 90_000 })
  await page.waitForTimeout(8_000) // let the reply finish
  await expect(page.locator('.quiz-overlay')).toHaveCount(0)
  await page.screenshot({ path: path.join(SHOTS, `${label}-card-phone.png`) })
  return card
}

test('drill in typed chat stays closed until Start drill', async () => {
  const { browser, page } = await open()
  await resetConversation(page)
  await sendText(page, 'Starte bitte eine Konjugationsübung mit fahren und sprechen.')
  const card = await checkStaysClosed(page, 'chat')
  for (const [name, size] of Object.entries(SIZES)) {
    await page.setViewportSize(size)
    await page.waitForTimeout(400)
    await card.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: path.join(SHOTS, `chat-card-${name}.png`) })
  }
  await page.setViewportSize(SIZES.phone)
  await card.click()
  await expect(page.locator('.quiz-overlay')).toBeVisible()
  await page.screenshot({ path: path.join(SHOTS, 'chat-open-phone.png') })
  await page.getByRole('button', { name: 'Close conjugation drill' }).click()
  await expect(page.locator('.quiz-overlay')).toHaveCount(0)
  await expect(card).toBeVisible()
  await navigateAndConnect(page) // a reload keeps the card
  await expect(page.getByRole('button', { name: /^Start drill:/ }).last()).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.quiz-overlay')).toHaveCount(0)
  await browser.close()
})

test('drill asked for on a call does not end the call', async () => {
  const clip = process.env.IRIS_DRILL_CLIP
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
    await checkStaysClosed(page, 'call')
    const end = page.getByRole('button', { name: /end/i }).first()
    await expect(end).toBeVisible() // the call is still on
    await end.click()
  } finally {
    await setTextOnly(wasTextOnly)
    await browser.close()
  }
})
