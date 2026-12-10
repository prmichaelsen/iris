/**
 * Playwright spec: T1 lang-sheet panel is constrained to the app column
 * (--col-max: 720px) on desktop viewports.
 *
 * Rules:
 *  - Desktop 1440x900: sheet left/right edges match the column edges (±1px).
 *  - Mobile 390x844:   sheet spans the full viewport width (full bleed).
 *
 * Uses .lang-sheet-overlay--t1 (T1 modifier class added to IrisAppShell.tsx).
 * Does not test IrisAppV1 — C's overlay has no --t1 modifier.
 *
 * Tests inject CSS via page.setContent(); no running server needed.
 */

import { test, expect } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cssPath = path.resolve(__dirname, '../../client/styles.css')

const COL_MAX = 720

function sheetHtml(css: string) {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${css}</style>
    </head>
    <body>
      <div class="lang-sheet-overlay lang-sheet-overlay--t1" data-testid="lang-sheet-overlay">
        <div class="lang-sheet" data-testid="lang-sheet">
          <div class="lang-sheet-title-row">
            <h2 class="lang-sheet-title">Change language</h2>
          </div>
          <input type="text" class="lang-sheet-search" placeholder="Search" />
          <div class="lang-sheet-lists">
            <div class="lang-sheet-section">ALL LANGUAGES</div>
            <ul class="lang-sheet-list">
              <li class="lang-sheet-item">
                <span class="lang-sheet-item-name">German</span>
              </li>
            </ul>
          </div>
          <div class="lang-sheet-footer">
            <button class="lang-sheet-confirm">Continue</button>
            <button class="lang-sheet-cancel">Cancel</button>
          </div>
        </div>
      </div>
    </body>
    </html>
  `
}

test.describe('lang-sheet column width — T1 modifier', () => {
  test('desktop 1440x900: sheet left/right edges match column (±1px)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(sheetHtml(css))

    const viewportWidth = 1440
    const expectedLeft = (viewportWidth - COL_MAX) / 2  // 360
    const expectedRight = expectedLeft + COL_MAX          // 1080

    const sheet = await page.locator('[data-testid="lang-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // Panel must not exceed column width
    expect(sheet!.width, 'sheet width <= col-max').toBeLessThanOrEqual(COL_MAX + 1)

    // Left edge ≈ column left edge (±1px)
    expect(sheet!.x, 'sheet left aligns with column left').toBeGreaterThanOrEqual(expectedLeft - 1)
    expect(sheet!.x, 'sheet left aligns with column left').toBeLessThanOrEqual(expectedLeft + 1)

    // Right edge ≈ column right edge (±1px)
    const sheetRight = sheet!.x + sheet!.width
    expect(sheetRight, 'sheet right aligns with column right').toBeGreaterThanOrEqual(expectedRight - 1)
    expect(sheetRight, 'sheet right aligns with column right').toBeLessThanOrEqual(expectedRight + 1)
  })

  test('mobile 390x844: sheet spans full viewport width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(sheetHtml(css))

    const sheet = await page.locator('[data-testid="lang-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // On mobile the sheet should be full viewport width (100%)
    // Allow 1px tolerance for subpixel rounding
    expect(sheet!.width, 'sheet spans full viewport on mobile').toBeGreaterThanOrEqual(389)
    expect(sheet!.x, 'sheet starts at viewport left on mobile').toBeLessThanOrEqual(1)
  })
})
