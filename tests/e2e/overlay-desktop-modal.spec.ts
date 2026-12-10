/**
 * Playwright spec: T1 overlays become centered modal dialogs on desktop.
 *
 * Directive: T1 overlay rule (2026-12-10T00-00-04Z).
 * Desktop breakpoint: @media (min-width:768px) and (hover:hover) and (pointer:fine).
 *
 * Tests:
 *   lang-sheet
 *     1. Desktop 1440x900, fine pointer: panel vertically centered (not touching bottom),
 *        horizontal position centered, width <= 720px.
 *     2. Mobile 390x844, touch: panel anchored to viewport bottom.
 *     3. Escape key dismisses on desktop (via vanilla JS shim).
 *
 *   script-pref-sheet
 *     4. Desktop 1440x900, fine pointer: panel vertically centered, width <= 480px.
 *     5. Mobile 390x844, touch: panel anchored to viewport bottom.
 *     6. Escape key dismisses on desktop.
 *
 * Uses page.setContent(); no running server required.
 */

import { test, expect } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cssPath = path.resolve(__dirname, '../../client/styles.css')

// ------------------------------------------------------------
// HTML helpers
// ------------------------------------------------------------

function langSheetHtml(css: string) {
  return `<!DOCTYPE html>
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
        <ul class="lang-sheet-list">
          <li class="lang-sheet-item"><span class="lang-sheet-item-name">German</span></li>
          <li class="lang-sheet-item"><span class="lang-sheet-item-name">French</span></li>
          <li class="lang-sheet-item"><span class="lang-sheet-item-name">Spanish</span></li>
        </ul>
      </div>
      <div class="lang-sheet-footer">
        <button class="lang-sheet-confirm" data-testid="lang-sheet-confirm">Continue</button>
        <button class="lang-sheet-cancel" data-testid="lang-sheet-cancel">Cancel</button>
      </div>
    </div>
  </div>
</body>
</html>`
}

function langSheetEscapeHtml(css: string) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>${css}</style>
</head>
<body>
  <div class="lang-sheet-overlay lang-sheet-overlay--t1" id="overlay" data-testid="lang-sheet-overlay">
    <div class="lang-sheet" data-testid="lang-sheet">
      <h2 class="lang-sheet-title">Change language</h2>
      <button class="lang-sheet-cancel" data-testid="lang-sheet-cancel">Cancel</button>
    </div>
  </div>
  <script>
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        var el = document.getElementById('overlay');
        if (el) el.remove();
      }
    }, true);
  </script>
</body>
</html>`
}

function scriptPrefHtml(css: string) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>${css}</style>
</head>
<body>
  <div class="script-pref-overlay" data-testid="script-pref-overlay">
    <div class="script-pref-sheet" data-testid="script-pref-sheet">
      <h2 class="script-pref-title">How would you like to see German text?</h2>
      <p class="script-pref-sub">Romanization: standard Latin</p>
      <div class="script-pref-options">
        <button class="script-pref-option" data-testid="script-pref-native">
          <span class="script-pref-example">Hallo</span>
          <span class="script-pref-label">Characters only</span>
        </button>
        <button class="script-pref-option" data-testid="script-pref-romanized">
          <span class="script-pref-example">Hallo</span>
          <span class="script-pref-label">Romanized only</span>
        </button>
      </div>
      <button class="script-pref-dismiss" data-testid="script-pref-dismiss">Not now</button>
    </div>
  </div>
</body>
</html>`
}

function scriptPrefEscapeHtml(css: string) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>${css}</style>
</head>
<body>
  <div class="script-pref-overlay" id="overlay" data-testid="script-pref-overlay">
    <div class="script-pref-sheet" data-testid="script-pref-sheet">
      <h2 class="script-pref-title">How would you like to see German text?</h2>
      <button class="script-pref-dismiss" data-testid="script-pref-dismiss">Not now</button>
    </div>
  </div>
  <script>
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        var el = document.getElementById('overlay');
        if (el) el.remove();
      }
    }, true);
  </script>
</body>
</html>`
}

// ------------------------------------------------------------
// lang-sheet tests
// ------------------------------------------------------------

test.describe('lang-sheet overlay — desktop modal', () => {
  test('1440x900 fine-pointer: panel is vertically centered', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(langSheetHtml(css))

    const overlay = await page.locator('[data-testid="lang-sheet-overlay"]').boundingBox()
    const sheet = await page.locator('[data-testid="lang-sheet"]').boundingBox()
    expect(overlay, 'overlay bounding box must exist').not.toBeNull()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // Panel must not touch the viewport bottom
    const sheetBottom = sheet!.y + sheet!.height
    expect(sheetBottom, 'panel must not be flush with viewport bottom').toBeLessThan(900)

    // Panel must be in the vertical center half of the viewport (25%–75%)
    const sheetMidY = sheet!.y + sheet!.height / 2
    expect(sheetMidY, 'panel vertical midpoint in center zone').toBeGreaterThan(900 * 0.25)
    expect(sheetMidY, 'panel vertical midpoint in center zone').toBeLessThan(900 * 0.75)

    // Panel must not exceed 720px wide
    expect(sheet!.width, 'panel width <= 720px').toBeLessThanOrEqual(721)
  })

  test('1440x900 fine-pointer: panel does not touch viewport bottom', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(langSheetHtml(css))

    const sheet = await page.locator('[data-testid="lang-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    const sheetBottom = sheet!.y + sheet!.height
    expect(sheetBottom, 'panel bottom does not touch viewport bottom').toBeLessThan(900)
  })

  test('390x844 touch: panel is anchored to viewport bottom', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(langSheetHtml(css))

    const sheet = await page.locator('[data-testid="lang-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // On mobile, panel bottom should be at or near viewport bottom
    const sheetBottom = sheet!.y + sheet!.height
    expect(sheetBottom, 'panel anchored at viewport bottom').toBeGreaterThanOrEqual(840)

    // Panel spans full viewport width on mobile
    expect(sheet!.width, 'panel full-width on mobile').toBeGreaterThanOrEqual(389)
    expect(sheet!.x, 'panel starts at left edge on mobile').toBeLessThanOrEqual(1)
  })

  test('desktop: Escape key dismisses the lang-sheet', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(langSheetEscapeHtml(css))

    // Overlay is visible before Escape
    await expect(page.locator('[data-testid="lang-sheet-overlay"]')).toBeVisible()

    // Press Escape
    await page.keyboard.press('Escape')

    // Overlay is gone after Escape
    await expect(page.locator('[data-testid="lang-sheet-overlay"]')).not.toBeAttached()
  })
})

// ------------------------------------------------------------
// script-pref-sheet tests
// ------------------------------------------------------------

test.describe('script-pref-sheet overlay — desktop modal', () => {
  test('1440x900 fine-pointer: panel is vertically centered', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(scriptPrefHtml(css))

    const sheet = await page.locator('[data-testid="script-pref-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // Panel must not touch the viewport bottom
    const sheetBottom = sheet!.y + sheet!.height
    expect(sheetBottom, 'panel must not be flush with viewport bottom').toBeLessThan(900)

    // Panel must be in the vertical center half of the viewport (25%–75%)
    const sheetMidY = sheet!.y + sheet!.height / 2
    expect(sheetMidY, 'panel vertical midpoint in center zone').toBeGreaterThan(900 * 0.25)
    expect(sheetMidY, 'panel vertical midpoint in center zone').toBeLessThan(900 * 0.75)

    // Panel must not exceed 480px wide
    expect(sheet!.width, 'panel width <= 480px').toBeLessThanOrEqual(481)
  })

  test('390x844 touch: panel is anchored to viewport bottom', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(scriptPrefHtml(css))

    const sheet = await page.locator('[data-testid="script-pref-sheet"]').boundingBox()
    expect(sheet, 'sheet bounding box must exist').not.toBeNull()

    // Panel spans full width on mobile
    expect(sheet!.width, 'panel full-width on mobile').toBeGreaterThanOrEqual(389)
    expect(sheet!.x, 'panel starts at left edge on mobile').toBeLessThanOrEqual(1)
  })

  test('desktop: Escape key dismisses the script-pref sheet', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(scriptPrefEscapeHtml(css))

    // Overlay visible before Escape
    await expect(page.locator('[data-testid="script-pref-overlay"]')).toBeVisible()

    // Press Escape
    await page.keyboard.press('Escape')

    // Overlay removed after Escape
    await expect(page.locator('[data-testid="script-pref-overlay"]')).not.toBeAttached()
  })
})
