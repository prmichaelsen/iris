/**
 * Tests for getRollingStats — rolling median for billing time estimates.
 *
 * Key invariants:
 *   - Falls back to compile-time constants when fewer than 100 T1 turns.
 *   - Seconds median uses sum(wall + iris + user), not wall alone.
 *   - Seconds median offset uses n counted with the same `> 0` filter.
 *   - Credits median offset uses the unfiltered n.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getRollingStats } from '../../worker/billing'

// ---- Test DB setup ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function createBillingDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0001_initial.sql',          // users table
    '0017_billing.sql',          // turn_usage, credit_lots, credit_ledger
    '0059_turn_usage_cache_tokens.sql', // cache token columns
    '0060_turn_usage_timing.sql', // timing + treatment columns
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  raw
    .prepare(`INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)`)
    .run('user-1', 'a@test.com', 'hash', 1_000_000)

  return wrapAsD1(raw)
}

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
    },
  }
  return d1 as D1Database
}

class D1Stmt {
  private params: any[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: any[]) { this.params = p; return this }
  async first<T = any>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = any>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
  _run() { return this.run() }
}

// ---- Helpers ----

let idSeq = 0
function insertTurn(
  raw: Database.Database,
  opts: {
    treatment?: string
    createdAt?: number
    credits?: number
    wallSec?: number
    irisSec?: number
    userSec?: number
  } = {},
): void {
  // Default createdAt deferred to call-time so it uses the real clock
  const id = `turn-${++idSeq}`
  const realNow = Math.floor(Date.now() / 1000)
  raw
    .prepare(
      `INSERT INTO turn_usage
         (id, user_id, credits_charged, treatment,
          turn_wall_seconds, iris_speech_seconds, user_speech_seconds, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      'user-1',
      opts.credits   ?? 14,
      opts.treatment ?? 'T1',
      opts.wallSec   ?? 4,
      opts.irisSec   ?? 8,
      opts.userSec   ?? 2,
      opts.createdAt ?? (realNow - 10 * 86400), // default: 10 days ago (in window)
    )
}

// ---- Tests ----

let db: D1Database
let raw: Database.Database

beforeEach(() => {
  idSeq = 0
  db = createBillingDb()
  raw = (db as any)._raw as Database.Database
})

// getRollingStats uses nowSec() which returns the real wall-clock unix time.
// Test rows must use timestamps near the real clock; we compute inline in
// each test via Date.now() / insertTurn's default.

describe('getRollingStats — fallback', () => {
  it('returns fallback with sample_size=0 when no T1 turns exist', async () => {
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(true)
    expect(stats.sample_size).toBe(0)
  })

  it('returns fallback when fewer than 100 T1 turns are in window', async () => {
    for (let i = 0; i < 50; i++) insertTurn(raw)
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(true)
    expect(stats.sample_size).toBe(50)
  })

  it('ignores T1 turns outside the 30-day window', async () => {
    const realNow = Math.floor(Date.now() / 1000)
    // 100 old T1 turns outside window + 5 recent
    for (let i = 0; i < 100; i++) insertTurn(raw, { createdAt: realNow - 40 * 86400 })
    for (let i = 0; i < 5; i++) insertTurn(raw)
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(true)
    expect(stats.sample_size).toBe(5)
  })

  it('ignores non-T1 treatments', async () => {
    for (let i = 0; i < 100; i++) insertTurn(raw, { treatment: 'C' })
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(true)
    expect(stats.sample_size).toBe(0)
  })
})

describe('getRollingStats — real data: seconds use full per-turn duration', () => {
  it('seconds_per_exchange = median of (wall+iris+user), not wall alone', async () => {
    // Insert 100 T1 turns. Each has wall=4, iris=8, user=2 → sum=14.
    // A buggy impl (wall only) would return 4; correct impl returns 14.
    for (let i = 0; i < 100; i++) {
      insertTurn(raw, { wallSec: 4, irisSec: 8, userSec: 2, credits: 15 })
    }
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    expect(stats.seconds_per_exchange).toBe(14)  // 4+8+2
    expect(stats.credits_per_exchange).toBe(15)
  })

  it('median is correct with varied per-turn durations', async () => {
    // 100 turns: 60 at sum=10, 40 at sum=20.
    // mid = floor(100/2) = 50; position 50 (0-indexed) is within the
    // 60-row lower half → median = 10.
    for (let i = 0; i < 60; i++) {
      insertTurn(raw, { wallSec: 4, irisSec: 4, userSec: 2 })  // sum=10
    }
    for (let i = 0; i < 40; i++) {
      insertTurn(raw, { wallSec: 10, irisSec: 8, userSec: 2 }) // sum=20
    }
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    expect(stats.seconds_per_exchange).toBe(10)
  })
})

describe('getRollingStats — median offset fix (zero-timing rows)', () => {
  it('seconds median offset ignores rows where all timing is zero', async () => {
    // 50 rows with no timing (all zeros), 100 rows with sum=14.
    // The seconds count = 100 (filtered), midSec = 50, median = 14.
    // Buggy impl: n=150 (unfiltered), mid=75, would skip into 20-sum half.
    for (let i = 0; i < 50; i++) {
      insertTurn(raw, { wallSec: 0, irisSec: 0, userSec: 0 })
    }
    for (let i = 0; i < 100; i++) {
      insertTurn(raw, { wallSec: 4, irisSec: 8, userSec: 2 }) // sum=14
    }
    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    expect(stats.seconds_per_exchange).toBe(14)
    // All 150 T1 turns count toward sample_size (the unfiltered total)
    expect(stats.sample_size).toBe(150)
  })

  it('falls back for seconds but uses real data for credits when only credits pass sample', async () => {
    // 100 T1 turns with zero timing (migration-era rows) — credits real, seconds fallback
    for (let i = 0; i < 100; i++) {
      insertTurn(raw, { wallSec: 0, irisSec: 0, userSec: 0, credits: 20 })
    }
    const stats = await getRollingStats(db)
    // n_cred = 100 → not a full fallback; nSec = 0 → seconds fallback
    expect(stats.is_fallback).toBe(false)
    expect(stats.credits_per_exchange).toBe(20)
    expect(stats.seconds_per_exchange).toBe(15) // SECONDS_PER_EXCHANGE_FALLBACK
  })
})

// ---- Session-gap minutes tests ----
//
// These tests use nowOverride to fix the clock, making timestamps deterministic.
// The cutoff is nowOverride - 30*86400; all session turns are placed at
// nowOverride - 10*86400 + offset (well within the window).

function insertSessionTurn(
  raw: Database.Database,
  conversationId: string,
  createdAt: number,
  opts: { credits?: number } = {},
): void {
  const id = `sturn-${++idSeq}`
  raw
    .prepare(
      `INSERT INTO turn_usage
         (id, user_id, conversation_id, credits_charged, treatment,
          turn_wall_seconds, iris_speech_seconds, user_speech_seconds, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, 'user-1', conversationId, opts.credits ?? 10, 'T1', 0, 0, 0, createdAt)
}

describe('getRollingStats — session-gap minutes_per_1000_credits', () => {
  const NOW = 1_000_000_000
  const BASE = NOW - 10 * 86400 // 10 days before NOW, inside 30-day window

  it('returns fallback (50) with no sessions', async () => {
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(50)
    expect(stats.session_sample_size).toBe(0)
  })

  it('returns fallback (50) when no session has ≥5 turns', async () => {
    // 4-turn session — should be excluded from minutes calc
    for (let i = 0; i < 4; i++) {
      insertSessionTurn(raw, 'sess-short', BASE + i * 60)
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(50)
    expect(stats.session_sample_size).toBe(0)
  })

  it('computes minutes from a 5-turn session with 60s gaps', async () => {
    // 5 turns, 60s apart, 10 credits each
    // 4 gaps × 60s = 240s elapsed = 4 min
    // 50 total credits → 4 × 1000 / 50 = 80 min/1000 credits
    for (let i = 0; i < 5; i++) {
      insertSessionTurn(raw, 'sess-a', BASE + i * 60)
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(80)
    expect(stats.session_sample_size).toBe(1)
  })

  it('caps inter-turn gaps at 3 minutes', async () => {
    // 5 turns: gaps are 60, 60, 300 (capped to 180), 60
    // Elapsed = 60+60+180+60 = 360s = 6 min
    // 50 total credits → 6 × 1000 / 50 = 120 min/1000 credits
    insertSessionTurn(raw, 'sess-cap', BASE)
    insertSessionTurn(raw, 'sess-cap', BASE + 60)
    insertSessionTurn(raw, 'sess-cap', BASE + 120)
    insertSessionTurn(raw, 'sess-cap', BASE + 420)   // 300s gap → capped to 180
    insertSessionTurn(raw, 'sess-cap', BASE + 480)
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(120)
    expect(stats.session_sample_size).toBe(1)
  })

  it('takes the median across multiple sessions', async () => {
    // Three sessions with rates: 60, 80, 120 min/1000 credits
    // Median = 80 (rn = (3+1)/2 = 2 in 1-indexed sorted order)
    //
    // Session 'low': 5 turns × 10 credits, 3 min elapsed
    //   rate = 3 × 1000 / 50 = 60 min/1000
    insertSessionTurn(raw, 'sess-low', BASE)
    insertSessionTurn(raw, 'sess-low', BASE + 45)
    insertSessionTurn(raw, 'sess-low', BASE + 90)
    insertSessionTurn(raw, 'sess-low', BASE + 135)
    insertSessionTurn(raw, 'sess-low', BASE + 180)   // 4 × 45s = 180s = 3 min
    //
    // Session 'mid': 5 turns × 10 credits, 4 min elapsed
    //   rate = 4 × 1000 / 50 = 80 min/1000
    insertSessionTurn(raw, 'sess-mid', BASE)
    insertSessionTurn(raw, 'sess-mid', BASE + 60)
    insertSessionTurn(raw, 'sess-mid', BASE + 120)
    insertSessionTurn(raw, 'sess-mid', BASE + 180)
    insertSessionTurn(raw, 'sess-mid', BASE + 240)   // 4 × 60s = 240s = 4 min
    //
    // Session 'high': 5 turns × 10 credits, 6 min elapsed
    //   rate = 6 × 1000 / 50 = 120 min/1000
    insertSessionTurn(raw, 'sess-high', BASE)
    insertSessionTurn(raw, 'sess-high', BASE + 90)
    insertSessionTurn(raw, 'sess-high', BASE + 180)
    insertSessionTurn(raw, 'sess-high', BASE + 270)
    insertSessionTurn(raw, 'sess-high', BASE + 360)  // 4 × 90s = 360s = 6 min
    //
    const stats = await getRollingStats(db, NOW)
    expect(stats.session_sample_size).toBe(3)
    expect(stats.minutes_per_1000_credits).toBe(80) // median of [60, 80, 120]
  })

  it('excludes sessions outside the 30-day window', async () => {
    const OLD_BASE = NOW - 35 * 86400 // outside window
    // Old session: 5 turns → rate = 80 min/1000
    for (let i = 0; i < 5; i++) {
      insertSessionTurn(raw, 'sess-old', OLD_BASE + i * 60)
    }
    // No qualifying session in window → fallback
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(50) // fallback
    expect(stats.session_sample_size).toBe(0)
  })
})
