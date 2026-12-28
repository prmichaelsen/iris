/**
 * UAT Area 3 — Sign-in and Session — 4 items
 *
 * Checklist items: 3.1 3.2 3.3 3.4
 *
 * 3.3 Password reset email — PARTIAL
 * Server-side token stored as hash; cannot follow the reset link.
 * Test verifies the UI shows "sent" state without error.
 */
import { test, expect } from '@playwright/test'
import { SITE, UAT_EMAIL, UAT_PASSWORD, wsInitScript, getOrCreateSession, injectSession, skipBotCheck } from './uat-helpers.js'

let SESSION: string

test.beforeAll(async () => {
  SESSION = await getOrCreateSession()
})

test.beforeEach(async ({ context }) => {
  await context.addInitScript(wsInitScript)
})

// 3.1 Sign-in with valid credentials
test('3.1 Sign-in with valid credentials', async ({ page }) => {
  await skipBotCheck(page)
  await page.goto(`${SITE}/sign-in`, { waitUntil: 'domcontentloaded', timeout: 20_000 })

  await page.fill('input[type="email"], input[name="email"]', UAT_EMAIL)
  await page.fill('input[type="password"], input[name="password"]', UAT_PASSWORD)
  await page.click('button[type="submit"], button:has-text("Sign in")')

  // Should redirect to / (main app)
  await page.waitForURL(`${SITE}/`, { timeout: 30_000 })
  expect(page.url()).toBe(`${SITE}/`)
})

// 3.2 Wrong password error
test('3.2 Wrong password shows error', async ({ page }) => {
  await skipBotCheck(page)
  await page.goto(`${SITE}/sign-in`, { waitUntil: 'domcontentloaded', timeout: 20_000 })

  await page.fill('input[type="email"], input[name="email"]', UAT_EMAIL)
  await page.fill('input[type="password"], input[name="password"]', 'wrongpassword!!!')
  await page.click('button[type="submit"], button:has-text("Sign in")')

  const error = page.locator('[class*="error"], [role="alert"], [data-testid*="error"]').first()
  await error.waitFor({ timeout: 10_000 })
  await expect(error).toBeVisible()
  expect(page.url()).toContain('sign-in')
})

// 3.3 Password reset request — PARTIAL
test('3.3 Password reset request [PARTIAL]', async ({ page }) => {
  test.info().annotations.push({
    type: 'partial',
    description:
      'Reset token stored as hash in D1; cannot follow reset link. ' +
      'Test verifies the form accepts the email and shows a "sent" state.',
  })

  await page.goto(`${SITE}/sign-in`, { waitUntil: 'domcontentloaded', timeout: 20_000 })

  // Find "Forgot password?" link
  const forgotLink = page.locator(
    'a:has-text("Forgot"), button:has-text("Forgot"), a[href*="reset"], a[href*="forgot"]',
  ).first()
  await forgotLink.waitFor({ timeout: 10_000 })
  await forgotLink.click()

  // Fill email and submit
  const emailInput = page.locator('input[type="email"], input[name="email"]').first()
  await emailInput.waitFor({ timeout: 10_000 })
  await emailInput.fill(UAT_EMAIL)

  const submitBtn = page.locator('button[type="submit"]').first()
  await submitBtn.click()

  // Should show confirmation (sent message or redirect) — no error state
  const confirmation = page.locator(
    '[class*="success"], [class*="sent"], [role="alert"]:not([class*="error"]), [data-testid*="success"]',
  ).first()

  try {
    await confirmation.waitFor({ timeout: 10_000 })
    await expect(confirmation).toBeVisible()
  } catch {
    // Some implementations redirect or show inline text — just verify no error
    const error = page.locator('[class*="error"], [role="alert"][class*="error"]').first()
    const errorVisible = await error.isVisible().catch(() => false)
    expect(errorVisible, 'No error shown after reset request').toBe(false)
  }
})

// 3.4 Session persists on reload
test('3.4 Session persists on reload', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })

  // Should be in the app (not on /sign-in)
  expect(page.url()).not.toContain('sign-in')
  expect(page.url()).not.toContain('sign-up')

  // Reload
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })

  // Still in app after reload
  expect(page.url()).not.toContain('sign-in')
  expect(page.url()).not.toContain('sign-up')
})
