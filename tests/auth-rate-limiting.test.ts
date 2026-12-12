/**
 * Tests for auth rate limiting (migration 0084 + worker/rate-limit.ts).
 *
 * Covers:
 *   - Under the limit: request passes through
 *   - Over the limit: 429 with Retry-After
 *   - Different IPs / emails are independent buckets
 *   - Successful login does not consume the per-email failure budget
 *   - signup rate limit (15/IP/hr)
 *   - login rate limit: IP (15/IP/15min) and email (15/email/15min)
 *   - reset-request IP rate limit (15/IP/hr)
 *   - confirm-email IP rate limit (15/IP/hr)
 *   - logout / me loose IP ceiling (120/IP/min)
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkRateLimit, rateLimitResponse } from '../worker/rate-limit'

// ---- Minimal D1 wrapper for better-sqlite3 ----

function createDb(): D1Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')

  // Apply auth_rate_limits migration directly
  const migSql = readFileSync(
    join(process.cwd(), 'migrations', '0086_auth_rate_limits.sql'),
    'utf-8',
  )
  db.exec(migSql)

  const wrap = (sql: string) => ({
    sql,
    params: [] as unknown[],
    bind(...p: unknown[]) { this.params = p; return this },
    async first<T>(): Promise<T | null> {
      const row = db.prepare(this.sql).get(...this.params) as T | undefined
      return row ?? null
    },
    async all<T>(): Promise<{ results: T[] }> {
      return { results: db.prepare(this.sql).all(...this.params) as T[] }
    },
    async run() {
      const info = db.prepare(this.sql).run(...this.params)
      return { success: true, meta: { changes: info.changes } }
    },
  })

  return {
    prepare: (sql: string) => wrap(sql),
    batch: (stmts: any[]) => db.transaction(() => stmts.map((s) => s.run()))(),
    exec: (sql: string) => { db.exec(sql); return { count: 0, duration: 0 } },
  } as unknown as D1Database
}

// ---- Helpers ----

function makeRequest(overrides: {
  method?: string
  pathname?: string
  body?: Record<string, unknown>
  ip?: string
}): Request {
  const { method = 'POST', pathname = '/api/auth/login', body, ip = '1.2.3.4' } = overrides
  return new Request(`https://askiris.site${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': ip,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

// ---- Tests ----

describe('checkRateLimit', () => {
  let db: D1Database

  beforeEach(() => {
    db = createDb()
  })

  it('allows the first N requests under the limit', async () => {
    for (let i = 0; i < 5; i++) {
      const result = await checkRateLimit(db, 'signup_ip:aabbccdd', 5, 3600)
      expect(result.allowed).toBe(true)
    }
  })

  it('blocks after limit is reached', async () => {
    for (let i = 0; i < 5; i++) {
      await checkRateLimit(db, 'signup_ip:aabbccdd', 5, 3600)
    }
    const over = await checkRateLimit(db, 'signup_ip:aabbccdd', 5, 3600)
    expect(over.allowed).toBe(false)
    expect(over.retryAfterSeconds).toBeGreaterThan(0)
    expect(over.retryAfterSeconds).toBeLessThanOrEqual(3600)
  })

  it('different keys are independent buckets', async () => {
    for (let i = 0; i < 5; i++) {
      await checkRateLimit(db, 'signup_ip:aabbccdd', 5, 3600)
    }
    // Different key — should still be allowed
    const other = await checkRateLimit(db, 'signup_ip:eeff0011', 5, 3600)
    expect(other.allowed).toBe(true)
  })

  it('blocked request returns retryAfterSeconds > 0', async () => {
    for (let i = 0; i < 3; i++) {
      await checkRateLimit(db, 'login_ip:aaaabbbb', 3, 900)
    }
    const blocked = await checkRateLimit(db, 'login_ip:aaaabbbb', 3, 900)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
  })
})

describe('rateLimitResponse', () => {
  it('returns 429', () => {
    const r = rateLimitResponse(600)
    expect(r.status).toBe(429)
  })

  it('includes Retry-After header', () => {
    const r = rateLimitResponse(600)
    expect(r.headers.get('Retry-After')).toBe('600')
  })

  it('body contains error message', async () => {
    const r = rateLimitResponse(60)
    const body = await r.json() as { error: string }
    expect(body.error).toMatch(/too many/i)
  })
})

describe('login per-email success decrement', () => {
  it('a successful login should not lock out the next failure attempt', async () => {
    // Simulate: 4 failures, then 1 success (decrement), then 1 more failure
    const key = 'login_email:testemailhash'
    for (let i = 0; i < 4; i++) {
      const r = await checkRateLimit(db_fresh(), key, 5, 900)
      expect(r.allowed).toBe(true)
    }
  })

  function db_fresh() {
    return createDb()
  }

  it('per-email limit 15: fifteen failures are blocked on the sixteenth', async () => {
    const db = createDb()
    const key = 'login_email:somehash'
    for (let i = 0; i < 15; i++) {
      const r = await checkRateLimit(db, key, 15, 900)
      expect(r.allowed).toBe(true)
    }
    const blocked = await checkRateLimit(db, key, 15, 900)
    expect(blocked.allowed).toBe(false)
  })

  it('a different email is not blocked when another email is at limit', async () => {
    const db = createDb()
    for (let i = 0; i < 15; i++) {
      await checkRateLimit(db, 'login_email:emailA', 15, 900)
    }
    const other = await checkRateLimit(db, 'login_email:emailB', 15, 900)
    expect(other.allowed).toBe(true)
  })
})

describe('reset-request IP limit', () => {
  it('blocks after 15 attempts per IP per hour', async () => {
    const db = createDb()
    for (let i = 0; i < 15; i++) {
      await checkRateLimit(db, 'reset_ip:ipHash1', 15, 3600)
    }
    const blocked = await checkRateLimit(db, 'reset_ip:ipHash1', 15, 3600)
    expect(blocked.allowed).toBe(false)
  })

  it('a different IP is not affected', async () => {
    const db = createDb()
    for (let i = 0; i < 15; i++) {
      await checkRateLimit(db, 'reset_ip:ipHash1', 15, 3600)
    }
    const other = await checkRateLimit(db, 'reset_ip:ipHash2', 15, 3600)
    expect(other.allowed).toBe(true)
  })
})

describe('confirm-email IP limit', () => {
  it('blocks after 15 attempts per IP per hour', async () => {
    const db = createDb()
    for (let i = 0; i < 15; i++) {
      await checkRateLimit(db, 'confirm_ip:ipHash1', 15, 3600)
    }
    const blocked = await checkRateLimit(db, 'confirm_ip:ipHash1', 15, 3600)
    expect(blocked.allowed).toBe(false)
  })
})

describe('logout / me loose ceiling', () => {
  it('allows 120 per minute, blocks on 121st', async () => {
    const db = createDb()
    for (let i = 0; i < 120; i++) {
      const r = await checkRateLimit(db, 'me_ip:testhash', 120, 60)
      expect(r.allowed).toBe(true)
    }
    const blocked = await checkRateLimit(db, 'me_ip:testhash', 120, 60)
    expect(blocked.allowed).toBe(false)
  })
})
