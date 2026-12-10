// og-handler.ts — OG image generation via Cloudflare Browser Rendering
//
// Flow:
//   1. Match GET /og/<variant>/<key>
//   2. Launch headless Chromium via env.BROWSER (Browser Rendering binding)
//   3. Navigate to /og-render/<variant>/<key> — an internal SPA route that
//      renders a React card component at 1200×630, no auth required.
//   4. Screenshot at card dimensions.
//   5. Return PNG with 1-year immutable cache headers.
//
// Variants:
//   1a — site default card (key: 'default')
//
// Cache-bust: increment OG_VERSION when card designs change. The og:image
// URL in the HTML carries ?v=N so CDNs + social preview caches invalidate.

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — @cloudflare/puppeteer types resolved at runtime in Workers
import puppeteer from '@cloudflare/puppeteer'

// ─── Env ──────────────────────────────────────────────────────────────────────

export interface OgEnv {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  BROWSER?: any // Fetcher — injected by CF Workers runtime via browser binding
}

// ─── Version ──────────────────────────────────────────────────────────────────
// Bump when card designs change to bust CDN + social preview caches.

export const OG_VERSION = 1

// ─── Route pattern ────────────────────────────────────────────────────────────

const OG_PATTERN = /^\/og\/(1a)\/([^/?]+)/

// ─── Card dimensions ──────────────────────────────────────────────────────────

const CARD_W = 1200
const CARD_H = 630

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function handleOgImage(
  request: Request,
  env: OgEnv,
): Promise<Response | null> {
  const url = new URL(request.url)
  const match = OG_PATTERN.exec(url.pathname)
  if (!match) return null

  const variant = match[1] as '1a'
  const key = match[2]

  if (!env.BROWSER) {
    console.error(
      '[og] BROWSER binding not configured — enable Cloudflare Browser Rendering',
    )
    return new Response(
      'OG rendering not configured: missing BROWSER binding.\n' +
        'Enable Cloudflare Browser Rendering for the iris worker in the ' +
        'Cloudflare dashboard (Workers & Pages → iris → Settings → Bindings).',
      { status: 503 },
    )
  }

  const renderUrl = `${url.origin}/og-render/${variant}/${key}`

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let browser: any = null
  try {
    browser = await puppeteer.launch(env.BROWSER)
    const page = await browser.newPage()

    await page.setViewport({ width: CARD_W, height: CARD_H, deviceScaleFactor: 1 })

    const res = await page.goto(renderUrl, {
      waitUntil: 'networkidle0',
      timeout: 20000,
    })

    if (res && res.status() === 404) {
      await browser.close()
      return new Response('Not Found', { status: 404 })
    }

    const png = await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: CARD_W, height: CARD_H },
    })

    await browser.close()

    return new Response(png, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-OG-Variant': variant,
        'X-OG-Key': key,
        'X-OG-Version': String(OG_VERSION),
      },
    })
  } catch (err) {
    console.error(`[og] render error for ${variant}/${key}:`, err)
    if (browser) {
      try {
        await browser.close()
      } catch (_) {
        /* ignore */
      }
    }
    return new Response('OG render error', { status: 500 })
  }
}
