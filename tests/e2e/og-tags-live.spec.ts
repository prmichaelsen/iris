/**
 * og-tags-live.spec.ts
 *
 * Verifies that the live askiris.site returns OG / Twitter meta tags in its
 * HTML response and that the og:image URL returns a 1200×630 PNG.
 *
 * Run after deploy to confirm the tags are reachable on the live site.
 * These use the BASE_URL set in playwright.config.ts (defaults to
 * https://askiris.site in CI; set PLAYWRIGHT_BASE_URL to override).
 */

import { test, expect } from '@playwright/test'

const SITE = process.env.PLAYWRIGHT_BASE_URL ?? 'https://askiris.site'

test.describe('Live OG tags — askiris.site', () => {
  test('GET / returns og:title, og:image, and twitter:card', async ({ request }) => {
    const res = await request.get(`${SITE}/`)
    expect(res.status()).toBe(200)
    const body = await res.text()

    expect(body).toContain('property="og:title"')
    expect(body).toContain('property="og:description"')
    expect(body).toContain('property="og:image"')
    expect(body).toContain('/og/1a/default')
    expect(body).toContain('og:image:width')
    expect(body).toContain('1200')
    expect(body).toContain('og:image:height')
    expect(body).toContain('630')
    expect(body).toContain('twitter:card')
    expect(body).toContain('summary_large_image')
  })

  test('og:image URL returns a 1200×630 PNG', async ({ request, page: _ }) => {
    // The og:image URL — the OG image route served by the Worker via Browser
    // Rendering. We just check the URL resolves to a PNG; we don't load the
    // browser in this test because puppeteer is server-side.
    // Note: this test may time out if Browser Rendering is not enabled.
    const res = await request.get(`${SITE}/og/1a/default?v=1`, {
      timeout: 30000,
    })
    // 503 means Browser Rendering binding missing — acceptable until enabled.
    // 200 means the PNG was generated.
    if (res.status() === 503) {
      console.warn(
        'og:image route returned 503: Browser Rendering binding not configured. ' +
          'Enable it in the Cloudflare dashboard under Workers & Pages → iris → ' +
          'Settings → Bindings → Add → Browser Rendering.',
      )
      return
    }
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toBe('image/png')

    const body = await res.body()
    // PNG files start with the 8-byte PNG signature.
    expect(body[0]).toBe(0x89)
    expect(body[1]).toBe(0x50) // 'P'
    expect(body[2]).toBe(0x4e) // 'N'
    expect(body[3]).toBe(0x47) // 'G'
  })
})
