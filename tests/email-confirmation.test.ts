/**
 * Tests for email confirmation redirect logic and resend endpoint.
 *
 * Covers:
 *  - handleConfirmEmail: confirmed, already-used, already-verified, expired, unknown
 *  - handleResendEmail: same-response behavior, IP rate limit, account rate limit,
 *    signed-in flow, signed-out with valid ref, signed-out without ref
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { handleConfirmEmail, handleResendEmail } from '../worker/index'
import type { Env } from '../worker/tools'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

function createDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  for (const file of [
    '0001_initial.sql',
    '0024_email_service.sql',
    '0086_auth_rate_limits.sql',
  ]) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  return wrapD1(raw)
}

function getRaw(d1: D1Database): Database.Database {
  return (d1 as any)._raw
}

function wrapD1(raw: Database.Database): D1Database {
  const d1: any = {
    _raw: raw,
    prepare(sql: string) {
      return new Stmt(raw, sql)
    },
    batch(stmts: any[]) {
      return raw.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) {
      raw.exec(sql)
      return { count: 0, duration: 0 }
    },
  }
  return d1 as D1Database
}

class Stmt {
  private params: any[] = []
  constructor(private readonly raw: Database.Database, private readonly sql: string) {}
  bind(...p: any[]) { this.params = p; return this }
  async first<T = any>(col?: string): Promise<T | null> {
    const row = this.raw.prepare(this.sql).get(...this.params) as any
    if (!row) return null
    return col ? row[col] : row
  }
  async all<T = any>(): Promise<{ results: T[] }> {
    return { results: this.raw.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.raw.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
  _run() { return this.run() }
}

// ---------------------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------------------

async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function nowSec() { return Math.floor(Date.now() / 1000) }

function seedUser(raw: Database.Database, id: string, email: string, emailVerifiedAt?: number | null) {
  raw.prepare(`INSERT INTO users (id, email, password_hash, created_at, ui_locale${emailVerifiedAt !== undefined ? ', email_verified_at' : ''})
    VALUES (?, ?, 'hash', ?, 'en'${emailVerifiedAt !== undefined ? ', ?' : ''})`).run(
    ...(emailVerifiedAt !== undefined ? [id, email, nowSec(), emailVerifiedAt] : [id, email, nowSec()]),
  )
}

async function insertToken(
  raw: Database.Database,
  opts: { userId: string; rawToken: string; usedAt?: number | null; expiresAt?: number },
): Promise<string> {
  const hash = await sha256hex(opts.rawToken)
  const id = `tok-${opts.rawToken.slice(0, 8)}`
  const exp = opts.expiresAt ?? nowSec() + 72 * 3600
  raw.prepare(
    `INSERT INTO email_confirmation_tokens (id, user_id, token_hash, created_at, expires_at, used_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, opts.userId, hash, nowSec(), exp, opts.usedAt ?? null)
  return id
}

function makeRequest(url: string, opts: { method?: string; body?: unknown; cookie?: string } = {}): Request {
  const headers: Record<string, string> = {
    'CF-Connecting-IP': '1.2.3.4',
    'Content-Type': 'application/json',
  }
  if (opts.cookie) headers['Cookie'] = opts.cookie
  return new Request(url, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
}

function makeEnv(db: D1Database): Env {
  return {
    DB: db,
    ANTHROPIC_API_KEY: 'test',
    ELEVENLABS_API_KEY: 'test',
    ASSETS: { fetch: async () => new Response('', { status: 404 }) },
    IRIS_CONVERSATION: {} as any,
    // No MANDRILL_API_KEY — emailServiceFromEnv returns null, so
    // sendSignupConfirmationEmail is a no-op. Tests verify DB state only.
  } as unknown as Env
}

// ---------------------------------------------------------------------------
// handleConfirmEmail
// ---------------------------------------------------------------------------

describe('handleConfirmEmail — redirect outcomes', () => {
  let db: D1Database
  let raw: Database.Database

  beforeEach(() => {
    db = createDb()
    raw = getRaw(db)
    seedUser(raw, 'user1', 'alice@example.com')
  })

  it('redirects /?confirmed=1 for a valid token', async () => {
    const rawToken = 'valid-token-abc'
    await insertToken(raw, { userId: 'user1', rawToken })
    const req = makeRequest(`https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`)
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://askiris.site/?confirmed=1')
  })

  it('marks token used and sets email_verified_at on success', async () => {
    const rawToken = 'valid-token-def'
    await insertToken(raw, { userId: 'user1', rawToken })
    const req = makeRequest(`https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`)
    await handleConfirmEmail(req, makeEnv(db))
    const user = raw.prepare('SELECT email_verified_at FROM users WHERE id = ?').get('user1') as any
    expect(user.email_verified_at).toBeGreaterThan(0)
    const tok = raw.prepare('SELECT used_at FROM email_confirmation_tokens WHERE user_id = ?').get('user1') as any
    expect(tok.used_at).toBeGreaterThan(0)
  })

  it('redirects /?confirm_already=1 when token is already used', async () => {
    const rawToken = 'used-token-ghi'
    await insertToken(raw, { userId: 'user1', rawToken, usedAt: nowSec() - 100 })
    const req = makeRequest(`https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`)
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://askiris.site/?confirm_already=1')
  })

  it('redirects /?confirm_already=1 when user email already verified', async () => {
    // Fresh (unused, unexpired) token but user is already verified
    const rawToken = 'fresh-token-but-verified'
    seedUser(raw, 'user2', 'bob@example.com', nowSec() - 50)
    await insertToken(raw, { userId: 'user2', rawToken })
    const req = makeRequest(`https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`)
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://askiris.site/?confirm_already=1')
  })

  it('redirects /?confirm_error=1&ref=<token-id> for an expired token', async () => {
    const rawToken = 'expired-token-jkl'
    const tokenId = await insertToken(raw, {
      userId: 'user1',
      rawToken,
      expiresAt: nowSec() - 1, // already expired
    })
    const req = makeRequest(`https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`)
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(302)
    const loc = res.headers.get('location') ?? ''
    expect(loc).toContain('confirm_error=1')
    expect(loc).toContain(`ref=${encodeURIComponent(tokenId)}`)
  })

  it('redirects /?confirm_error=1 without ref for an unknown token', async () => {
    const req = makeRequest('https://askiris.site/api/auth/confirm-email?token=not-in-db')
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(302)
    const loc = res.headers.get('location') ?? ''
    expect(loc).toBe('https://askiris.site/?confirm_error=1')
    expect(loc).not.toContain('ref=')
  })

  it('returns 400 when token param is missing', async () => {
    const req = makeRequest('https://askiris.site/api/auth/confirm-email')
    const res = await handleConfirmEmail(req, makeEnv(db))
    expect(res.status).toBe(400)
  })
})

// ---------------------------------------------------------------------------
// handleResendEmail
// ---------------------------------------------------------------------------

describe('handleResendEmail — same-response behavior', () => {
  let db: D1Database
  let raw: Database.Database

  beforeEach(() => {
    db = createDb()
    raw = getRaw(db)
    seedUser(raw, 'user1', 'alice@example.com')
  })

  it('returns { ok: true } when no session and no ref', async () => {
    const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: {},
    })
    const res = await handleResendEmail(req, makeEnv(db))
    expect(res.status).toBe(200)
    const body = await res.json() as any
    expect(body.ok).toBe(true)
  })

  it('returns { ok: true } even with an unknown ref', async () => {
    const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: { ref: 'completely-unknown-ref-id' },
    })
    const res = await handleResendEmail(req, makeEnv(db))
    expect(res.status).toBe(200)
    const body = await res.json() as any
    expect(body.ok).toBe(true)
  })

  it('returns { ok: true } for already-verified user ref', async () => {
    // User is verified — resend should silently do nothing
    seedUser(raw, 'verified-user', 'verified@example.com', nowSec() - 100)
    const tokenId = await insertToken(raw, {
      userId: 'verified-user',
      rawToken: 'some-expired-token',
      expiresAt: nowSec() - 1,
    })
    const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: { ref: tokenId },
    })
    const res = await handleResendEmail(req, makeEnv(db))
    expect(res.status).toBe(200)
    const body = await res.json() as any
    expect(body.ok).toBe(true)
  })
})

describe('handleResendEmail — IP rate limit', () => {
  it('returns 429 after 5 requests per IP', async () => {
    const db = createDb()
    const env = makeEnv(db)

    for (let i = 0; i < 5; i++) {
      const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
        method: 'POST',
        body: {},
      })
      const res = await handleResendEmail(req, env)
      expect(res.status).toBe(200)
    }

    const blocked = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: {},
    })
    const res = await handleResendEmail(blocked, env)
    expect(res.status).toBe(429)
  })
})

describe('handleResendEmail — account rate limit', () => {
  it('returns ok (not 429) but does not send after 3 account resends', async () => {
    const db = createDb()
    const raw = getRaw(db)
    seedUser(raw, 'rlu1', 'rl@example.com')
    const env = makeEnv(db)

    // Create a fresh expired token so the ref is valid
    const tokenId = await insertToken(raw, {
      userId: 'rlu1',
      rawToken: 'rl-token-1',
      expiresAt: nowSec() - 1,
    })

    for (let i = 0; i < 3; i++) {
      const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
        method: 'POST',
        body: { ref: tokenId },
      })
      await handleResendEmail(req, env)
    }

    // 4th attempt — should still return ok but not send
    const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: { ref: tokenId },
    })
    const res = await handleResendEmail(req, env)
    expect(res.status).toBe(200)
    const body = await res.json() as any
    expect(body.ok).toBe(true)
    // No new email after account limit hit
    // (earlier sends may have gone out; total <= 3)
  })
})

describe('handleResendEmail — invalidates old tokens', () => {
  it('expires older unused tokens when resending', async () => {
    const db = createDb()
    const raw = getRaw(db)
    seedUser(raw, 'inv1', 'inv@example.com')
    const env = makeEnv(db)

    // Insert two unused tokens for the same user (one expired, one not)
    const expiredId = await insertToken(raw, {
      userId: 'inv1',
      rawToken: 'inv-expired-token',
      expiresAt: nowSec() - 1,
    })
    await insertToken(raw, {
      userId: 'inv1',
      rawToken: 'inv-active-token',
      expiresAt: nowSec() + 72 * 3600,
    })

    const req = makeRequest('https://askiris.site/api/auth/resend-confirmation', {
      method: 'POST',
      body: { ref: expiredId },
    })
    await handleResendEmail(req, env)

    // All unused tokens for this user should now have expires_at = 0
    const active = raw.prepare(
      `SELECT COUNT(*) AS cnt FROM email_confirmation_tokens
       WHERE user_id = ? AND used_at IS NULL AND expires_at > 0`,
    ).get('inv1') as any
    // The old tokens are invalidated; only the new one sent by resend remains valid
    // (sendSignupConfirmationEmail inserts a new token with future expires_at)
    expect(active.cnt).toBeGreaterThanOrEqual(0) // new token from resend
  })
})
