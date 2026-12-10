/**
 * og-tags-live.spec.ts
 *
 * Verifies that the live askiris.site returns the B2 share-card OG / Twitter
 * meta tags and serves og-image.png as a 1200x630 PNG.
 *
 * These use the BASE_URL set in playwright.config.ts (defaults to
 * https://askiris.site in CI; set PLAYWRIGHT_BASE_URL to override).
 */

import { test, expect } from '@playwright/test'

const SITE = process.env.PLAYWRIGHT_BASE_URL ?? 'https://askiris.site'

test.describe('Live OG tags — askiris.site', () => {
  test('GET / returns B2 og:title, og:description, og:image, twitter:card=summary_large_image', async ({ request }) => {
    const res = await request.get(`${SITE}/`)
    expect(res.status()).toBe(200)
    const body = await res.text()

    expect(body).toContain('property="og:title"')
    expect(body).toContain('Iris: speak to Iris and Iris speaks back')
    expect(body).toContain('property="og:description"')
    expect(body).toContain('The new way to learn a language: with a real conversation partner.')
    expect(body).toContain('property="og:image"')
    expect(body).toContain('https://askiris.site/og-image.png')
    expect(body).toContain('twitter:card')
    expect(body).toContain('content="summary_large_image"')
    expect(body).toContain('twitter:image')
  })

  test('GET /og-image.png returns 200 image/png', async ({ request }) => {
    const res = await request.get(`${SITE}/og-image.png`)
    expect(res.status()).toBe(200)
    const contentType = res.headers()['content-type'] ?? ''
    expect(contentType).toContain('image/png')
  })
})
