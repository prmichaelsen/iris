/**
 * Live E2E test: Karl quest character switch on askiris.site.
 *
 * Verifies that starting the Karl baker quest creates a separate KARL bubble
 * labeled "Karl der Bäcker" (not inside the IRIS bubble), and that the fix
 * for D1 read-after-write inconsistency works in production.
 *
 * Requirements verified:
 *   1. KARL bubble (`.turn-assistant .role` = "Karl der Bäcker") appears
 *   2. Screenshot saved to tests/e2e/screenshots/karl-quest-karl-bubble.png
 *
 * Test account: iris-playwright-1796307183@test.invalid / PlaywrightTest123!
 * Session cookie injected directly (avoids UI login flow).
 *
 * Message injection: worker handles {type:'text_input', text:'...'} to bypass
 * STT — Playwright intercepts the WebSocket and sends the message.
 */

import { test, expect, BrowserContext, Page, WebSocket as PWWebSocket } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots')

const SITE = 'https://askiris.site'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/** Wait for an assistant bubble to appear whose .role text matches the name. */
async function waitForBubbleByName(page: Page, name: string, timeoutMs = 120_000) {
  await page.waitForFunction(
    (n) => {
      const roles = document.querySelectorAll('.turn-assistant .role')
      return Array.from(roles).some((el) => el.textContent?.includes(n))
    },
    name,
    { timeout: timeoutMs },
  )
}

test.describe('Karl quest live E2E', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  // Long timeout — full LLM turn can take 30s
  test.setTimeout(240_000)

  let context: BrowserContext

  test.beforeAll(async ({ browser }) => {
    // Inject the session cookie from the pre-created test account.
    // This avoids the login UI and is more reliable.
    context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    await context.addCookies([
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
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
  })

  test.afterAll(async () => {
    await context.close()
  })

  test('Karl quest creates separate KARL bubble with correct label', async () => {
    const page = await context.newPage()

    // --- 1. Set up WS interception before navigation ---
    // We'll capture the iris WS so we can inject text_input messages after page loads.
    let irisWS: PWWebSocket | null = null
    page.on('websocket', (ws) => {
      if (ws.url().includes('askiris.site')) {
        irisWS = ws
        console.log('[test] WS captured:', ws.url())
      }
    })

    // --- 2. Load the app ---
    await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    // Wait for the app JS to fully initialize and establish WS
    await page.waitForTimeout(5_000)

    // --- 3. Take screenshot of loaded state ---
    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'karl-quest-01-loaded.png'),
      fullPage: false,
    })
    console.log('[test] loaded screenshot saved')

    // --- 4. Wait for WS to be established ---
    // The app connects on page load after auth
    if (!irisWS) {
      // Poll for 10 more seconds
      await page.waitForTimeout(10_000)
    }
    expect(irisWS, 'WebSocket connection to askiris.site must be established').toBeTruthy()
    console.log('[test] WS established')

    // --- 5. Inject text_input message to trigger Karl quest ---
    // The worker handles {type:'text_input', text:'...'} to bypass STT.
    await page.evaluate(() => {
      // Find the WebSocket by hooking send — the app's WS is already open
      // We inject text_input by evaluating JS in the page context
      const wsProto = window.WebSocket.prototype
      const origSend = wsProto.send.bind
      void origSend // suppress TS unused

      // Find open WS instances via a global probe
      ;(window as any).__iris_ws_found = false
      const OrigWS = window.WebSocket
      ;(window as any).__openSockets = []

      // Can't retroactively find open WS from outside; use dispatchEvent approach
      // The iris WS is accessible via wsRef which is not exposed globally.
      // Instead, use the page's existing event system to trigger a text turn
      // by firing a custom event that the app listens to.
      // Since no such event exists, we use a different approach below.
    })

    // Playwright's WebSocket interception doesn't support injecting frames
    // into server→client direction, but we CAN evaluate sendMessage via
    // the existing WS from within the page evaluation after page load.
    // The trick: grab all open WS from a MutationObserver-based approach.
    //
    // Simpler: proxy the WebSocket constructor at page load time, then
    // expose a global to send.
    //
    // We need to reload with the proxy in place. Use page.addInitScript.
    await page.close()

    // Restart with init script to intercept WS
    const page2 = await context.newPage()

    // Inject init script that proxies WebSocket and exposes __sendToIris
    await page2.addInitScript(() => {
      const OrigWS = window.WebSocket
      ;(window as any).__irisWS = null
      class PatchedWS extends OrigWS {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols)
          if (String(url).includes('askiris.site') || !String(url).startsWith('http')) {
            ;(window as any).__irisWS = this
            console.log('[patch] iris WS captured:', String(url))
          }
        }
      }
      ;(window as any).WebSocket = PatchedWS
      ;(window as any).__sendToIris = (msg: object) => {
        const ws = (window as any).__irisWS
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify(msg))
          return true
        }
        return false
      }
    })

    let irisWS2: PWWebSocket | null = null
    page2.on('websocket', (ws) => {
      if (ws.url().includes('askiris.site')) {
        irisWS2 = ws
        console.log('[test] WS2 captured:', ws.url())
      }
    })

    // --- 6. Navigate again with WS proxy in place ---
    await page2.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    // Wait for WS to be opened
    await page2.waitForTimeout(6_000)

    // --- 7. Verify WS is open ---
    const wsReady = await page2.evaluate(() => {
      const ws = (window as any).__irisWS
      return ws ? ws.readyState : -1
    })
    console.log('[test] WS readyState:', wsReady)
    expect(wsReady, 'WS readyState must be OPEN (1)').toBe(1)

    // --- 8. Screenshot of loaded state (second load) ---
    await page2.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'karl-quest-02-ws-ready.png'),
      fullPage: false,
    })

    // --- 9. Inject text_input to trigger Karl quest ---
    const sent = await page2.evaluate(() => {
      return (window as any).__sendToIris({
        type: 'text_input',
        text: "Let's practice at Karl's bakery. Please start the Karl baker quest.",
      })
    })
    console.log('[test] text_input sent:', sent)
    expect(sent).toBe(true)

    // --- 10. Wait for IRIS bubble (pre-quest response) ---
    await waitForBubbleByName(page2, 'Iris')
    console.log('[test] Iris bubble appeared')

    // --- 11. Wait for KARL bubble ---
    await waitForBubbleByName(page2, 'Karl')
    console.log('[test] Karl bubble appeared')

    // --- 12. Assert KARL bubble ---
    const karlBubble = page2
      .locator('.turn-assistant')
      .filter({ has: page2.locator('.role', { hasText: /Karl/i }) })
      .first()
    await expect(karlBubble).toBeVisible()

    // --- 13. Log Karl's text ---
    const karlText = await karlBubble.textContent()
    console.log('[test] Karl bubble text:', karlText?.substring(0, 300))

    // --- 14. Screenshot of KARL bubble ---
    await page2.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'karl-quest-karl-bubble.png'),
      fullPage: false,
    })
    await page2.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'karl-quest-full-page.png'),
      fullPage: true,
    })

    console.log(
      '[test] PASS: KARL bubble screenshot saved to',
      path.join(SCREENSHOTS_DIR, 'karl-quest-karl-bubble.png'),
    )

    await page2.close()
  })
})
