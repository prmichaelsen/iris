/**
 * Tests for POST /api/client-log (handleClientLog).
 *
 * Covers:
 *   - Unauthenticated request returns 401 (not 500).
 *   - Instrumented user with valid session inserts rows into client_logs.
 *   - Non-instrumented user returns 200 silently (no rows inserted).
 *   - Bad JSON body returns 400.
 */

import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { handleClientLog } from '../worker/index'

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

function createClientLogDb(): { d1: D1Database; raw: Database.Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  // Apply only the migrations needed by handleClientLog
  for (const file of ['0001_initial.sql', '0055_client_logs.sql']) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  return { d1: wrapAsD1(raw), raw }
}

// One of the two allowed instrumented user IDs (from CLIENT_LOG_ALLOWED in index.ts)
const INSTRUMENTED_USER_ID = 'NSS9wakHfwMvHuFb'
const SESSION_TOKEN = 'test-session-token-abc123'
const FAR_FUTURE = Math.floor(Date.now() / 1000) + 86400 * 30

function seedInstrumentedUser(raw: Database.Database) {
  raw.exec(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES ('${INSTRUMENTED_USER_ID}', 'test@askiris.site', 'nohash', 0)
  `)
  raw.exec(`
    INSERT INTO sessions (token, user_id, created_at, expires_at)
    VALUES ('${SESSION_TOKEN}', '${INSTRUMENTED_USER_ID}', 0, ${FAR_FUTURE})
  `)
}

function seedOtherUser(raw: Database.Database) {
  raw.exec(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES ('other-user-id', 'other@askiris.site', 'nohash', 0)
  `)
  raw.exec(`
    INSERT INTO sessions (token, user_id, created_at, expires_at)
    VALUES ('other-session', 'other-user-id', 0, ${FAR_FUTURE})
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
  return new Request('https://askiris.site/api/client-log', {
    method: 'POST',
    headers,
    body: JSON.stringify(opts.body ?? {}),
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/client-log', () => {
  it('returns 401 when unauthenticated (not 500)', async () => {
    const { d1 } = createClientLogDb()
    const req = makeRequest({})
    const res = await handleClientLog(req, { DB: d1 })
    expect(res.status).toBe(401)
  })

  it('returns 200 and inserts rows for instrumented user', async () => {
    const { d1, raw } = createClientLogDb()
    seedInstrumentedUser(raw)

    const req = makeRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: {
        arm: 'T1',
        page_load_id: 'load-abc-123-xyz',
        events: [
          { ts: Date.now(), event: 'go_live_start', data: { attempt: 1 } },
          { ts: Date.now() + 100, event: 'go_live_ok' },
        ],
      },
    })

    const res = await handleClientLog(req, { DB: d1 })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)

    const rows = raw.prepare('SELECT arm, event FROM client_logs ORDER BY client_ts').all()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ arm: 'T1', event: 'go_live_start' })
    expect(rows[1]).toMatchObject({ arm: 'T1', event: 'go_live_ok' })
  })

  it('returns 200 silently for non-instrumented user (no rows inserted)', async () => {
    const { d1, raw } = createClientLogDb()
    seedOtherUser(raw)

    const req = makeRequest({
      cookie: 'iris_session=other-session',
      body: {
        arm: 'C',
        page_load_id: 'load-other-123',
        events: [{ ts: Date.now(), event: 'some_event' }],
      },
    })

    const res = await handleClientLog(req, { DB: d1 })
    expect(res.status).toBe(200)
    const rows = raw.prepare('SELECT * FROM client_logs').all()
    expect(rows).toHaveLength(0)
  })

  it('returns 400 for malformed JSON body', async () => {
    const { d1, raw } = createClientLogDb()
    seedInstrumentedUser(raw)

    const req = new Request('https://askiris.site/api/client-log', {
      method: 'POST',
      headers: {
        'Cookie': `iris_session=${SESSION_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: 'not-valid-json{{{',
    })

    const res = await handleClientLog(req, { DB: d1 })
    expect(res.status).toBe(400)
  })
})
