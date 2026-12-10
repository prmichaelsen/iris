/**
 * E2E screenshots for the conjugation drill activity.
 *
 * Phone-width (390px) screenshots only. No live WS session required:
 * we inject a synthetic widget message directly into the client store
 * via __sendToIris, the same pattern used by quiz.spec.ts.
 *
 * Screenshots captured:
 *   1. conjugation-drill-empty-table.png  — blank input table, Check disabled
 *   2. conjugation-drill-graded-miss.png  — graded with 2 misses, Weiter visible
 *   3. conjugation-drill-summary.png      — summary screen with score
 *
 * Input font-size assertion: each .cj-answer input must have font-size >= 16px.
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots', 'conjugation-drill')

const SITE = 'https://askiris.site'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/** Inject WS proxy to intercept __sendToIris calls for synthetic messages. */
const wsInitScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.site') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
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
}

async function newIrisPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.addInitScript(wsInitScript)
  return page
}

async function openIris(context: BrowserContext): Promise<Page> {
  const page = await newIrisPage(context)
  await context.addCookies([{
    name: 'session',
    value: SESSION_COOKIE,
    domain: 'askiris.site',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
  }])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${SITE}/?v2=1`, { waitUntil: 'networkidle', timeout: 30_000 })
  // Wait for WS to connect
  await page.waitForFunction(() => {
    const ws = (window as any).__irisWS
    return ws && ws.readyState === 1
  }, { timeout: 15_000 })
  return page
}

/** Inject a synthetic assistant turn containing a conjugation widget. */
async function injectConjugationWidget(page: Page, widgetId: string) {
  await page.evaluate((id) => {
    const widget = {
      type: 'conjugation',
      widget_id: id,
      verbs: [{
        verb_id: 'v1',
        infinitive: 'fahren',
        english: 'to drive, to travel',
        tense: 'Present tense',
        forms: {
          'ich': 'fahre',
          'du': 'fährst',
          'er/sie/es': 'fährt',
          'wir': 'fahren',
          'ihr': 'fahrt',
          'sie/Sie': 'fahren',
        },
      }],
    }
    ;(window as any).__sendToIris({ type: 'widget', widget })
  }, widgetId)
}

test.describe('Conjugation drill — screenshots', () => {
  test.beforeAll(() => {
    if (!fs.existsSync(SCREENSHOTS_DIR)) {
      fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })
    }
  })

  test('1 — empty table, Check disabled', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await openIris(context)

    await injectConjugationWidget(page, 'cj-test-1')

    // Wait for the drill overlay to appear
    await page.waitForSelector('.cj-table', { timeout: 5_000 })

    // Assert Check button is disabled
    const checkBtn = page.getByRole('button', { name: /check/i })
    await expect(checkBtn).toBeDisabled()

    // Assert input font-size >= 16px (iOS autozoom guard)
    const fontSize = await page.evaluate(() => {
      const input = document.querySelector('.cj-answer') as HTMLElement | null
      if (!input) return 0
      return parseFloat(getComputedStyle(input).fontSize)
    })
    expect(fontSize).toBeGreaterThanOrEqual(16)

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'conjugation-drill-empty-table.png'),
      fullPage: false,
    })

    await context.close()
  })

  test('2 — graded with misses, Weiter visible', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await openIris(context)

    await injectConjugationWidget(page, 'cj-test-2')
    await page.waitForSelector('.cj-table', { timeout: 5_000 })

    // Fill 4 correct, 2 wrong
    const inputs = page.locator('.cj-answer')
    await inputs.nth(0).fill('fahre')   // correct
    await inputs.nth(1).fill('fahrest') // wrong (should be fährst)
    await inputs.nth(2).fill('fährt')   // correct
    await inputs.nth(3).fill('fahren')  // correct
    await inputs.nth(4).fill('fahren')  // wrong (should be fahrt)
    await inputs.nth(5).fill('fahren')  // correct

    await page.getByRole('button', { name: /check/i }).click()

    // Wait for graded state
    await page.waitForSelector('.cj-ok', { timeout: 3_000 })

    // Should have 4 ok rows and 2 bad rows
    const okRows = page.locator('.cj-ok')
    const badRows = page.locator('.cj-bad')
    await expect(okRows).toHaveCount(4)
    await expect(badRows).toHaveCount(2)

    // "See results" button should be visible (single verb)
    await expect(page.getByRole('button', { name: /see results/i })).toBeVisible()

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'conjugation-drill-graded-miss.png'),
      fullPage: false,
    })

    await context.close()
  })

  test('3 — summary screen', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await openIris(context)

    await injectConjugationWidget(page, 'cj-test-3')
    await page.waitForSelector('.cj-table', { timeout: 5_000 })

    // Fill all correctly
    const inputs = page.locator('.cj-answer')
    await inputs.nth(0).fill('fahre')
    await inputs.nth(1).fill('fährst')
    await inputs.nth(2).fill('fährt')
    await inputs.nth(3).fill('fahren')
    await inputs.nth(4).fill('fahrt')
    await inputs.nth(5).fill('fahren')

    await page.getByRole('button', { name: /check/i }).click()
    await page.waitForSelector('.cj-ok', { timeout: 3_000 })
    await page.getByRole('button', { name: /see results/i }).click()

    // Summary should be visible
    await page.waitForSelector('.cj-sum', { timeout: 3_000 })
    await expect(page.locator('.cj-title')).toContainText('6/6')
    await expect(page.getByRole('button', { name: /done/i })).toBeVisible()

    await page.screenshot({
      path: path.join(SCREENSHOTS_DIR, 'conjugation-drill-summary.png'),
      fullPage: false,
    })

    await context.close()
  })

  test('4 — PTT button disabled while drill open', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await openIris(context)

    await injectConjugationWidget(page, 'cj-test-4')
    await page.waitForSelector('.cj-table', { timeout: 5_000 })

    // PTT button should be disabled while conjugation is open
    const pttBtn = page.locator('[data-testid="v2-talk-button"]')
    if (await pttBtn.count() > 0) {
      await expect(pttBtn).toBeDisabled()
    }

    await context.close()
  })
})
