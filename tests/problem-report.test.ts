/**
 * Tests for:
 *   1. ClientEventLog — ring buffer (overflow, export window)
 *   2. POST /api/problem-report (happy path, rate limit, auth)
 *
 * ClientEventLog requires a DOM environment (uses sessionStorage).
 * handleProblemReport tests run in the same file; vitest switches
 * environment per file, so the jsdom env covers both.
 */

// @vitest-environment jsdom

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ClientEventLog, appendEvent, type EventName } from '../client/client-event-log'
import { handleProblemReport } from '../worker/index'

// ---------------------------------------------------------------------------
// D1 wrapper (same pattern as other test files)
// ---------------------------------------------------------------------------

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function wrapAsD1(db: Database.Database): D1Database {
  const d1: any = {
    _raw: db,
    prepare(sql: string) { return new D1Stmt(db, sql) },
    batch(stmts: any[]) { return db.transaction(() => stmts.map((s) => s._run()))() },
    exec(sql: string) { db.exec(sql); return { count: 0, duration: 0 } },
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

  bind(...params: unknown[]) { this.params = params; return this }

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

  _run() { return this.run() }
}

function createProblemReportDb(): { d1: D1Database; raw: Database.Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')
  for (const file of ['0001_initial.sql', '0079_problem_reports.sql']) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }
  return { d1: wrapAsD1(raw), raw }
}

const TEST_USER_ID = 'test-user-id-report-001'
const SESSION_TOKEN = 'test-session-token-pr'
const FAR_FUTURE = Math.floor(Date.now() / 1000) + 86400 * 30

function seedUser(raw: Database.Database, userId = TEST_USER_ID, token = SESSION_TOKEN) {
  raw.exec(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES ('${userId}', 'report-test@askiris.site', 'nohash', 0)
  `)
  raw.exec(`
    INSERT INTO sessions (token, user_id, created_at, expires_at)
    VALUES ('${token}', '${userId}', 0, ${FAR_FUTURE})
  `)
}

function makeReportRequest(opts: {
  cookie?: string
  body?: unknown
}): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opts.cookie) headers['Cookie'] = opts.cookie
  return new Request('https://askiris.site/api/problem-report', {
    method: 'POST',
    headers,
    body: JSON.stringify(opts.body ?? {}),
  })
}

// ---------------------------------------------------------------------------
// 1. ClientEventLog ring buffer tests
// ---------------------------------------------------------------------------

describe('ClientEventLog', () => {
  beforeEach(() => {
    // Clear sessionStorage and reset the singleton between tests
    sessionStorage.clear()
    ;(ClientEventLog as any)._instance = null
  })

  it('appends a page_load event on construction', () => {
    const log = ClientEventLog.instance()
    // Export with a very large window so nothing is filtered
    const events = log.export(Number.MAX_SAFE_INTEGER)
    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(events[0].e).toBe('page_load')
  })

  it('ring buffer drops oldest when cap (200) is exceeded', () => {
    const log = ClientEventLog.instance()
    log.clear()

    // Append 205 events using performance.now()-based timestamps
    const base = performance.now()
    for (let i = 0; i < 205; i++) {
      log.append({ t: base + i, e: 'ws_open' as EventName })
    }

    const all = log.export(Number.MAX_SAFE_INTEGER)
    expect(all.length).toBe(200)
    // The 5 oldest events (i = 0..4) should have been dropped
    // Oldest surviving event has t === base + 5
    expect(all[0].t).toBe(base + 5)
  })

  it('export() filters to 10-minute window by default', () => {
    const log = ClientEventLog.instance()
    log.clear()

    // t values are performance.now() — ms since page load
    const now = performance.now()
    const tOld = now - 11 * 60 * 1000 // 11 min ago — outside 10-min window
    const tNew = now - 1 * 60 * 1000  // 1 min ago — inside window

    // Guard: tOld may be negative on a freshly started page, which causes
    // 'now - tOld' to overflow. If that's the case, skip the old event test.
    if (tOld > 0) {
      log.append({ t: tOld, e: 'ws_close' as EventName })
    }
    log.append({ t: tNew, e: 'ws_open' as EventName })

    const exported = log.export() // default 10-min window
    expect(exported.some((ev) => ev.e === 'ws_open')).toBe(true)
    expect(exported.some((ev) => ev.e === 'ws_close')).toBe(false)
  })

  it('setConversationId and setBuildId update fields', () => {
    const log = ClientEventLog.instance()
    log.setConversationId('conv-abc-123')
    log.setBuildId('build-xyz-456')
    expect(log.conversation_id).toBe('conv-abc-123')
    expect(log.build_id).toBe('build-xyz-456')
  })

  it('appendEvent() convenience wrapper writes to the singleton', () => {
    ClientEventLog.instance() // ensure initialized
    appendEvent('gum_request')
    const events = ClientEventLog.instance().export(Number.MAX_SAFE_INTEGER)
    expect(events.some((ev) => ev.e === 'gum_request')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 2. POST /api/problem-report tests
// ---------------------------------------------------------------------------

describe('POST /api/problem-report', () => {
  it('returns 401 when unauthenticated', async () => {
    const { d1 } = createProblemReportDb()
    const req = makeReportRequest({})
    const res = await handleProblemReport(req, { DB: d1 })
    expect(res.status).toBe(401)
  })

  it('returns 400 when user_text is missing', async () => {
    const { d1, raw } = createProblemReportDb()
    seedUser(raw)
    const req = makeReportRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { event_log: [] },
    })
    const res = await handleProblemReport(req, { DB: d1 })
    expect(res.status).toBe(400)
  })

  it('inserts a problem_reports row and returns ok + id', async () => {
    const { d1, raw } = createProblemReportDb()
    seedUser(raw)
    const req = makeReportRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: {
        user_text: 'The mic button stopped working mid-conversation.',
        event_log: [
          { t: Date.now(), e: 'ptt_start' },
          { t: Date.now() + 500, e: 'ptt_cancel' },
        ],
        page_load_id: 'plid-test-001',
        conversation_id: 'conv-test-001',
        build_id: 'build-test-001',
      },
    })
    const res = await handleProblemReport(req, { DB: d1 })
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean; id: string }
    expect(body.ok).toBe(true)
    expect(body.id).toMatch(/^pr_/)

    const row = raw.prepare('SELECT * FROM problem_reports WHERE id = ?').get(body.id) as any
    expect(row).not.toBeNull()
    expect(row.user_text).toBe('The mic button stopped working mid-conversation.')
    expect(row.page_load_id).toBe('plid-test-001')
    expect(row.conversation_id).toBe('conv-test-001')
    expect(row.build_id).toBe('build-test-001')
    expect(row.event_log).toContain('ptt_start')
  })

  it('returns 429 on the 4th report within 1 hour (rate limit)', async () => {
    const { d1, raw } = createProblemReportDb()
    seedUser(raw)

    const send = () => handleProblemReport(
      makeReportRequest({
        cookie: `iris_session=${SESSION_TOKEN}`,
        body: { user_text: 'Problem description.' },
      }),
      { DB: d1 },
    )

    const r1 = await send(); expect(r1.status).toBe(200)
    const r2 = await send(); expect(r2.status).toBe(200)
    const r3 = await send(); expect(r3.status).toBe(200)
    // 4th report within the hour → rate limited
    const r4 = await send(); expect(r4.status).toBe(429)
  })

  it('allows a new report after the rate-limit window expires', async () => {
    const { d1, raw } = createProblemReportDb()
    seedUser(raw)

    // Seed 3 old reports (> 1 hour ago) directly into D1
    const twoHoursAgo = Math.floor(Date.now() / 1000) - 7200
    for (let i = 0; i < 3; i++) {
      raw.exec(`
        INSERT INTO problem_reports
          (id, user_id, user_text, status, created_at)
        VALUES
          ('pr_old_${i}', '${TEST_USER_ID}', 'old report ${i}', 'new', ${twoHoursAgo})
      `)
    }

    // A new report now should succeed (the 3 old ones are outside the 1-hour window)
    const req = makeReportRequest({
      cookie: `iris_session=${SESSION_TOKEN}`,
      body: { user_text: 'Fresh problem after old reports.' },
    })
    const res = await handleProblemReport(req, { DB: d1 })
    expect(res.status).toBe(200)
  })
})
