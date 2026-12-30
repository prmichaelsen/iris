/**
 * Tests for POST /api/menu-feedback (handleMenuFeedback).
 *
 * Covers:
 *   - 401 when unauthenticated
 *   - 400 when text is empty (menu kind)
 *   - 400 when text is whitespace-only (menu kind)
 *   - 400 when text is too long (>4000 chars)
 *   - 200 + row inserted for valid "other" kind (Send feedback)
 *   - 200 + row inserted for valid "bug" kind (Report a problem), with
 *     site_version, user_agent, client_ts
 *   - Row has source='menu', conversation_id IS NULL
 *   - 429 when rate limit exceeded (5 menu submissions per 10 min)
 *   - 200 when crash with empty text (crash kind does not require text)
 *   - 200 + crash row inserted with crash_error, crash_stack, crash_route
 *   - Crash rate limit is 10 per 10 min (separate from menu limit)
 */

import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { handleMenuFeedback } from '../worker/index'

// ---------------------------------------------------------------------------
// Minimal in-memory D1 backed by better-sqlite3
// ---------------------------------------------------------------------------

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function wrapAsD1(db: Database.Database): D1Database {
  const d1: any = {
    _raw: db,
    prepare(sql: string) {
      return new D1Stmt(db, sql)
    },
    batch(stmts: any[]) {
      return db.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) {
      db.exec(sql)
      return { count: 0, duration: 0 }
    },
  }
  return d1 as D1Database
}

class D1Stmt {
  private db: Database.Database
  private sql: string
  private params: unknown[] = []

  constructor(db: Database.Database, sql: string) {
    this.db = db
    this.sql = sql
  }

  bind(...params: unknown[]) {
    this.params = params
    return this
  }

  async first<T = unknown>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.params as any)) as any
    if (!row) return null
    if (col) return row[col]
    return row as T
  }

  async all<T = unknown>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...(this.params as any)) as T[] }
  }

  async run() {
    const info = this.db.prepare(this.sql).run(...(this.params as any))
    return { success: true, meta: { changes: info.changes } }
  }

  _run() {
    return this.run()
  }
}

const MIGRATIONS = [
  '0001_initial.sql',
  '0063_feedback.sql',
  '0064_feedback_digested_at.sql',
  '0065_feedback_menu.sql',
  '0074_feedback_crash.sql',
]

function createDb(): { d1: D1Database; raw: Database.Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  for (const file of MIGRATIONS) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  return { d1: wrapAsD1(raw), raw }
}

// The handler hands the alert email to ctx.waitUntil; with no
// ADMIN_ALERT_EMAIL in env the alert returns without sending.
const CTX = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext

const USER_ID = 'test-user-id-abc'
const SESSION_TOKEN = 'test-session-abc123'
const FAR_FUTURE = Math.floor(Date.now() / 1000) + 86400 * 30

function seedUser(raw: Database.Database) {
  raw.exec(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES ('${USER_ID}', 'test@askiris.chat', 'nohash', 0)
  `)
  raw.exec(`
    INSERT INTO sessions (token, user_id, created_at, expires_at)
    VALUES ('${SESSION_TOKEN}', '${USER_ID}', 0, ${FAR_FUTURE})
  `)
}

function makeRequest(opts: {
  cookie?: string
  body?: unknown
}): Request {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (opts.cookie) headers['Cookie'] = opts.cookie
  return new Request('https://askiris.chat/api/menu-feedback', {
    method: 'POST',
    headers,
    body: JSON.stringify(opts.body ?? {}),
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/menu-feedback', () => {
  it('returns 401 when unauthenticated', async () => {
    const { d1 } = createDb()
    const req = makeRequest({ body: { kind: 'other', text: 'hello' } })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(401)
  })

  it('returns 400 when text is empty string', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { kind: 'other', text: '' },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(400)
  })

  it('returns 400 when text is whitespace-only', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { kind: 'other', text: '   \n\t  ' },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(400)
  })

  it('returns 400 when text exceeds 4000 chars', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { kind: 'other', text: 'x'.repeat(4001) },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(400)
  })

  it('inserts row with correct kind and source for feedback (other)', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { kind: 'other', text: 'Love the app!' },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)

    const rows = raw.prepare('SELECT * FROM feedback').all() as any[]
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.kind).toBe('other')
    expect(row.source).toBe('menu')
    expect(row.user_id).toBe(USER_ID)
    expect(row.conversation_id).toBeNull()
    expect(row.user_quote).toBe('Love the app!')
  })

  it('inserts row with site_version, user_agent for bug kind', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: {
        kind: 'bug',
        text: 'The mic button does not work.',
        site_version: '1.2.3',
        user_agent: 'Mozilla/5.0 Test',
        client_ts: Date.now(),
      },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(200)

    const rows = raw.prepare('SELECT * FROM feedback').all() as any[]
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.kind).toBe('bug')
    expect(row.source).toBe('menu')
    expect(row.conversation_id).toBeNull()
    expect(row.site_version).toBe('1.2.3')
    expect(row.user_agent).toBe('Mozilla/5.0 Test')
    expect(typeof row.client_ts).toBe('number')
  })

  it('returns 429 when rate limit exceeded (6th request within 10 min)', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const cookie = `iris_session=${SESSION_TOKEN}`

    // Send 5 (should all succeed)
    for (let i = 0; i < 5; i++) {
      const req = makeRequest({
        cookie,
        body: { kind: 'other', text: `Feedback number ${i + 1}` },
      })
      const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
      expect(res.status).toBe(200)
    }

    // 6th should be rate-limited
    const req = makeRequest({
      cookie,
      body: { kind: 'other', text: 'One more' },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(429)
  })

  // --- crash kind ---

  it('accepts crash with empty text (no user note required)', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: {
        kind: 'crash',
        text: '',
        crash_error: 'undefined is not an object',
        crash_route: '/chat',
      },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(200)

    const rows = raw.prepare('SELECT * FROM feedback').all() as any[]
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe('crash')
    expect(rows[0].source).toBe('crash')
    expect(rows[0].user_quote).toBeNull()
    expect(rows[0].crash_error).toBe('undefined is not an object')
    expect(rows[0].crash_route).toBe('/chat')
  })

  it('stores crash_error, crash_stack, crash_route, crash_data', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: {
        kind: 'crash',
        text: 'I was using the quiz',
        crash_error: 'Cannot read properties of undefined',
        crash_stack: 'at QuizFullScreen (QuizFullScreen.tsx:42)',
        crash_route: '/quiz',
        crash_data: JSON.stringify({ buildVersion: 'abc123', url: 'https://askiris.chat' }),
        site_version: '2.0.0',
        user_agent: 'Mozilla/5.0 Test',
        client_ts: Date.now(),
      },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(200)

    const rows = raw.prepare('SELECT * FROM feedback').all() as any[]
    expect(rows).toHaveLength(1)
    const row = rows[0] as Record<string, unknown>
    expect(row.kind).toBe('crash')
    expect(row.source).toBe('crash')
    expect(row.user_quote).toBe('I was using the quiz')
    expect(row.crash_error).toBe('Cannot read properties of undefined')
    expect(row.crash_stack).toBe('at QuizFullScreen (QuizFullScreen.tsx:42)')
    expect(row.crash_route).toBe('/quiz')
    expect(typeof row.crash_data).toBe('string')
    expect(row.site_version).toBe('2.0.0')
  })

  it('crash has separate rate limit (10/10min, not shared with menu)', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const cookie = `iris_session=${SESSION_TOKEN}`

    // Send 5 menu submissions (hits menu limit)
    for (let i = 0; i < 5; i++) {
      const req = makeRequest({
        cookie,
        body: { kind: 'other', text: `Menu feedback ${i + 1}` },
      })
      const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
      expect(res.status).toBe(200)
    }

    // Crash submission should still succeed (separate bucket)
    const crashReq = makeRequest({
      cookie,
      body: { kind: 'crash', text: '', crash_error: 'test crash' },
    })
    const crashRes = await handleMenuFeedback(crashReq, { DB: d1 }, CTX)
    expect(crashRes.status).toBe(200)
  })

  it('crash returns 429 after 10 crash submissions within 10 min', async () => {
    const { d1, raw } = createDb()
    seedUser(raw)
    const cookie = `iris_session=${SESSION_TOKEN}`

    // Send 10 crash reports (should all succeed)
    for (let i = 0; i < 10; i++) {
      const req = makeRequest({
        cookie,
        body: { kind: 'crash', text: '', crash_error: `crash ${i + 1}` },
      })
      const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
      expect(res.status).toBe(200)
    }

    // 11th should be rate-limited
    const req = makeRequest({
      cookie,
      body: { kind: 'crash', text: '', crash_error: 'one more crash' },
    })
    const res = await handleMenuFeedback(req, { DB: d1 }, CTX)
    expect(res.status).toBe(429)
  })
})
