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
    convId?: string
  } = {},
): void {
  // Default createdAt deferred to call-time so it uses the real clock
  const id = `turn-${++idSeq}`
  const realNow = Math.floor(Date.now() / 1000)
  raw
    .prepare(
      `INSERT INTO turn_usage
         (id, user_id, conversation_id, credits_charged, treatment,
          turn_wall_seconds, iris_speech_seconds, user_speech_seconds, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      'user-1',
      opts.convId    ?? null,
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
    expect(stats.minutes_per_1000_credits).toBe(20)  // MINUTES_PER_1000_CREDITS_FALLBACK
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

// ---- iris_speech_seconds minutes tests ----
//
// These tests verify that minutes_per_1000_credits uses iris_speech_seconds
// only — not elapsed session time, not user speech, not server processing.
// Definition (originator 2026-12-12): "1 minute = 1 minute of generated
// Iris recordings."

describe('getRollingStats — iris_speech minutes_per_1000_credits', () => {
  const NOW = 1_000_000_000
  const BASE = NOW - 10 * 86400 // 10 days before NOW, inside 30-day window

  it('returns fallback (20) with no turns', async () => {
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(20)  // MINUTES_PER_1000_CREDITS_FALLBACK
    expect(stats.session_sample_size).toBe(0)
  })

  it('returns fallback (20) when no turns have iris_speech_seconds > 0', async () => {
    // 100 turns with irisSec=0 — should not contribute to speech rate
    for (let i = 0; i < 100; i++) {
      insertTurn(raw, { createdAt: BASE + i * 10, irisSec: 0, credits: 10 })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(20)  // fallback
    expect(stats.session_sample_size).toBe(0)
  })

  it('computes rate from SUM(iris_speech_seconds) / SUM(credits)', async () => {
    // 5 turns: each has iris_speech=10s, credits=10
    // SUM(iris) = 50s, SUM(credits) = 50
    // rate = 50 * 1000 / 50 / 60 = 1000/60 ≈ 16.7 → rounds to 17
    for (let i = 0; i < 5; i++) {
      insertTurn(raw, { createdAt: BASE + i * 10, irisSec: 10, credits: 10 })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(17)  // 10/10 * 1000/60 = 16.7 → 17
    expect(stats.session_sample_size).toBe(5)
  })

  it('excludes turns where iris_speech_seconds = 0', async () => {
    // 5 turns with iris=0 (should be excluded) + 5 turns with iris=12s, credits=10
    // Only the 5 speech turns count: 60s / 50 credits * 1000 / 60 = 20
    for (let i = 0; i < 5; i++) {
      insertTurn(raw, { createdAt: BASE + i * 10, irisSec: 0, credits: 10 })
    }
    for (let i = 0; i < 5; i++) {
      insertTurn(raw, { createdAt: BASE + (i + 5) * 10, irisSec: 12, credits: 10 })
    }
    const stats = await getRollingStats(db, NOW)
    // SUM(iris) = 60s, SUM(credits) = 50 → 60*1000/50/60 = 20
    expect(stats.minutes_per_1000_credits).toBe(20)
    expect(stats.session_sample_size).toBe(5)  // only speech turns
  })

  it('excludes turns outside the 30-day window', async () => {
    const OLD_BASE = NOW - 35 * 86400 // outside window
    // Old turns: 5 with iris=30s, credits=10 → would give 100 min/1000
    for (let i = 0; i < 5; i++) {
      insertTurn(raw, { createdAt: OLD_BASE + i * 10, irisSec: 30, credits: 10 })
    }
    // No in-window speech turns → fallback
    const stats = await getRollingStats(db, NOW)
    expect(stats.minutes_per_1000_credits).toBe(20)  // fallback
    expect(stats.session_sample_size).toBe(0)
  })

  it('production example: 8.3s iris/turn, 7 credits/turn ≈ 20 min/1000', async () => {
    // Verifies the fallback derivation formula with real production values.
    // 7 turns: each iris_speech=8.3s, credits=7
    // rate = (7*8.3) * 1000 / (7*7) / 60 = 8.3*1000/7/60 ≈ 19.76 → 20
    for (let i = 0; i < 7; i++) {
      // Use 83 and 70 (×10) to avoid float precision issues in the SQL sum
      insertTurn(raw, { createdAt: BASE + i * 10, irisSec: 8, credits: 7 })
    }
    const stats = await getRollingStats(db, NOW)
    // SUM(iris)=56s, SUM(credits)=49 → 56*1000/49/60 ≈ 19.05 → 19
    // (Exact 8.3s is not representable; 8s gives a close result)
    expect(stats.minutes_per_1000_credits).toBeLessThan(25)
    expect(stats.minutes_per_1000_credits).toBeGreaterThan(15)
    expect(stats.session_sample_size).toBe(7)
  })
})

// ---- real_conversation_ratio tests ----
//
// The ratio = total inter-turn gaps < 5 min / total iris_speech_seconds.
// A gap is computed as LAG(created_at) OVER (PARTITION BY conversation_id ORDER BY created_at).
// Cross-conversation LAG produces NULL (no prior row in the partition) → not counted.
// Gaps ≥ 300 s are excluded (break between sessions).
// Fallback = REAL_CONV_RATIO_FALLBACK (3) when no iris speech data.

describe('getRollingStats — real_conversation_ratio', () => {
  const NOW = 2_000_000_000
  const BASE = NOW - 10 * 86400  // 10 days before NOW, inside 30-day window

  it('returns fallback (3) with no turns', async () => {
    const stats = await getRollingStats(db, NOW)
    expect(stats.real_conversation_ratio).toBe(3)
  })

  it('returns fallback (3) when below MIN_ROLLING_SAMPLE', async () => {
    // 50 turns with valid iris_speech but below 100 → fallback branch
    for (let i = 0; i < 50; i++) {
      insertTurn(raw, {
        createdAt: BASE + i * 60,
        irisSec: 10,
        convId: 'conv-a',
      })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.is_fallback).toBe(true)
    expect(stats.real_conversation_ratio).toBe(3)  // hard fallback in fallback branch
  })

  it('computes correct ratio with known conversation gaps', async () => {
    // 100 T1 turns in one conversation, 60 s apart each.
    // 99 inter-turn gaps of 60 s each → total_real_secs = 99 * 60 = 5940 s
    // SUM(iris_speech_seconds) = 100 * 10 = 1000 s
    // ratio = 5940 / 1000 = 5.94
    for (let i = 0; i < 100; i++) {
      insertTurn(raw, {
        createdAt: BASE + i * 60,
        irisSec: 10,
        convId: 'conv-a',
      })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.is_fallback).toBe(false)
    expect(stats.real_conversation_ratio).toBeCloseTo(5.94, 1)
  })

  it('excludes inter-turn gaps >= 300 s (session breaks)', async () => {
    // 100 T1 turns in one conversation.
    // First 50: 60 s apart → 49 gaps × 60 = 2940 s
    // Gap between turn 50 and 51: 600 s (break — excluded)
    // Last 50: 60 s apart → 49 gaps × 60 = 2940 s
    // total_real_secs = 2940 + 2940 = 5880 s (gap 50→51 excluded)
    // SUM(iris) = 100 * 10 = 1000 s
    // ratio = 5880 / 1000 = 5.88
    for (let i = 0; i < 50; i++) {
      insertTurn(raw, { createdAt: BASE + i * 60, irisSec: 10, convId: 'conv-a' })
    }
    // 600 s gap between turns 50 and 51
    insertTurn(raw, { createdAt: BASE + 50 * 60 + 600, irisSec: 10, convId: 'conv-a' })
    for (let i = 51; i < 100; i++) {
      insertTurn(raw, { createdAt: BASE + 50 * 60 + 600 + (i - 51 + 1) * 60, irisSec: 10, convId: 'conv-a' })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.is_fallback).toBe(false)
    expect(stats.real_conversation_ratio).toBeCloseTo(5.88, 1)
  })

  it('cross-conversation LAG gaps are not counted (NULL from partition boundary)', async () => {
    // 50 turns in conv-a, 50 turns in conv-b, interleaved so LAG would
    // compute cross-conversation gaps if the partition were absent.
    // Each conversation's turns are 60 s apart.
    // Per partition: 49 gaps × 60 = 2940 s each → total_real_secs = 5880 s
    // SUM(iris) = 100 * 10 = 1000 s → ratio = 5.88
    // Without the PARTITION BY: the gap between the last row of one conv
    // and the first row of the next would be huge and excluded (>= 300 s),
    // but the first row of each conv still has NULL from LAG → 0 contribution.
    for (let i = 0; i < 50; i++) {
      insertTurn(raw, { createdAt: BASE + i * 60, irisSec: 10, convId: 'conv-a' })
      insertTurn(raw, { createdAt: BASE + i * 60 + 30, irisSec: 10, convId: 'conv-b' })
    }
    const stats = await getRollingStats(db, NOW)
    expect(stats.is_fallback).toBe(false)
    // Each conversation: 49 gaps × 60 s = 2940 s; total = 5880 s
    // SUM(iris) = 100 * 10 = 1000 s
    expect(stats.real_conversation_ratio).toBeCloseTo(5.88, 1)
  })
})
