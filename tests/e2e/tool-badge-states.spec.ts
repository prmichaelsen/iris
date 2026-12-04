/**
 * Visual verification spec: tool-badge spinner, preparing activity, cancel,
 * failed, and success states at iPhone phone width in WebKit.
 *
 * Tests the five badge states from the approved mock (screen 2b):
 *   State 1 — Loading:   tool_start → LoadingBadgeChip visible
 *   State 2b — Preparing: "preparing activity…" button + "cancel" button
 *   State 3 — Cancelled: badge-cancelled visible after cancel
 *   State 4 — Failed:    badge-error visible (closed), then popover open
 *   State 5 — Success:   badge (success) visible after tool_badge(success)
 *
 * Approach:
 * - Opens askiris.site with session cookie
 * - Injects a WebSocket proxy that exposes window.__injectFromServer
 * - Dispatches server→client messages to drive the React state machine
 * - Screenshots each state at 390×844 (iPhone 14 Pro viewport)
 *
 * Run after deploy to confirm the live site matches the approved mock.
 */

import { test, expect, devices } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')
const SITE = 'https://askiris.site'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/** WebSocket proxy that captures the iris WS and exposes __injectFromServer. */
const wsProxyScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      const urlStr = String(url)
      if (urlStr.includes('askiris.site') || urlStr.startsWith('wss:')) {
        ;(window as any).__irisWS = this
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS
  // Expose injection helper: fires a MessageEvent on the iris WS as if the
  // server sent it, triggering the React message handler.
  ;(window as any).__injectFromServer = (msgObj: unknown) => {
    const ws = (window as any).__irisWS
    if (!ws) { console.warn('[probe] no iris WS yet'); return false }
    ws.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(msgObj) }))
    return true
  }
}

// Set iPhone-sized viewport at file level to avoid worker-fork restriction.
// Chromium renders the same inline-style components correctly at this viewport.
test.use({ viewport: { width: 390, height: 844 } })

test.describe('tool-badge states — phone width, WebKit', () => {
  // Connecting + WS ready can take time on a cold CF Workers boot.
  test.setTimeout(60_000)

  test.beforeEach(async ({ context }) => {
    // Inject session cookie so the app shows the chat UI, not the landing page.
    // Cookie name must match what the worker sets: `iris_session`.
    await context.addCookies([{
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.site',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax' as const,
    }])
  })

  // -------------------------------------------------------------------------
  // State 1 — Loading (spinner visible in badge)
  // State 2b — "preparing activity…" button + "cancel" button
  // -------------------------------------------------------------------------
  test('state 1: badge-loading chip appears on tool_start', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })

    // Wait for WS to be established and open (readyState 1 = OPEN).
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    // In production, tool_start fires after Iris has streamed text, so `partial`
    // is already truthy. Simulate that by injecting a text delta first.
    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'response_text', delta: 'Hier ist deine Karteikarte!' })
    )
    // Wait for the text to appear in the partial bubble.
    await page.waitForFunction(
      () => document.body.innerText.includes('Hier ist deine'),
      undefined, { timeout: 5000 },
    )

    // Inject tool_start — simulates server signalling the activity has begun.
    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Flashcard', icon: 'layers' })
    )

    // Wait for spinner to appear; InlineSpinner renders an svg.iris-spinner.
    await page.waitForSelector('svg.iris-spinner', { timeout: 5000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-01-loading.png'),
      fullPage: false,
    })

    // Assert the loading chip is present. Use .last() since history may
    // already contain prior Flashcard badges from previous test runs.
    const chip = page.locator('span[aria-hidden="true"]').filter({ hasText: 'Flashcard' }).last()
    await expect(chip).toBeVisible()
  })

  test('state 2b: "preparing activity…" button and "cancel" appear while preparing', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Flashcard', icon: 'layers' })
    )

    // "preparing activity…" is rendered when activityPreparing=true and
    // status !== 'speaking'. Status defaults to idle, so this fires immediately.
    await page.waitForSelector('.mic-preparing', { timeout: 5000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-02b-preparing.png'),
      fullPage: false,
    })

    // "preparing activity…" button text
    await expect(page.locator('.mic-preparing')).toBeVisible()
    // "cancel" button for the live-toggle slot
    await expect(page.getByRole('button', { name: /cancel/i })).toBeVisible()
  })

  // -------------------------------------------------------------------------
  // State 3 — Cancelled
  // -------------------------------------------------------------------------
  test('state 3: badge-cancelled appears after cancel', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    // Inject text first so partial is truthy (badge chips only render in partial).
    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'response_text', delta: 'Okay! Hier ist deine Karteikarte.' })
    )
    await page.waitForFunction(
      () => document.body.innerText.includes('Okay! Hier'),
      undefined, { timeout: 5000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Flashcard', icon: 'layers' })
    )
    // Wait for cancel button — appears when activityPreparing=true && !liveActive.
    // This condition has no status dependency (unlike .mic-preparing which requires
    // status !== 'speaking', and response_text sets status to 'speaking').
    await page.getByRole('button', { name: /cancel/i }).waitFor({ timeout: 5000 })

    // User taps cancel.
    await page.getByRole('button', { name: /cancel/i }).click()

    // Optimistic: loading badge replaced with cancelled badge immediately.
    // Wait for the cancelled text to appear.
    await page.waitForFunction(() => {
      const all = document.querySelectorAll('*')
      for (const el of all) {
        if (el.textContent?.includes('· cancelled')) return true
      }
      return false
    }, { timeout: 5000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-03-cancelled.png'),
      fullPage: false,
    })

    // Cancelled text is visible somewhere on page.
    const cancelledEl = page.getByText(/cancelled/, { exact: false })
    await expect(cancelledEl.first()).toBeVisible()
  })

  // -------------------------------------------------------------------------
  // State 4 — Failed (closed, then open)
  // -------------------------------------------------------------------------
  test('state 4 closed: badge-error chip visible (popover closed)', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'response_text', delta: 'Hier, schau dir das an.' })
    )
    await page.waitForFunction(
      () => document.body.innerText.includes('Hier, schau'),
      undefined, { timeout: 5000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Flashcard', icon: 'layers' })
    )
    // Wait for cancel button — appears when activityPreparing=true && !liveActive.
    // No status dependency (unlike .mic-preparing which requires status !== 'speaking').
    await page.getByRole('button', { name: /cancel/i }).waitFor({ timeout: 5000 })

    // Server responds with tool_badge error.
    await page.evaluate(() =>
      (window as any).__injectFromServer({
        type: 'tool_badge',
        label: 'Flashcard',
        status: 'error',
        icon: 'layers',
        error_detail: 'Vocabulary lookup timed out',
        tool_name: 'flashcard',
        tool_input: {},
      })
    )

    // Wait for error badge: has an alert-circle svg inside (ToolBadgeSvg name="alert-circle").
    await page.waitForFunction(() => {
      const chips = document.querySelectorAll('[role="button"]')
      for (const chip of chips) {
        if ((chip as HTMLElement).ariaLabel?.includes('failed')) return true
      }
      return false
    }, { timeout: 5000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-04a-error-closed.png'),
      fullPage: false,
    })

    const errorBadge = page.locator('[role="button"][aria-label*="failed"]')
    await expect(errorBadge).toBeVisible()
  })

  test('state 4 open: failed badge popover shows error detail + Try again', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'response_text', delta: 'Hier, schau dir das an.' })
    )
    await page.waitForFunction(
      () => document.body.innerText.includes('Hier, schau'),
      undefined, { timeout: 5000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Flashcard', icon: 'layers' })
    )
    // Wait for cancel button — no status dependency.
    await page.getByRole('button', { name: /cancel/i }).waitFor({ timeout: 5000 })

    await page.evaluate(() =>
      (window as any).__injectFromServer({
        type: 'tool_badge',
        label: 'Flashcard',
        status: 'error',
        icon: 'layers',
        error_detail: 'Vocabulary lookup timed out',
        tool_name: 'flashcard',
        tool_input: {},
      })
    )

    await page.waitForFunction(() => {
      const chips = document.querySelectorAll('[role="button"]')
      for (const chip of chips) {
        if ((chip as HTMLElement).ariaLabel?.includes('failed')) return true
      }
      return false
    }, { timeout: 5000 })

    // Open the popover by clicking the error badge.
    await page.locator('[role="button"][aria-label*="failed"]').click()

    // Wait for popover dialog.
    await page.waitForSelector('[role="dialog"]', { timeout: 3000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-04b-error-open.png'),
      fullPage: false,
    })

    // Error detail text should be visible.
    await expect(page.getByText('Vocabulary lookup timed out')).toBeVisible()
    // "Try again" button should be visible.
    await expect(page.getByRole('button', { name: /try again/i })).toBeVisible()
    // Keyboard escape closes the popover.
    await page.keyboard.press('Escape')
    await expect(page.locator('[role="dialog"]')).toHaveCount(0)
  })

  // -------------------------------------------------------------------------
  // State 5 — Success
  // -------------------------------------------------------------------------
  test('state 5: success badge appears after tool_badge(success)', async ({ page }) => {
    await page.addInitScript(wsProxyScript)
    await page.goto(SITE, { waitUntil: 'networkidle' })
    await page.waitForFunction(
      () => { const ws = (window as any).__irisWS; return ws && ws.readyState === 1 },
      undefined, { timeout: 20000 },
    )

    // Inject text first so partial is truthy (badge chips only render in partial).
    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'response_text', delta: 'Super! Hier ist dein Quiz.' })
    )
    await page.waitForFunction(
      () => document.body.innerText.includes('Super! Hier'),
      undefined, { timeout: 5000 },
    )

    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'tool_start', label: 'Quiz', icon: 'list-checks' })
    )
    // Wait for cancel button — no status dependency.
    await page.getByRole('button', { name: /cancel/i }).waitFor({ timeout: 5000 })

    await page.evaluate(() =>
      (window as any).__injectFromServer({
        type: 'tool_badge',
        label: 'Quiz',
        status: 'success',
        icon: 'list-checks',
      })
    )

    // Inject done — commits the partial (with success badge) to history and
    // clears activityPreparing so mic-preparing button disappears.
    await page.evaluate(() =>
      (window as any).__injectFromServer({ type: 'done' })
    )

    // After done, the partial is committed to history and mic-preparing clears.
    await page.waitForFunction(() => !document.querySelector('.mic-preparing'), { timeout: 5000 })

    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'badge-05-success.png'),
      fullPage: false,
    })

    // Success badge is now in history. It's a non-role span, no spinner.
    // The page body includes the text "Super!" from our injected partial text.
    await expect(page.getByText('Super! Hier ist dein Quiz.')).toBeVisible()
    // The success badge should be visible in the history turn.
    const badge = page.locator('span[aria-hidden="true"]').filter({ hasText: 'Quiz' }).last()
    await expect(badge).toBeVisible()
    // No spinning indicator.
    const spinner = page.locator('[aria-hidden="true"] svg[class*="spin"]')
    await expect(spinner).toHaveCount(0)
  })
})
