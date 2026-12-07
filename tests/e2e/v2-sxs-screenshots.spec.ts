/**
 * Side-by-side screenshots: v1 vs v2 at same screens.
 * iPhone viewport (390x844). Used to visually confirm v2 has v1's shell.
 *
 * Run: npx playwright test tests/e2e/v2-sxs-screenshots.spec.ts
 * Output: tests/e2e/screenshots/sxs/
 */

import { test, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const SS_DIR = path.resolve('tests/e2e/screenshots/sxs')
fs.mkdirSync(SS_DIR, { recursive: true })

async function openPage(url: string) {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.site',
    path: '/', httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  await page.waitForSelector('.app-header', { timeout: 20_000 })
  return { browser, ctx, page }
}

test('sxs: main chat view', async () => {
  test.setTimeout(60_000)

  const v1 = await openPage(SITE)
  await v1.page.waitForTimeout(1500)
  await v1.page.screenshot({ path: path.join(SS_DIR, 'v1-chat.png') })
  await v1.ctx.close(); await v1.browser.close()

  const v2 = await openPage(`${SITE}/?v2=1`)
  await v2.page.waitForTimeout(1500)
  await v2.page.screenshot({ path: path.join(SS_DIR, 'v2-chat.png') })
  await v2.ctx.close(); await v2.browser.close()

  console.log('[sxs-chat] DONE — screenshots in', SS_DIR)
})

test('sxs: menu open', async () => {
  test.setTimeout(60_000)

  const v1 = await openPage(SITE)
  await v1.page.locator('[data-testid="more-btn"]').click()
  await v1.page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })
  await v1.page.screenshot({ path: path.join(SS_DIR, 'v1-menu.png') })
  await v1.ctx.close(); await v1.browser.close()

  const v2 = await openPage(`${SITE}/?v2=1`)
  await v2.page.locator('[data-testid="more-btn"]').click()
  await v2.page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })
  await v2.page.screenshot({ path: path.join(SS_DIR, 'v2-menu.png') })
  await v2.ctx.close(); await v2.browser.close()

  console.log('[sxs-menu] DONE — screenshots in', SS_DIR)
})

test('sxs: Progress Words tab', async () => {
  test.setTimeout(60_000)

  const v1 = await openPage(SITE)
  await v1.page.locator('[data-testid="more-btn"]').click()
  await v1.page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })
  await v1.page.locator('[data-testid="progress-btn"]').click()
  await v1.page.waitForSelector('.progress-tabs', { timeout: 10_000 })
  await v1.page.locator('.progress-tab', { hasText: 'Words' }).click()
  await v1.page.waitForTimeout(500)
  await v1.page.screenshot({ path: path.join(SS_DIR, 'v1-progress-words.png') })
  await v1.ctx.close(); await v1.browser.close()

  const v2 = await openPage(`${SITE}/?v2=1`)
  await v2.page.locator('[data-testid="more-btn"]').click()
  await v2.page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })
  await v2.page.locator('[data-testid="progress-btn"]').click()
  await v2.page.waitForSelector('.progress-tabs', { timeout: 10_000 })
  await v2.page.locator('.progress-tab', { hasText: 'Words' }).click()
  await v2.page.waitForTimeout(500)
  await v2.page.screenshot({ path: path.join(SS_DIR, 'v2-progress-words.png') })
  await v2.ctx.close(); await v2.browser.close()

  console.log('[sxs-progress-words] DONE — screenshots in', SS_DIR)
})

test('sxs: talk button (idle state)', async () => {
  test.setTimeout(60_000)

  const v1 = await openPage(SITE)
  await v1.page.waitForSelector('.mic', { timeout: 10_000 })
  await v1.page.screenshot({ path: path.join(SS_DIR, 'v1-talk-idle.png') })
  await v1.ctx.close(); await v1.browser.close()

  const v2 = await openPage(`${SITE}/?v2=1`)
  await v2.page.waitForSelector('[data-testid="v2-talk-button"]', { timeout: 10_000 })
  await v2.page.screenshot({ path: path.join(SS_DIR, 'v2-talk-idle.png') })
  await v2.ctx.close(); await v2.browser.close()

  console.log('[sxs-talk-idle] DONE — screenshots in', SS_DIR)
})
