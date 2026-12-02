/**
 * Playwright spec: header and footer hairline borders span full viewport width.
 *
 * The .app container has 0.75rem side padding. The header border-bottom and
 * footer border-top must visually reach the viewport edges (the border is on
 * the element itself, so the element must extend edge-to-edge via negative
 * margins equal to the container padding).
 *
 * This test is intentionally a Playwright test (not vitest) because it needs
 * real layout geometry. It injects the CSS directly via page.setContent() and
 * does not require a running server.
 */

import { test, expect } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cssPath = path.resolve(__dirname, '../../client/styles.css')

test.describe('hairline border full-bleed at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('header bottom border spans full viewport width', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="app">
          <header class="app-header">
            <span class="app-title">iris</span>
          </header>
          <div class="transcript"></div>
          <footer>
            <button class="mic">Start</button>
          </footer>
        </div>
      </body>
      </html>
    `)

    const box = await page.locator('header.app-header').boundingBox()
    expect(box).not.toBeNull()
    // x must be 0 — element starts at left viewport edge
    expect(box!.x).toBe(0)
    // width must equal viewport width — border reaches right edge
    expect(box!.width).toBe(390)
  })

  test('footer top border spans full viewport width', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="app">
          <header class="app-header">
            <span class="app-title">iris</span>
          </header>
          <div class="transcript"></div>
          <footer>
            <button class="mic">Start</button>
          </footer>
        </div>
      </body>
      </html>
    `)

    const box = await page.locator('footer').boundingBox()
    expect(box).not.toBeNull()
    // x must be 0 — element starts at left viewport edge
    expect(box!.x).toBe(0)
    // width must equal viewport width — border reaches right edge
    expect(box!.width).toBe(390)
  })
})
