/**
 * og-tags-live.spec.ts
 *
 * Verifies that the live askiris.site returns OG / Twitter meta tags in its
 * HTML response. og:image and twitter:image are absent until the originator
 * provides static share-image assets; this test asserts their absence so
 * link-preview services do not cache a failed request.
 *
 * These use the BASE_URL set in playwright.config.ts (defaults to
 * https://askiris.site in CI; set PLAYWRIGHT_BASE_URL to override).
 */

import { test, expect } from '@playwright/test'

const SITE = process.env.PLAYWRIGHT_BASE_URL ?? 'https://askiris.site'

test.describe('Live OG tags — askiris.site', () => {
  test('GET / returns og:title, og:description, twitter:card=summary; no og:image', async ({ request }) => {
    const res = await request.get(`${SITE}/`)
    expect(res.status()).toBe(200)
    const body = await res.text()

    expect(body).toContain('property="og:title"')
    expect(body).toContain('property="og:description"')
    expect(body).toContain('twitter:card')
    expect(body).toContain('content="summary"')

    // No image tags until static assets arrive from originator.
    expect(body).not.toContain('property="og:image"')
    expect(body).not.toContain('twitter:image')
  })
})
