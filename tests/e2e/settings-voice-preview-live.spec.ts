/**
 * settings-voice-preview-live.spec.ts — live check of the iris-settings split
 * (2026-12-22) against https://askiris.chat with the shared E2E account.
 *
 * Settings and the speaking speed control show for every user. Play sample
 * shows only when the account is in iris-voice-preview T1.
 *
 * IRIS_VOICE_PREVIEW_EXPECT=off (default): the account is not pinned; Settings
 *   and the speed control show, Play sample is hidden.
 * IRIS_VOICE_PREVIEW_EXPECT=on: the account is pinned T1; both show.
 *
 * Screenshots (390x844) go to tests/e2e/screenshots/settings-voice-preview/.
 * Run: npx playwright test tests/e2e/settings-voice-preview-live.spec.ts
 */
import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SESSION_COOKIE } from './voice-helpers'

const EXPECT = process.env.IRIS_VOICE_PREVIEW_EXPECT === 'on' ? 'on' : 'off'
const SHOTS = path.resolve('tests/e2e/screenshots/settings-voice-preview')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(90_000)

test(`Settings + speed show; Play sample is ${EXPECT}`, async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat', path: '/',
    httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.goto('https://askiris.chat/', { waitUntil: 'domcontentloaded' })
  const me = await page.evaluate(async () => (await fetch('/api/auth/me', { credentials: 'include' })).json())
  const treatment = me?.features?.['iris-voice-preview']?.treatment ?? null
  console.log('iris-voice-preview treatment:', treatment, '| iris-settings in bundle:', 'iris-settings' in (me?.features ?? {}))
  await page.getByTestId('more-btn').click()
  await page.getByTestId('settings-btn').click()
  await expect(page.getByText('SPEAKING SPEED')).toBeVisible()
  await expect(page.getByRole('button', { name: '1× speed', exact: true })).toBeVisible()
  const play = page.getByRole('button', { name: 'Play sample' })
  if (EXPECT === 'on') {
    await expect(play).toBeVisible()
    expect(treatment).toBe('T1')
  } else {
    await expect(play).toHaveCount(0)
    expect(treatment).not.toBe('T1')
  }
  const seg = await page.getByRole('button', { name: '1× speed', exact: true }).evaluate((e) => getComputedStyle(e).fontSize)
  console.log('speed button font-size:', seg)
  await page.screenshot({ path: path.join(SHOTS, `settings-play-sample-${EXPECT}.png`) })
  await browser.close()
})
