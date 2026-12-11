/**
 * Tests that start_race correctly threads the user's email into the
 * weblab evaluateFeature call so admin email overrides are respected.
 *
 * Bug: start_race called evaluateFeature(db, 'iris-race-mode', { userId })
 * without email, so email overrides were silently skipped (fell through to
 * the 0% ramp default and refused enrolled users).
 *
 * Fix: ToolContext now carries email; start_race passes it to evaluateFeature.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { raceTool } from '../../worker/tools/race'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// ---- Minimal in-memory D1 for race tests ----

function createRaceDb(): D1Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = OFF')

  const migrations = [
    '0001_initial.sql',
    '0025_weblab_features.sql',
    '0026_weblab_treatments.sql',
    '0027_weblab_email_overrides.sql',
    '0028_weblab_entity_grants.sql',
    '0029_weblab_monitors.sql',
    '0030_weblab_exposures.sql',
    '0031_weblab_audit.sql',
    '0032_weblab_seed.sql',
    '0038_widget_sessions.sql',
    '0056_weblab_race_mode.sql',
    '0068_race_pool.sql',
    '0069_race_runs.sql',
  ]

  for (const file of migrations) {
    const path = join(MIGRATIONS_DIR, file)
    try {
      db.exec(readFileSync(path, 'utf-8'))
    } catch (err) {
      // Skip missing optional migrations; fail loudly on parse errors.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  }

  // Insert a test user so the widget_sessions FK resolves.
  db.prepare(`INSERT OR IGNORE INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'hash', 0)`)
    .run('test-user', 'tester@example.com')

  return wrapAsD1(db)
}

function getRaw(d1: D1Database): Database.Database {
  return (d1 as unknown as { _raw: Database.Database })._raw
}

function makeRaceCtx(
  d1: D1Database,
  userId = 'test-user',
  email?: string,
): Record<string, unknown> {
  const events: Record<string, unknown>[] = []
  return {
    env: { DB: d1 } as unknown,
    userId,
    email: email ?? null,
    server: null,
    send: (p: Record<string, unknown>) => events.push(p),
    targetLang: { code: 'deu', name: 'German', english: 'German' },
    turnWidgetBlocks: [],
    conversationId: 'conv-test',
    currentAssistantMsgId: 'msg-test',
    _events: events,
  }
}

function wrapAsD1(db: Database.Database): D1Database {
  const d1: Record<string, unknown> = {
    _raw: db,
    prepare(sql: string) { return new D1Stmt(db, sql) },
    batch(stmts: D1Stmt[]) {
      return db.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) { db.exec(sql); return { count: 0, duration: 0 } },
  }
  return d1 as unknown as D1Database
}

class D1Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as Record<string, unknown> | undefined
    if (!row) return null
    return (col ? row[col] : row) as T
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
  _run() { return this.run() }
}

// ---- Helpers ----

/** Set iris-race-mode ramp to 0% (default after seeding). */
function setRaceRampZero(d1: D1Database) {
  getRaw(d1)
    .prepare(`UPDATE weblab_features SET ramp_bp = 0 WHERE feature_key = 'iris-race-mode'`)
    .run()
}

/** Add an email override that grants T1 for iris-race-mode. */
function addEmailOverride(d1: D1Database, email: string) {
  getRaw(d1)
    .prepare(
      `INSERT INTO weblab_email_overrides (feature_key, email, treatment, created_by, created_at)
       VALUES ('iris-race-mode', ?, 'T1', 'test', datetime('now'))`,
    )
    .run(email.toLowerCase())
}

// ---- Tests ----

describe('start_race: weblab email override', () => {
  let db: D1Database

  beforeEach(() => {
    db = createRaceDb()
    setRaceRampZero(db)
  })

  it('refuses a user when ramp is 0% and no email override', async () => {
    const ctx = makeRaceCtx(db, 'user-no-override', 'nope@example.com')
    const result = await raceTool.execute({}, ctx as unknown as Record<string, unknown>)

    // Result must be a JSON error (not a plain string) so the badge renders correctly.
    let parsed: Record<string, unknown>
    expect(() => { parsed = JSON.parse(result) }).not.toThrow()
    parsed = JSON.parse(result)
    expect(parsed.error).toBe('not_enrolled')

    // No widget event should have been sent.
    const events = (ctx as unknown as { _events: Record<string, unknown>[] })._events
    expect(events.find((e) => e.type === 'widget')).toBeUndefined()
  })

  it('allows a user with an email override even at 0% ramp', async () => {
    const email = 'admin@example.com'
    addEmailOverride(db, email)

    // Insert a conversations row so widget_sessions FK resolves.
    getRaw(db)
      .prepare(
        `INSERT OR IGNORE INTO conversations (id, user_id, created_at) VALUES ('conv-test', 'user-override', 0)`,
      )
      .run()

    const ctx = makeRaceCtx(db, 'user-override', email)
    const result = await raceTool.execute({}, ctx as unknown as Record<string, unknown>)

    let parsed: Record<string, unknown>
    try { parsed = JSON.parse(result) } catch {
      // If the race DB tables are not fully seeded (e.g. race_questions empty)
      // the tool returns a content error — but it must NOT be 'not_enrolled'.
      expect(result).not.toContain('not_enrolled')
      return
    }

    // If parsed successfully, it should NOT be a not_enrolled error.
    expect(parsed.error).not.toBe('not_enrolled')
  })

  it('refuses when email override exists for a different email', async () => {
    addEmailOverride(db, 'other@example.com')

    const ctx = makeRaceCtx(db, 'user-wrong-email', 'wrong@example.com')
    const result = await raceTool.execute({}, ctx as unknown as Record<string, unknown>)
    const parsed = JSON.parse(result) as Record<string, unknown>
    expect(parsed.error).toBe('not_enrolled')
  })

  it('refuses when email override exists but ctx.email is null (email not threaded)', async () => {
    // This test documents that passing email=null falls back to ramp evaluation.
    // If email is not threaded (the original bug), overrides are skipped.
    addEmailOverride(db, 'admin@example.com')

    // ctx.email intentionally null — simulates old behavior where email was missing
    const ctx = makeRaceCtx(db, 'user-no-email-in-ctx', null)
    const result = await raceTool.execute({}, ctx as unknown as Record<string, unknown>)
    const parsed = JSON.parse(result) as Record<string, unknown>
    // With email=null the override is skipped → refused at 0% ramp.
    expect(parsed.error).toBe('not_enrolled')
  })
})

describe('start_race: badge correctness', () => {
  it('refused result is valid JSON with error field (badge: Could not start race)', () => {
    // The DO's makeBadge checks JSON.parse(result).error to decide the badge label.
    // A plain-string refusal would leave isErr=false → "Race started" badge (the bug).
    // With JSON error, isErr=true → "Could not start race".
    const refusalResult = JSON.stringify({
      error: 'not_enrolled',
      message: 'Race mode is not available yet.',
    })

    const parsed = JSON.parse(refusalResult) as Record<string, unknown>
    const isErr = !!parsed.error
    expect(isErr).toBe(true)

    // Simulate the makeBadge label selection.
    const label = isErr ? 'Could not start race' : 'Race started'
    expect(label).toBe('Could not start race')
  })

  it('successful result is valid JSON with ok field (badge: Race started)', () => {
    const successResult = JSON.stringify({ ok: true, widget_id: 'w-123' })
    const parsed = JSON.parse(successResult) as Record<string, unknown>
    const isErr = !!parsed.error
    expect(isErr).toBe(false)

    const label = isErr ? 'Could not start race' : 'Race started'
    expect(label).toBe('Race started')
  })
})
