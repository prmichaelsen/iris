/**
 * mic-gate-btn-compare.spec.ts
 *
 * Screenshots the mic-gate overlay before and after the button restyle.
 * Uses page.setContent() with the styles.css inlined — no live server needed.
 * Chromium at 390px viewport (WebKit unavailable: missing system deps).
 */

import { test } from '@playwright/test'
import path from 'path'
import fs from 'fs'

const OUT_DIR = path.resolve('tests/e2e/screenshots/mic-gate-btn-compare')

const HTML = `
<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
STYLES_PLACEHOLDER
</style>
</head>
<body>
<div class="app">
<div class="mic-gate-overlay" role="dialog" aria-label="Microphone access required">
  <svg class="mic-gate-icon" width="48" height="48" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </svg>
  <h1 class="mic-gate-title">Iris needs your microphone</h1>
  <p class="mic-gate-body">
    Iris uses your mic to listen to you. Hold to talk and go live
    both need microphone access to work.
  </p>
  <button class="BTN_CLASS">Enable microphone</button>
</div>
</div>
</body>
</html>
`

function buildHtml(stylesPath: string, btnClass: string): string {
  const css = fs.readFileSync(stylesPath, 'utf-8')
  return HTML
    .replace('STYLES_PLACEHOLDER', css)
    .replace('BTN_CLASS', btnClass)
}

test.describe('mic-gate-btn comparison', () => {
  test('mic-gate-body font starts with Georgia', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const page = await ctx.newPage()
    const stylesPath = path.resolve('client/styles.css')
    await page.setContent(buildHtml(stylesPath, 'mic mic-gate-btn'), {
      waitUntil: 'networkidle',
    })
    const fontFamily = await page.locator('.mic-gate-body').evaluate(
      (el) => window.getComputedStyle(el).fontFamily,
    )
    if (!fontFamily.toLowerCase().startsWith('georgia')) {
      throw new Error(
        `mic-gate-body font-family expected to start with "Georgia"; got: ${fontFamily}`,
      )
    }
    await ctx.close()
  })


  test('before: sans-serif button (old .mic-gate-btn only)', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const page = await ctx.newPage()
    const stylesPath = path.resolve('client/styles.css')
    // "before" uses only the old .mic-gate-btn class
    await page.setContent(buildHtml(stylesPath, 'mic-gate-btn'), {
      waitUntil: 'networkidle',
    })
    fs.mkdirSync(OUT_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(OUT_DIR, 'before.png'),
      fullPage: true,
    })
    await ctx.close()
  })

  test('after: serif italic button (mic mic-gate-btn)', async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    const page = await ctx.newPage()
    const stylesPath = path.resolve('client/styles.css')
    // "after" adds the .mic class so the button inherits hold-to-talk styles
    await page.setContent(buildHtml(stylesPath, 'mic mic-gate-btn'), {
      waitUntil: 'networkidle',
    })
    fs.mkdirSync(OUT_DIR, { recursive: true })
    await page.screenshot({
      path: path.join(OUT_DIR, 'after.png'),
      fullPage: true,
    })
    await ctx.close()
  })
})
