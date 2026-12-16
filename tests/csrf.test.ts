/**
 * Tests for worker/csrf.ts — server-side CSRF / Origin check.
 *
 * Coverage:
 *  - cross-origin POST → 403
 *  - same-origin POST → null (allowed)
 *  - missing Origin and Referer on POST → 403
 *  - Referer-only on POST from same origin → null (fallback allowed)
 *  - Stripe webhook POST is exempt (signature-verified)
 *  - confirm-email GET is exempt (URL-token-verified)
 *  - WebSocket upgrade from foreign origin → 403
 *  - WebSocket upgrade from same origin → null
 *  - WebSocket upgrade with no Origin → 403
 *  - Regular GET /api/progress is not checked → null
 *  - Non-/api/ path is not checked → null
 */

import { describe, it, expect } from 'vitest'
import { checkCsrfOrigin } from '../worker/csrf'

/** Build a minimal Request for testing. */
function makeRequest(
  method: string,
  url: string,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, { method, headers })
}

const PROD = 'https://askiris.chat'
const WWW = 'https://www.askiris.chat'
const OLD = 'https://askiris.site'
const OLD_WWW = 'https://www.askiris.site'
const LOCAL = 'http://localhost:5173'
const EVIL = 'https://evil.com'

describe('checkCsrfOrigin', () => {
  // ---- POST / state-changing methods ----

  it('rejects a cross-origin POST with 403', async () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, { Origin: EVIL })
    const res = checkCsrfOrigin(req, '/api/settings')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json() as { error: string; reason: string }
    expect(body.error).toBe('csrf_rejected')
    expect(body.reason).toBe('foreign_origin')
  })

  it('allows a same-origin POST (production)', () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, { Origin: PROD })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  it('allows a same-origin POST (www subdomain)', () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, { Origin: WWW })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  // askiris.chat became primary 2026-12-16; askiris.site stays allowed
  // while it 301-redirects, so a tab opened before the cutover can post.
  it('allows a POST from the previous domain (askiris.site)', () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, { Origin: OLD })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  it('allows a POST from the previous www domain (www.askiris.site)', () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, { Origin: OLD_WWW })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  it('allows a same-origin POST (local dev)', () => {
    const req = makeRequest('POST', `${LOCAL}/api/settings`, { Origin: LOCAL })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  it('rejects a POST with no Origin and no Referer', async () => {
    const req = makeRequest('POST', `${PROD}/api/settings`)
    const res = checkCsrfOrigin(req, '/api/settings')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json() as { error: string; reason: string }
    expect(body.reason).toBe('missing_origin')
  })

  it('allows a POST with same-origin Referer when Origin is absent', () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, {
      Referer: `${PROD}/settings`,
    })
    expect(checkCsrfOrigin(req, '/api/settings')).toBeNull()
  })

  it('rejects a POST with foreign-origin Referer when Origin is absent', async () => {
    const req = makeRequest('POST', `${PROD}/api/settings`, {
      Referer: `${EVIL}/page`,
    })
    const res = checkCsrfOrigin(req, '/api/settings')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
  })

  it('rejects DELETE with foreign origin', async () => {
    const req = makeRequest('DELETE', `${PROD}/api/memories/abc`, { Origin: EVIL })
    const res = checkCsrfOrigin(req, '/api/memories/abc')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
  })

  // ---- Exempt endpoints ----

  it('exempts the Stripe webhook POST', () => {
    const req = makeRequest('POST', `${PROD}/api/billing/webhook`, { Origin: EVIL })
    expect(checkCsrfOrigin(req, '/api/billing/webhook')).toBeNull()
  })

  it('exempts /api/auth/confirm-email GET', () => {
    const req = makeRequest('GET', `${PROD}/api/auth/confirm-email?token=abc`, {
      Referer: `${EVIL}/email-link`,
    })
    expect(checkCsrfOrigin(req, '/api/auth/confirm-email')).toBeNull()
  })

  // ---- WebSocket upgrade ----

  it('rejects a WebSocket upgrade from a foreign origin', async () => {
    const req = makeRequest('GET', `${PROD}/api/voice-v2`, {
      Upgrade: 'websocket',
      Origin: EVIL,
    })
    const res = checkCsrfOrigin(req, '/api/voice-v2')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
  })

  it('allows a WebSocket upgrade from the production origin', () => {
    const req = makeRequest('GET', `${PROD}/api/voice-v2`, {
      Upgrade: 'websocket',
      Origin: PROD,
    })
    expect(checkCsrfOrigin(req, '/api/voice-v2')).toBeNull()
  })

  it('rejects a WebSocket upgrade with no Origin', async () => {
    const req = makeRequest('GET', `${PROD}/api/voice-v2`, {
      Upgrade: 'websocket',
    })
    const res = checkCsrfOrigin(req, '/api/voice-v2')
    expect(res).not.toBeNull()
    expect(res!.status).toBe(403)
    const body = await res!.json() as { reason: string }
    expect(body.reason).toBe('missing_origin')
  })

  // ---- Regular GET requests (not WebSocket) ----

  it('does not check a regular GET /api/progress', () => {
    // GET /api/progress from any origin — read-only, no CSRF risk
    const req = makeRequest('GET', `${PROD}/api/progress`, { Origin: EVIL })
    expect(checkCsrfOrigin(req, '/api/progress')).toBeNull()
  })

  it('does not check GET /api/me', () => {
    const req = makeRequest('GET', `${PROD}/api/auth/me`)
    expect(checkCsrfOrigin(req, '/api/auth/me')).toBeNull()
  })

  // ---- Non-/api/ paths ----

  it('does not check a non-/api/ path', () => {
    const req = makeRequest('POST', `${PROD}/graphql`, { Origin: EVIL })
    expect(checkCsrfOrigin(req, '/graphql')).toBeNull()
  })

  it('does not check the health endpoint', () => {
    const req = makeRequest('GET', `${PROD}/healthz`)
    expect(checkCsrfOrigin(req, '/healthz')).toBeNull()
  })
})
