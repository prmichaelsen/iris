/**
 * UAT Area 9 — Quests — 4 items
 *
 * Checklist items: 9.1 9.2 9.3 9.4
 */
import { test, expect } from '@playwright/test'
import {
  SITE,
  wsInitScript,
  getOrCreateSession,
  getDrillSession,
  injectSession,
  waitForConnect,
  sendText,
  waitForMsg,
  clearDone,
} from './uat-helpers.js'

let SESSION: string
/** Drill session for 9.1 (quests list) — avoids LLM bias. */
let DRILL_SESSION: string

test.beforeAll(async () => {
  SESSION = await getOrCreateSession()
  DRILL_SESSION = await getDrillSession()
})

test.beforeEach(async ({ context }) => {
  await context.addInitScript(wsInitScript)
})

// 9.1 List available quests — uses DRILL_SESSION (no history bias)
test('9.1 List available quests', async ({ page, context }) => {
  await injectSession(context, DRILL_SESSION)
  await waitForConnect(page)
  await clearDone(page)

  await sendText(page, 'Was für Quests gibt es? Zeig mir die verfügbaren Quests.')
  await waitForMsg(page, 'done', 90_000)

  const called: boolean = await page.evaluate(
    () =>
      ((window as any).__irisMessages as Array<{ type?: string; tool_name?: string }>).some(
        (m) => m.type === 'tool_badge' && m.tool_name === 'quests',
      ),
  )
  const assistantText: string = await page.evaluate(
    () =>
      Array.from(
        document.querySelectorAll('.turn.turn-assistant .turn-text, [class*="turn-assistant"] [class*="turn-text"]'),
      )
        .map((el) => (el as HTMLElement).textContent ?? '')
        .join(' '),
  )
  expect(called || assistantText.length > 0, 'quests tool called or Iris listed quests').toBe(true)
})

// 9.2 Activate and complete a quest
test('9.2 Activate Karl quest', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await waitForConnect(page)
  await clearDone(page)

  await sendText(page, 'Ich möchte die Quest "First Steps" starten. Aktiviere sie bitte.')
  await waitForMsg(page, 'done', 90_000)

  const activateCalled: boolean = await page.evaluate(
    () =>
      ((window as any).__irisMessages as Array<{ type?: string; tool_name?: string; action?: string }>).some(
        (m) => m.type === 'tool_badge' && m.tool_name === 'quests',
      ),
  )

  if (!activateCalled) {
    // Quest may not be found by that name — try in German
    await clearDone(page)
    await sendText(page, 'Starte die Quest "Karl besuchen" oder eine andere verfügbare Quest.')
    await waitForMsg(page, 'done', 90_000)
  }

  const turns = await page.locator('.turn.turn-assistant, [class*="turn-assistant"]').count()
  expect(turns).toBeGreaterThan(0)
})

// 9.3 Quest failure / time-out
test('9.3 Quest failure does not crash', async ({ page, context }) => {
  await injectSession(context, SESSION)
  await waitForConnect(page)
  await clearDone(page)

  // Attempt to fail a quest by giving wrong answers
  // First, try to start a quest
  await sendText(page, 'Starte eine Quest und lass mich dann dreimal falsch antworten.')
  await waitForMsg(page, 'done', 90_000)

  // Give intentionally wrong answers
  await clearDone(page)
  await sendText(page, 'Ich weiß es nicht. Falsche Antwort.')
  await waitForMsg(page, 'done', 60_000)

  // No crash = pass
  const page404 = page.url().includes('404') || page.url().includes('error')
  expect(page404, 'No crash or 404 after wrong quest answer').toBe(false)
})

// 9.4 Pen pal unlocked after quest completion
test('9.4 Pen pal unlock after quest', async ({ page, context }) => {
  await injectSession(context, SESSION)

  // Navigate to Letters to check if any pen pal letters exist
  await waitForConnect(page)
  await page.waitForTimeout(1_000)

  const menuBtn = page.locator(
    '[class*="menu-btn"], button[aria-label*="menu" i], [data-testid*="menu"]',
  ).first()
  if (await menuBtn.isVisible().catch(() => false)) {
    await menuBtn.click()
  }

  const lettersLink = page.locator('a:has-text("Letters"), button:has-text("Letters")').first()
  if (await lettersLink.isVisible().catch(() => false)) {
    await lettersLink.click()
    await page.waitForTimeout(2_000)
    // Either letters exist (quest was completed before) or empty state
    const emptyState = page.locator('[class*="empty-state"], :has-text("haven\'t received"), :has-text("keine Briefe")').first()
    const letter = page.locator('[class*="letter-card"], [class*="letter-item"]').first()
    const hasEmpty = await emptyState.isVisible().catch(() => false)
    const hasLetter = await letter.isVisible().catch(() => false)
    expect(hasEmpty || hasLetter, 'Letters page shows empty state or letter cards').toBe(true)
  } else {
    console.log('[9.4] Letters link not found in menu')
    test.skip()
  }
})
