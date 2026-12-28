/**
 * Screenshot-only spec for parity documentation.
 * Run: npx playwright test tests/e2e/parity-screenshots.spec.ts
 */
import { test, chromium } from '@playwright/test'
import path from 'path'
import { SESSION_COOKIE } from '../test-credentials'

const SITE = 'https://askiris.chat'
const SESSION_T1 = SESSION_COOKIE
const OUT = path.join(import.meta.dirname, 'screenshots/sxs')

test('v2 idle state screenshot', async () => {
  test.setTimeout(60_000)
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_T1,
    domain: 'askiris.chat', path: '/', httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.goto(`${SITE}/?v2=1`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  try {
    await page.waitForSelector('[data-testid="v2-talk-button"]', { timeout: 15000 })
  } catch {
    await page.waitForSelector('.mic', { timeout: 10000 })
  }
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(OUT, 'idle-T1-after-fix.png'), fullPage: false })
  console.log('Saved idle-T1-after-fix.png')
  await ctx.close()
  await browser.close()
})
