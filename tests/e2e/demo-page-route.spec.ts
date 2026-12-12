/**
 * Smoke tests for the /demo page and the homepage link.
 *
 * 1. /demo loads with the expected heading and 15 step sections.
 * 2. The askiris.site homepage contains a "See a first session" link to /demo.
 *
 * Run: npx playwright test tests/e2e/demo-page-route.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'

const SITE = 'https://askiris.site'

test('demo page renders all 15 steps', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

  // Check heading
  const h1 = await page.locator('h1.demo-h1').textContent()
  expect(h1).toContain('Your first 16 minutes with Iris')

  // All 15 step sections present
  const steps = await page.locator('section.demo-step').count()
  expect(steps).toBe(15)

  // First step exists with expected title
  const firstTitle = await page.locator('#s1 h2').textContent()
  expect(firstTitle).toBe('Iris says hello')

  await browser.close()
})

test('homepage has "See a first session" link to /demo', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  const page = await ctx.newPage()

  await page.goto(SITE, { waitUntil: 'networkidle', timeout: 30_000 })

  // The demo link is visible in the hero section
  const demoLink = page.locator('a.homepage-demo-link')
  await expect(demoLink).toBeVisible()

  const href = await demoLink.getAttribute('href')
  expect(href).toBe('/demo')

  const text = await demoLink.textContent()
  expect(text).toContain('See a first session')

  await browser.close()
})

test('demo page shows phone frames at 390px (mobile)', async () => {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const page = await ctx.newPage()

  await page.goto(`${SITE}/demo`, { waitUntil: 'networkidle', timeout: 30_000 })

  // All 15 steps still visible
  const steps = await page.locator('section.demo-step').count()
  expect(steps).toBe(15)

  // Phone frames present
  const phones = await page.locator('.demo-phone').count()
  expect(phones).toBe(15)

  await browser.close()
})
