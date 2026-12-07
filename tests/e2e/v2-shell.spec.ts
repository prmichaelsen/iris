/**
 * v2 shell presence test.
 *
 * Asserts that IrisAppV2 renders the full app shell inherited from v1:
 *   - header with app title and ... menu button
 *   - ... menu opens and shows Progress, Letters, Billing, Change language,
 *     Sign out items
 *   - footer with the hold-to-talk button
 *
 * This test fails if IrisAppV2 loses the shell (regression guard).
 *
 * Uses ?v2=1 URL override to bypass the closed iris-architecture-v2 weblab gate.
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
 * Run: npx playwright test tests/e2e/v2-shell.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const V2_URL = `${SITE}/?v2=1`

async function openV2ShellPage() {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.site',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)
  await page.goto(V2_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  return { browser, ctx, page }
}

test('v2 shell: header, menu, and talk button are present', async () => {
  test.setTimeout(60_000)
  const { browser, ctx, page } = await openV2ShellPage()

  try {
    // Wait for app to boot (IrisAppShell renders before WS connects).
    // Allow up to 30s — first load includes auth check + lazy bundle load.
    await page.waitForSelector('.app-header', { timeout: 30_000 })

    // --- Header ---

    // App title is "Iris".
    const appTitle = await page.textContent('.app-title')
    console.log(`[v2-shell] app-title: "${appTitle}"`)
    expect(appTitle?.trim(), 'header shows Iris title').toBe('Iris')

    // ... menu button is present.
    const moreBtnExists = await page.locator('[data-testid="more-btn"]').count()
    console.log(`[v2-shell] more-btn count: ${moreBtnExists}`)
    expect(moreBtnExists, 'header has ... menu button').toBeGreaterThan(0)

    // --- Menu opens and contains nav items ---

    await page.locator('[data-testid="more-btn"]').click()
    await page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })

    const progressBtn = await page.locator('[data-testid="progress-btn"]').count()
    expect(progressBtn, 'menu has Progress button').toBeGreaterThan(0)

    const lettersBtn = await page.locator('[data-testid="letters-btn"]').count()
    expect(lettersBtn, 'menu has Letters button').toBeGreaterThan(0)

    const billingBtn = await page.locator('[data-testid="billing-btn"]').count()
    expect(billingBtn, 'menu has Billing button').toBeGreaterThan(0)

    const changeLangBtn = await page.locator('[data-testid="change-language-btn"]').count()
    expect(changeLangBtn, 'menu has Change language button').toBeGreaterThan(0)

    const signOutBtn = await page.locator('[data-testid="sign-out-btn"]').count()
    expect(signOutBtn, 'menu has Sign out button').toBeGreaterThan(0)

    // --- Progress overlay opens and has tabs ---
    // Click Progress directly from the open menu.
    await page.locator('[data-testid="progress-btn"]').click()

    // Progress page opens.
    await page.waitForSelector('.progress-tabs', { timeout: 10_000 })

    // Words tab is present inside Progress.
    const wordsTab = await page.locator('.progress-tab', { hasText: 'Words' }).count()
    console.log(`[v2-shell] Words tab count: ${wordsTab}`)
    expect(wordsTab, 'Progress has Words tab').toBeGreaterThan(0)

    // Close progress page via Escape or close button.
    const closeBtn = await page.locator('[data-testid="progress-close"]').count()
    if (closeBtn > 0) {
      await page.locator('[data-testid="progress-close"]').click()
    } else {
      await page.keyboard.press('Escape')
    }

    // --- Footer / talk control ---

    const talkBtn = await page.locator('[data-testid="v2-talk-button"]').count()
    console.log(`[v2-shell] v2-talk-button count: ${talkBtn}`)
    expect(talkBtn, 'footer has hold-to-talk button').toBeGreaterThan(0)

    // Footer element present.
    const footer = await page.locator('[data-testid="app-shell-footer"]').count()
    expect(footer, 'app-shell-footer present').toBeGreaterThan(0)

    // IrisAppV2 is mounted (not v1).
    const v2Status = await page.locator('[data-testid="v2-status"]').count()
    expect(v2Status, 'IrisAppV2 is mounted (v2-status)').toBeGreaterThan(0)

    console.log('[v2-shell] PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})

test('v2 shell: menu has no reset or new-chat item', async () => {
  // Regression guard: "New chat" / reset was added erroneously (commit 128e47a)
  // and removed by originator decision 2026-12-07. This test ensures it
  // never re-appears. The menu must NOT contain a new-chat-btn or any
  // element whose text includes "New chat".
  test.setTimeout(60_000)
  const { browser, ctx, page } = await openV2ShellPage()

  try {
    await page.waitForSelector('.app-header', { timeout: 30_000 })

    // Open the ... menu.
    await page.locator('[data-testid="more-btn"]').click()
    await page.waitForSelector('[data-testid="more-menu"]', { timeout: 5_000 })

    // No new-chat-btn testid.
    const newChatById = await page.locator('[data-testid="new-chat-btn"]').count()
    expect(newChatById, 'menu must have no new-chat-btn element').toBe(0)

    // No element in the menu contains the text "New chat" (case-insensitive).
    const newChatByText = await page.locator('[data-testid="more-menu"]', { hasText: 'New chat' }).count()
    expect(newChatByText, 'menu must contain no "New chat" text').toBe(0)

    console.log('[v2-shell] no-new-chat PASS')
  } finally {
    await ctx.close()
    await browser.close()
  }
})
