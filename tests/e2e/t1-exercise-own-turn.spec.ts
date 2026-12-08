/**
 * T1 exercise-own-turn tests.
 *
 * Verifies two invariants from the fix that gives in-chat exercises their
 * own text-less turn rather than nesting them inside a text bubble:
 *
 * 1. No card-within-card: in T1, no .turn-assistant element has BOTH a
 *    .text child AND a widget child (fc-widget, fcf-widget, gp-widget,
 *    fb-widget, def-widget, quiz-entry, quiz-widget). Such a structure
 *    indicates a widget nested inside a text bubble — the regression this
 *    fix prevents.
 *
 * 2. First-load-at-bottom: after history loads (including late-arriving
 *    widget_sessions injection), the conversation is scrolled to the
 *    bottom so the latest turn is visible.
 *
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
 * Run: npx playwright test tests/e2e/t1-exercise-own-turn.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const T1_URL = `${SITE}/?v2=1`

/** Widget selector — matches any in-chat exercise widget class. */
const WIDGET_SELECTOR = [
  '.fc-widget',
  '.fcf-widget',
  '.gp-widget',
  '.fb-widget',
  '.def-widget',
  '.quiz-entry',
  '.quiz-widget',
  '.widget-abandoned',
].join(', ')

async function openT1Page() {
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
  return { browser, ctx, page }
}

/** Wait for T1 WS to reach OPEN state (up to timeoutMs). */
async function waitForConnect(
  page: import('@playwright/test').Page,
  timeoutMs = 30_000,
): Promise<void> {
  await page.goto(T1_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('T1 WS never reached OPEN state')
}

/** Wait for the history message to be received. */
async function waitForHistory(
  page: import('@playwright/test').Page,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const received = await page.evaluate(
      () => ((window as any).__irisMessages as Array<{ type?: string }>)
        .some((m) => m.type === 'history'),
    )
    if (received) return
    await page.waitForTimeout(300)
  }
  throw new Error('history message never received')
}

// ── Test 1: no card-within-card ───────────────────────────────────────────

test('T1 no card-within-card: exercise is never nested inside text bubble', async () => {
  test.setTimeout(60_000)
  const { browser, ctx, page } = await openT1Page()
  try {
    await waitForConnect(page)
    await waitForHistory(page)
    // Wait for rendering and widget_sessions injection to settle.
    await page.waitForTimeout(1500)

    // Check structural invariant: no .turn-assistant has BOTH .text AND a widget.
    const nestedWidgets = await page.evaluate((widgetSel) => {
      const turns = document.querySelectorAll('.turn.turn-assistant')
      const violations: string[] = []
      for (const turn of Array.from(turns)) {
        const hasText = turn.querySelector('.text') !== null
        const hasWidget = turn.querySelector(widgetSel) !== null
        if (hasText && hasWidget) {
          const widgetEl = turn.querySelector(widgetSel)
          violations.push(
            `turn has .text AND ${widgetEl?.className ?? 'widget'} — ` +
            `turn text: "${turn.querySelector('.text')?.textContent?.slice(0, 50) ?? ''}"`,
          )
        }
      }
      return violations
    }, WIDGET_SELECTOR)

    expect(nestedWidgets, `Card-within-card regressions found:\n${nestedWidgets.join('\n')}`).toHaveLength(0)
  } finally {
    await ctx.close()
    await browser.close()
  }
})

// ── Test 2: first-load-at-bottom after widget_sessions injection ───────────

test('T1 first-load-at-bottom: scrolled to bottom after widget_sessions settles', async () => {
  test.setTimeout(60_000)
  const { browser, ctx, page } = await openT1Page()
  try {
    await waitForConnect(page)
    await waitForHistory(page)

    // Wait generously for widget_sessions to arrive and inject.
    // The fix removes the 500ms timeout workaround and replaces it with an
    // event-driven scroll tied to widgetInjectedCount. This wait lets the
    // real network path complete so the event fires.
    await page.waitForTimeout(2000)

    // The last assistant turn (or user turn) should be near the bottom.
    // We check that the Virtuoso container is scrolled to or near the bottom.
    const isAtBottom = await page.evaluate(() => {
      // Find the Virtuoso scroller (react-virtuoso uses a custom scroll container).
      const scroller = document.querySelector('[data-testid="virtuoso-scroller"], [data-virtuoso-scroller="true"]')
        ?? document.querySelector('.turn-list, .chat-scroll, [class*="scroller"]')
      if (!scroller) {
        // Fallback: check the document body scroll position.
        const { scrollTop, scrollHeight, clientHeight } = document.documentElement
        return scrollHeight - scrollTop - clientHeight < 200
      }
      const { scrollTop, scrollHeight, clientHeight } = scroller as HTMLElement
      return scrollHeight - scrollTop - clientHeight < 200
    })

    // Also verify by checking if the last turn element is visible.
    const lastTurnVisible = await page.evaluate(() => {
      const turns = document.querySelectorAll('.turn')
      if (turns.length === 0) return true  // no turns → trivially at bottom
      const last = turns[turns.length - 1]
      const rect = last.getBoundingClientRect()
      return rect.bottom <= window.innerHeight + 100
    })

    expect(
      isAtBottom || lastTurnVisible,
      'Page should be scrolled to bottom after first load with widget_sessions',
    ).toBe(true)
  } finally {
    await ctx.close()
    await browser.close()
  }
})
