/**
 * iris-multi-language weblab gate tests.
 *
 * When iris-multi-language is control (off, the default):
 *   - Homepage hero says "Learn German", not "Learn a language".
 *   - Sign-up page has no language-picker section.
 *   - /api/features/public returns iris-multi-language = control.
 *
 * Run: npx playwright test tests/e2e/german-only-gate.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'

test('homepage hero says "Learn German"', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()

  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 20_000 })
  await page.waitForTimeout(400)

  const h1 = await page.textContent('h1.homepage-h1')
  expect(h1).toContain('Learn German')
  expect(h1).not.toContain('Learn a language')

  await browser.close()
})

test('homepage tagline does not mention 50+ languages', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()

  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 20_000 })
  await page.waitForTimeout(400)

  const tagline = await page.textContent('.homepage-tagline')
  expect(tagline ?? '').not.toContain('50+')

  await browser.close()
})

test('sign-up page has no language picker when weblab is control', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/sign-up`, { waitUntil: 'domcontentloaded', timeout: 20_000 })
  // Allow time for the /api/features/public fetch to resolve.
  await page.waitForTimeout(1500)

  const langGroup = await page.$('.authpage-lang-group')
  expect(langGroup).toBeNull()

  // Submit button should reference German
  const btn = await page.textContent('button[type="submit"]')
  expect(btn ?? '').toContain('German')

  await browser.close()
})

test('/api/features/public returns iris-multi-language=control', async () => {
  const res = await fetch(`${SITE}/api/features/public`)
  expect(res.status).toBe(200)
  const data = await res.json() as {
    features?: Record<string, { treatment: string }>
  }
  expect(data.features).toBeDefined()
  const ml = data.features?.['iris-multi-language']
  expect(ml).toBeDefined()
  expect(ml?.treatment).toBe('control')
})
