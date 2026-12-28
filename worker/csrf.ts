/**
 * Server-side CSRF / Origin defence for the iris Worker.
 *
 * Usage: call checkCsrfOrigin(request, pathname) at the top of the
 * fetch() handler. If it returns a Response, return that immediately.
 * If it returns null, the request is allowed.
 *
 * Rules:
 * - Applied to every /api/* request where method is not GET, HEAD, or
 *   OPTIONS.
 * - Applied to the /api/voice-v2 WebSocket upgrade regardless of method
 *   (WS upgrades use GET but spend the user's live-mode credits).
 * - Exempt: endpoints verified by signature rather than by cookie
 *   (Stripe webhook at /api/billing/webhook).
 * - Exempt: /api/auth/confirm-email (URL-token-verified, no session
 *   cookie authentication path).
 * - If Origin header is present, it must match the allowlist.
 * - If Origin is absent, Referer is tried as a fallback.
 * - If both are absent on a cookie-authenticated path, the request is
 *   rejected.
 *
 * Rejected requests receive 403 with a short JSON error body. The log
 * line contains the path and origin, never cookies or tokens.
 */

/** Origins that are always allowed. Keep this list in one place. */
const ALLOWED_ORIGINS = new Set<string>([
  // Production (askiris.chat is primary since 2026-12-16)
  'https://askiris.chat',
  'https://www.askiris.chat',
  // Previous domain. askiris.site 301-redirects to askiris.chat at the
  // Cloudflare edge; keep it allowed until the domain lapses so a tab
  // loaded before the cutover can still post.
  'https://askiris.site',
  'https://www.askiris.site',
  // Local dev: Vite (port 5173) + wrangler dev (port 3001)
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3001',
  'http://localhost:8788',
])

/**
 * Endpoints verified by a request signature (Stripe HMAC, URL token)
 * rather than by the session cookie. The Origin check is not meaningful
 * for these; skip it.
 */
const SIGNATURE_EXEMPT_PATHS = new Set<string>([
  '/api/billing/webhook',    // Stripe-signature verified (stripe-signature header)
  // Apple server to server, no Origin. The body is not trusted: each
  // transaction is read back from Apple (worker/apple-iap.ts).
  '/api/billing/apple/notifications',
  '/api/auth/confirm-email', // URL-token verified — no session cookie required
  // ElevenLabs custom-LLM callback (server to server, no Origin). Verified
  // by the Bearer secret plus the HMAC session token (worker/live-webrtc.ts).
  '/api/live-webrtc/llm/chat/completions',
])

/**
 * GET paths that require Origin validation regardless of method.
 * CF Workers may strip the `Upgrade: websocket` header before the Worker
 * sees it (the upgrade is handled at the edge). These paths must be
 * guarded by their pathname rather than by detecting the Upgrade header.
 *
 * /api/voice-v2: WebSocket that connects to IrisConversationDO and
 * spends the user's live-mode credits.
 */
const ORIGIN_REQUIRED_GET_PATHS = new Set<string>([
  '/api/voice-v2',
])

/**
 * Extract the effective origin from the request:
 *   1. `Origin` header (most reliable for POST/WS)
 *   2. Origin portion of `Referer` header (fallback for some browsers)
 *   3. null — both absent
 */
function getRequestOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin')
  if (origin && origin.trim() !== 'null') return origin.trim()
  const referer = request.headers.get('Referer')
  if (referer) {
    try {
      const u = new URL(referer)
      return `${u.protocol}//${u.host}`
    } catch {
      // Malformed Referer — treat as absent
    }
  }
  return null
}

/**
 * Check whether the request should be allowed through.
 *
 * Returns null   → allowed; continue handling.
 * Returns Response → rejected; return this to the client.
 */
export function checkCsrfOrigin(request: Request, pathname: string): Response | null {
  // Only guard /api/* routes
  if (!pathname.startsWith('/api/')) return null

  // Signature-exempt endpoints bypass the check entirely
  if (SIGNATURE_EXEMPT_PATHS.has(pathname)) return null

  const method = request.method.toUpperCase()
  // CF Workers may strip the Upgrade: websocket header before the Worker
  // sees it (CF handles the edge-level WebSocket upgrade). Guard known WS
  // paths by pathname instead of relying on Upgrade-header detection.
  const isWebSocketPath = ORIGIN_REQUIRED_GET_PATHS.has(pathname)
  // Fallback: check Upgrade header in case it IS forwarded (local dev, non-CF).
  const isWebSocketUpgrade =
    isWebSocketPath ||
    request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
  const isStateChangingMethod =
    method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'

  // Skip GET/HEAD/OPTIONS that are not WebSocket upgrade paths
  if (!isWebSocketUpgrade && !isStateChangingMethod) return null

  const origin = getRequestOrigin(request)

  if (!origin) {
    console.warn(
      `[csrf] rejected (missing origin): ${method} ${pathname}`,
    )
    return new Response(
      JSON.stringify({ error: 'csrf_rejected', reason: 'missing_origin' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )
  }

  if (!ALLOWED_ORIGINS.has(origin)) {
    console.warn(
      `[csrf] rejected (foreign origin "${origin}"): ${method} ${pathname}`,
    )
    return new Response(
      JSON.stringify({ error: 'csrf_rejected', reason: 'foreign_origin' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )
  }

  return null // allowed
}
