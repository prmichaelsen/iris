/**
 * Playwright spec: iOS safe-area top inset (iris-mobile, notched iPhones).
 *
 * The iris-mobile Capacitor shell loads askiris.chat full screen. Without
 * viewport-fit=cover iOS reports every env(safe-area-inset-*) as 0, and
 * the header drew under the status bar and Dynamic Island (2026-12-16).
 *
 * Guards:
 *   1. index.html's viewport meta carries viewport-fit=cover.
 *   2. With a simulated 47px top inset (iPhone 14 shape, 390x844), the
 *      app header sits below the inset and its 56px row stays 56px.
 *   3. Every full-screen surface that starts at the top of the screen
 *      pads by the inset; the mic gate starts below header + inset.
 *   4. With no inset (desktop, plain browsers) nothing moves.
 *
 * Insets are simulated with the Chromium CDP call
 * Emulation.setSafeAreaInsetsOverride (see
 * lesson.ios-iframe-gets-safe-area-insets~a5d14206). CSS is inlined via
 * page.setContent(); no server needed.
 */

import { test, expect, type Page } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '../..')
const css =
  fs.readFileSync(path.join(root, 'client/styles.css'), 'utf8') +
  fs.readFileSync(path.join(root, 'client/IrisMyMemories.css'), 'utf8')

const TOP = 47
const BOTTOM = 34

/** Top-anchored full-screen surfaces that must clear the status bar. */
const SURFACES = [
  'quiz-overlay', // Help, Settings, quizzes, word study
  'progress-page',
  'letters-page',
  'memories-overlay',
  'quiz-level-up-overlay',
  'bs-scrim',
  'lang-sheet-overlay',
  'report-problem-overlay',
  'script-pref-overlay',
]

async function setInsets(page: Page, top: number, bottom: number) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, {
    insets: { top, bottom, left: 0, right: 0 },
  } as never)
}

async function render(page: Page, body: string) {
  await page.setContent(`<!DOCTYPE html><html><head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <style>${css}</style></head><body>${body}</body></html>`)
}

const APP = `<div class="app">
  <header class="app-header"><span class="app-title">Iris</span></header>
  <div class="transcript"></div>
</div>`

test('index.html viewport meta has viewport-fit=cover', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  const meta = html.match(/<meta name="viewport" content="([^"]+)"/)
  expect(meta).not.toBeNull()
  expect(meta![1]).toContain('viewport-fit=cover')
})

test.describe('iPhone shape with a 47px top inset', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('header sits below the inset; its row stays 56px', async ({ page }) => {
    await setInsets(page, TOP, BOTTOM)
    await render(page, APP)
    const header = page.locator('header.app-header')
    const box = await header.boundingBox()
    expect(box!.y).toBe(0)
    expect(box!.height).toBe(56 + TOP)
    const padTop = await header.evaluate((el) => getComputedStyle(el).paddingTop)
    expect(padTop).toBe(`${TOP}px`)
    // The title is centred in the 56px row below the inset.
    const title = await page.locator('.app-title').boundingBox()
    expect(title!.y).toBeGreaterThanOrEqual(TOP)
  })

  for (const cls of SURFACES) {
    test(`.${cls} pads the top inset`, async ({ page }) => {
      await setInsets(page, TOP, BOTTOM)
      await render(page, `<div class="${cls}"></div>`)
      const padTop = await page
        .locator(`.${cls}`)
        .evaluate((el) => getComputedStyle(el).paddingTop)
      expect(padTop).toBe(`${TOP}px`)
    })
  }

  test('composer clears the home indicator without double padding', async ({ page }) => {
    await setInsets(page, TOP, BOTTOM)
    await render(page, APP.replace('</div>\n</div>', '</div>\n  <footer><button class="mic">Hold</button></footer>\n</div>'))
    const footer = await page.locator('footer').boundingBox()
    // Footer ends exactly at the inset line: max(1rem, 34px) = 34px.
    expect(844 - (footer!.y + footer!.height)).toBe(BOTTOM)
  })

  test('mic gate starts below header + inset', async ({ page }) => {
    await setInsets(page, TOP, BOTTOM)
    await render(page, APP + '<div class="mic-gate-overlay"></div>')
    const box = await page.locator('.mic-gate-overlay').boundingBox()
    expect(box!.y).toBe(56 + TOP)
  })

  test('homepage and auth headers clear the inset', async ({ page }) => {
    await setInsets(page, TOP, BOTTOM)
    await render(
      page,
      '<div class="homepage"><header class="homepage-header">x</header></div>' +
        '<div class="authpage"><header class="authpage-header">y</header></div>',
    )
    for (const sel of ['.homepage-header', '.authpage-header']) {
      const box = await page.locator(sel).boundingBox()
      expect(box!.height).toBe(56 + TOP)
    }
  })
})

test.describe('no inset (desktop and plain browsers) is unchanged', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('header is 56px and surfaces have no top padding', async ({ page }) => {
    await render(page, APP + SURFACES.map((c) => `<div class="${c}"></div>`).join(''))
    const box = await page.locator('header.app-header').boundingBox()
    expect(box!.height).toBe(56)
    const appPadBottom = await page.locator('.app').evaluate((el) => getComputedStyle(el).paddingBottom)
    expect(appPadBottom).toBe('16px')
    for (const cls of SURFACES) {
      const padTop = await page
        .locator(`.${cls}`)
        .evaluate((el) => getComputedStyle(el).paddingTop)
      expect(padTop, cls).toBe('0px')
    }
  })
})
