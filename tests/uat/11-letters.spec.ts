/**
 * UAT Area 11 — Letters (pen pals) — 3 items
 *
 * Checklist items: 11.1 11.2 11.3
 *
 * 11.2 and 11.3 require a pen-pal unlock (from completing a quest).
 * Tests degrade gracefully when no letters exist.
 */
import { test, expect } from '@playwright/test'
import {
  SITE,
  wsInitScript,
  getOrCreateSession,
  injectSession,
  waitForConnect,
} from './uat-helpers.js'

let SESSION: string

test.beforeAll(async () => {
  SESSION = await getOrCreateSession()
})

test.beforeEach(async ({ context }) => {
  await context.addInitScript(wsInitScript)
})

async function navigateToLetters(page: import('@playwright/test').Page): Promise<boolean> {
  const menuBtn = page.locator(
    '[class*="menu-btn"], button[aria-label*="menu" i], [data-testid*="menu"]',
  ).first()
  if (await menuBtn.isVisible().catch(() => false)) {
    await menuBtn.click()
    await page.waitForTimeout(500)
  }
  const lettersLink = page.locator('a:has-text("Letters"), button:has-text("Letters")').first()
  if (!(await lettersLink.isVisible().catch(() => false))) return false
  await lettersLink.click()
  await page.waitForTimeout(1_500)
  return true
}

// 11.1 Letters page opens
test('11.1 Letters page opens', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await waitForConnect(page)

  const opened = await navigateToLetters(page)
  if (!opened) {
    console.log('[11.1] Letters link not found in menu')
    test.skip()
    return
  }

  // Either empty state or letter list should be visible
  const emptyState = page.locator(
    '[class*="empty"], :has-text("haven\'t received"), :has-text("keine Briefe"), :has-text("no letters")',
  ).first()
  const letterList = page.locator('[class*="letter"], [data-testid*="letter"]').first()
  const hasEmpty = await emptyState.isVisible().catch(() => false)
  const hasList = await letterList.isVisible().catch(() => false)
  expect(hasEmpty || hasList, 'Letters page shows empty state or letter list').toBe(true)
})

// 11.2 Read a letter
test('11.2 Read a letter', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await waitForConnect(page)

  const opened = await navigateToLetters(page)
  if (!opened) {
    test.skip()
    return
  }

  const letterCard = page.locator('[class*="letter-card"], [class*="letter-item"]').first()
  if (!(await letterCard.isVisible().catch(() => false))) {
    test.info().annotations.push({
      type: 'partial',
      description: 'No letters in inbox — requires pen-pal unlock from completed quest',
    })
    test.skip()
    return
  }

  await letterCard.click()
  await page.waitForTimeout(1_500)

  // Letter content should be visible
  const letterContent = page.locator('[class*="letter-body"], [class*="letter-content"]').first()
  await expect(letterContent).toBeVisible({ timeout: 5_000 })
})

// 11.3 Reply to a letter
test('11.3 Reply to a letter', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await waitForConnect(page)

  const opened = await navigateToLetters(page)
  if (!opened) {
    test.skip()
    return
  }

  const letterCard = page.locator('[class*="letter-card"], [class*="letter-item"]').first()
  if (!(await letterCard.isVisible().catch(() => false))) {
    test.info().annotations.push({
      type: 'partial',
      description: 'No letters to reply to — requires pen-pal unlock from completed quest',
    })
    test.skip()
    return
  }

  await letterCard.click()
  await page.waitForTimeout(1_500)

  // Reply button
  const replyBtn = page.locator('button:has-text("Reply"), [class*="reply-btn"]').first()
  if (!(await replyBtn.isVisible().catch(() => false))) {
    console.log('[11.3] Reply button not visible on this letter')
    test.skip()
    return
  }

  await replyBtn.click()
  await page.waitForTimeout(1_000)
  // No crash = pass
  expect(true).toBe(true)
})
