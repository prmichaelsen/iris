/**
 * Playwright spec: overlay page header controls are constrained to the
 * shared column width (--col-max: 720px) at 1440px viewport.
 *
 * Header backgrounds/borders may span the full viewport (full-bleed) but the
 * controls inside each header (back button, title, counters, close button)
 * must align to the column edges — matching mobile layout.
 *
 * Tests inject CSS directly via page.setContent() and do not require a
 * running server.
 */

import { test, expect } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const cssPath = path.resolve(__dirname, '../../client/styles.css')

const COL_MAX = 720
const VIEWPORT_W = 1440

/** Column gutter: on a 1440px screen the col-max 720px box is centered. */
const EXPECTED_LEFT = (VIEWPORT_W - COL_MAX) / 2  // 360
const EXPECTED_RIGHT = EXPECTED_LEFT + COL_MAX     // 1080

function withinColumn(x: number, right: number) {
  // Allow 2px tolerance for subpixel rounding.
  expect(x).toBeGreaterThanOrEqual(EXPECTED_LEFT - 2)
  expect(right).toBeLessThanOrEqual(EXPECTED_RIGHT + 2)
}

test.describe('desktop column width constraint at 1440px', () => {
  test.use({ viewport: { width: VIEWPORT_W, height: 900 } })

  test('quiz topbar controls are inside column', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="quiz-overlay">
          <div class="quiz-topbar">
            <div class="quiz-topbar-inner">
              <button class="quiz-close-btn" aria-label="Close">X</button>
              <span class="quiz-topbar-title">Test quiz title</span>
              <span class="quiz-topbar-counter">1 / 5</span>
            </div>
          </div>
        </div>
      </body>
      </html>
    `)

    // The inner wrapper should be constrained to column width, centered.
    const inner = await page.locator('.quiz-topbar-inner').boundingBox()
    expect(inner).not.toBeNull()
    withinColumn(inner!.x, inner!.x + inner!.width)

    // The close button (leftmost control) should be at or after the column left edge.
    const closeBtn = await page.locator('.quiz-close-btn').boundingBox()
    expect(closeBtn).not.toBeNull()
    withinColumn(closeBtn!.x, closeBtn!.x + closeBtn!.width)

    // The counter (rightmost control) should end at or before the column right edge.
    const counter = await page.locator('.quiz-topbar-counter').boundingBox()
    expect(counter).not.toBeNull()
    withinColumn(counter!.x, counter!.x + counter!.width)
  })

  test('progress header controls are inside column', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="progress-page">
          <header class="progress-header">
            <div class="progress-header-inner">
              <button class="progress-back" aria-label="Back">Back</button>
              <span class="progress-title">Progress</span>
              <span class="progress-lang-pill">German</span>
            </div>
          </header>
        </div>
      </body>
      </html>
    `)

    const inner = await page.locator('.progress-header-inner').boundingBox()
    expect(inner).not.toBeNull()
    withinColumn(inner!.x, inner!.x + inner!.width)

    // Back button (leftmost) starts inside the column.
    const backBtn = await page.locator('.progress-back').boundingBox()
    expect(backBtn).not.toBeNull()
    withinColumn(backBtn!.x, backBtn!.x + backBtn!.width)
  })

  test('progress header outer background spans full viewport', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="progress-page">
          <header class="progress-header">
            <div class="progress-header-inner">
              <button class="progress-back" aria-label="Back">Back</button>
              <span class="progress-title">Progress</span>
            </div>
          </header>
        </div>
      </body>
      </html>
    `)

    // The outer header element should span the full viewport width (full-bleed border).
    const outer = await page.locator('.progress-header').boundingBox()
    expect(outer).not.toBeNull()
    expect(outer!.x).toBe(0)
    expect(outer!.width).toBe(VIEWPORT_W)
  })

  test('quiz body content is constrained to column width', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="quiz-overlay" style="position:relative;height:100vh;">
          <div class="quiz-topbar"><div class="quiz-topbar-inner"></div></div>
          <div class="quiz-body">
            <p class="quiz-question">Was ist die Hauptstadt von Deutschland?</p>
          </div>
        </div>
      </body>
      </html>
    `)

    const body = await page.locator('.quiz-body').boundingBox()
    expect(body).not.toBeNull()
    // quiz-body has max-width: var(--col-max) = 720px.
    expect(body!.width).toBeLessThanOrEqual(COL_MAX + 2)
  })

  test('quiz topbar outer background spans full viewport', async ({ page }) => {
    const css = fs.readFileSync(cssPath, 'utf8')
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style>
      </head>
      <body>
        <div class="quiz-overlay">
          <div class="quiz-topbar">
            <div class="quiz-topbar-inner">
              <button class="quiz-close-btn">X</button>
            </div>
          </div>
        </div>
      </body>
      </html>
    `)

    // Outer topbar spans the full viewport width (full-bleed border).
    const outer = await page.locator('.quiz-topbar').boundingBox()
    expect(outer).not.toBeNull()
    expect(outer!.x).toBe(0)
    expect(outer!.width).toBe(VIEWPORT_W)
  })
})
