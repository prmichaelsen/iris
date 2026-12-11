/**
 * Tests for the Help page feature:
 *   1. handleHelp — weblab-based entry filtering (401, null key, keyed on/off)
 *   2. matchesQuery — word-prefix search logic
 *
 * Tests run against an in-memory SQLite DB (better-sqlite3) with the
 * migrations that create users, sessions, and help_entries.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { handleHelp } from '../worker/help'
import { matchesQuery } from '../client/HelpPage'
import type { HelpEntry } from '../worker/help'

// ---------------------------------------------------------------------------
// D1 wrapper (same pattern as helpers/d1-mock.ts)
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
  constructor(private db: Database.Database, private sql: string, private params: any[] = []) {}
  bind(...params: any[]) { this.params = params; return this }
  async first<T = any>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as any
    if (!row) return null
    return col ? row[col] : row as T
  }
  async all<T = any>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
  _run() { return this.run() }
}

function createHelpDb(): { d1: D1Database; raw: Database.Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')
  for (const file of ['0001_initial.sql', '0083_help_entries.sql']) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }
  return { d1: wrapAsD1(raw), raw }
}

const TEST_USER_ID = 'help-test-user-001'
const SESSION_TOKEN = 'help-test-session-token'

function seedTestUser(raw: Database.Database): void {
  raw.exec(`
    INSERT INTO users (id, email, password_hash, created_at)
    VALUES ('${TEST_USER_ID}', 'help@test.com', 'hash', 0)
  `)
  const expiresAt = Math.floor(Date.now() / 1000) + 86400 * 30
  raw.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, created_at)
     VALUES (?, ?, ?, 0)`,
  ).run(SESSION_TOKEN, TEST_USER_ID, expiresAt)
}

function makeRequest(authenticated = true): Request {
  const headers: Record<string, string> = {}
  if (authenticated) {
    headers['Cookie'] = `iris_session=${SESSION_TOKEN}`
  }
  return new Request('https://askiris.site/api/help', { headers })
}

// Mock evaluateFeature so we can control weblab results without DB setup
vi.mock('../worker/weblab', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../worker/weblab')>()
  return {
    ...actual,
    evaluateFeature: vi.fn(),
  }
})

// ---------------------------------------------------------------------------
// Tests: handleHelp — weblab filtering
// ---------------------------------------------------------------------------

describe('handleHelp — weblab filtering', () => {
  let d1: D1Database
  let raw: Database.Database
  let evaluateFeature: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    ;({ d1, raw } = createHelpDb())
    seedTestUser(raw)
    const weblab = await import('../worker/weblab')
    evaluateFeature = weblab.evaluateFeature as ReturnType<typeof vi.fn>
    evaluateFeature.mockReset()
  })

  it('returns 401 when not authenticated', async () => {
    const env = { DB: d1 } as any
    const res = await handleHelp(makeRequest(false), env)
    expect(res.status).toBe(401)
  })

  it('returns all entries with null weblab_key (everyone)', async () => {
    // Seed one ungated entry alongside the seeded data
    raw.prepare(`
      INSERT INTO help_entries
        (slug, category, title, description, body, sort_order, action_type)
      VALUES ('test-no-gate', 'Talking with Iris', 'Test entry', 'desc', 'body', 999, 'none')
    `).run()

    // evaluateFeature should not be called for null-key entries
    evaluateFeature.mockResolvedValue({ treatment: null })

    const env = { DB: d1 } as any
    const res = await handleHelp(makeRequest(), env)
    expect(res.status).toBe(200)
    const { entries } = await res.json() as { entries: HelpEntry[] }

    // All seeded entries in 0083 have no weblab_key (or null for most)
    // Our extra entry must be present
    expect(entries.some((e) => e.slug === 'test-no-gate')).toBe(true)
  })

  it('includes gated entry when feature is ON', async () => {
    // Seed a gated entry
    raw.prepare(`
      INSERT INTO help_entries
        (slug, category, title, description, body, sort_order, action_type, weblab_key)
      VALUES ('gated-on', 'Practice', 'Gated feature', 'desc', 'body', 998, 'start', 'my-feature')
    `).run()

    evaluateFeature.mockImplementation((_db: any, key: string) => {
      if (key === 'my-feature') return Promise.resolve({ treatment: 'control' })
      return Promise.resolve({ treatment: null })
    })

    const env = { DB: d1 } as any
    const res = await handleHelp(makeRequest(), env)
    const { entries } = await res.json() as { entries: HelpEntry[] }
    expect(entries.some((e) => e.slug === 'gated-on')).toBe(true)
  })

  it('excludes gated entry when feature is OFF', async () => {
    raw.prepare(`
      INSERT INTO help_entries
        (slug, category, title, description, body, sort_order, action_type, weblab_key)
      VALUES ('gated-off', 'Practice', 'Hidden feature', 'desc', 'body', 997, 'start', 'off-feature')
    `).run()

    evaluateFeature.mockImplementation((_db: any, key: string) => {
      if (key === 'off-feature') return Promise.resolve({ treatment: null })
      return Promise.resolve({ treatment: null })
    })

    const env = { DB: d1 } as any
    const res = await handleHelp(makeRequest(), env)
    const { entries } = await res.json() as { entries: HelpEntry[] }
    expect(entries.some((e) => e.slug === 'gated-off')).toBe(false)
  })

  it('evaluates each unique weblab_key exactly once', async () => {
    raw.prepare(`
      INSERT INTO help_entries
        (slug, category, title, description, body, sort_order, action_type, weblab_key)
      VALUES
        ('dup-1', 'Practice', 'dup 1', 'd', 'b', 990, 'none', 'shared-key'),
        ('dup-2', 'Practice', 'dup 2', 'd', 'b', 991, 'none', 'shared-key')
    `).run()

    evaluateFeature.mockResolvedValue({ treatment: 'control' })

    const env = { DB: d1 } as any
    await handleHelp(makeRequest(), env)

    // shared-key should be evaluated exactly once
    const callsForKey = evaluateFeature.mock.calls.filter((c: any[]) => c[1] === 'shared-key')
    expect(callsForKey.length).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Tests: matchesQuery — word-prefix search
// ---------------------------------------------------------------------------

function makeEntry(overrides: Partial<HelpEntry> = {}): HelpEntry {
  return {
    slug: 'test', category: 'Practice', title: 'Hold to talk',
    description: 'Press the button to speak', body: 'Full body text',
    keywords: null, sort_order: 0, action_type: 'none',
    action_label: null, action_target: null, weblab_key: null,
    ...overrides,
  }
}

describe('matchesQuery — word-prefix search', () => {
  it('empty query matches everything', () => {
    expect(matchesQuery(makeEntry(), '')).toBe(true)
  })

  it('matches on exact word in title', () => {
    expect(matchesQuery(makeEntry({ title: 'Hold to talk' }), 'hold')).toBe(true)
  })

  it('matches word prefix in title', () => {
    expect(matchesQuery(makeEntry({ title: 'Pronunciation check' }), 'pronun')).toBe(true)
  })

  it('does NOT match mid-word substring', () => {
    // 'old' is not a prefix of 'hold'
    expect(matchesQuery(makeEntry({ title: 'Hold to talk' }), 'old')).toBe(false)
  })

  it('all query words must match (AND logic)', () => {
    const entry = makeEntry({ title: 'Hold to talk', description: 'Press button' })
    expect(matchesQuery(entry, 'hold press')).toBe(true)
    expect(matchesQuery(entry, 'hold missing')).toBe(false)
  })

  it('searches across description field', () => {
    expect(matchesQuery(makeEntry({ description: 'Press the microphone' }), 'micro')).toBe(true)
  })

  it('searches across keywords field', () => {
    expect(matchesQuery(makeEntry({ keywords: 'quiz flashcard vocab' }), 'flash')).toBe(true)
  })

  it('is case-insensitive', () => {
    expect(matchesQuery(makeEntry({ title: 'Hold to Talk' }), 'HOLD')).toBe(true)
  })
})
