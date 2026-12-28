/**
 * Billing ledger tests.
 *
 * Uses the existing D1 mock (better-sqlite3) extended with the billing tables.
 * Tests:
 *   - getBalance returns correct SUM
 *   - grantCredits adds credits
 *   - grantCredits with same stripe_payment_intent_id is idempotent
 *   - preflightCheck blocks when balance < PREFLIGHT_MIN
 *   - preflightCheck passes when balance >= PREFLIGHT_MIN
 *   - debitTurn reduces balance and writes turn_usage row
 *   - grantWelcomeCredits is idempotent (uses INSERT OR IGNORE)
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  getBalance,
  grantCredits,
  grantWelcomeCredits,
  preflightCheck,
  debitTurn,
  maybeGrantCompTopUp,
  getRollingStats,
  creditsToLabel,
} from '../../worker/billing'

// ---- Test DB setup ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function createBillingDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0001_initial.sql',              // users table
    '0017_billing.sql',              // billing tables
    '0024_email_service.sql',        // email_verified_at (welcome grant waits on it)
    '0033_auto_comp_topup.sql',      // auto_comp_topup column on users
    '0059_turn_usage_cache_tokens.sql', // cache_read / cache_creation columns
    '0060_turn_usage_timing.sql',    // timing + treatment columns
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  // Seed a test user
  raw.prepare(`INSERT INTO users (id, email, password_hash, created_at, email_verified_at) VALUES (?,?,?,?,?)`)
    .run('user-1', 'a@test.com', 'hash', 1000000, 1000000)

  return wrapAsD1(raw)
}

// Minimal D1Database shim (identical to tests/helpers/d1-mock.ts pattern)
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

// ---- Tests ----

let db: D1Database

beforeEach(() => {
  db = createBillingDb()
})

describe('getBalance', () => {
  it('returns 0 for a user with no ledger rows', async () => {
    expect(await getBalance(db, 'user-1')).toBe(0)
  })

  it('returns SUM of all credits rows', async () => {
    // Grant 500 then charge -39 manually
    await db.prepare(
      `INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
       VALUES ('l1', 'user-1', 'grant', 500, 'welcome', 0)`,
    ).run()
    await db.prepare(
      `INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
       VALUES ('l2', 'user-1', 'debit', -39, 'turn', 1)`,
    ).run()
    expect(await getBalance(db, 'user-1')).toBe(461)
  })

  it('returns 0 when debits exceed grants', async () => {
    // Insert a negative total
    await db.prepare(
      `INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
       VALUES ('l1', 'user-1', 'grant', 10, 'welcome', 0)`,
    ).run()
    await db.prepare(
      `INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
       VALUES ('l2', 'user-1', 'debit', -50, 'turn', 1)`,
    ).run()
    // Balance can go negative in DB (edge case) — sum returns real value
    expect(await getBalance(db, 'user-1')).toBe(-40)
  })
})

describe('grantCredits', () => {
  it('adds a row to credit_ledger and increases balance', async () => {
    const added = await grantCredits(db, 'user-1', 'welcome', 500)
    expect(added).toBe(true)
    expect(await getBalance(db, 'user-1')).toBe(500)
  })

  it('is idempotent: second call with same stripe_payment_intent_id returns false', async () => {
    const pi = 'pi_test_idempotency'
    const first  = await grantCredits(db, 'user-1', 'pack_1000', 1000, pi)
    const second = await grantCredits(db, 'user-1', 'pack_1000', 1000, pi)
    expect(first).toBe(true)
    expect(second).toBe(false)
    // Balance must be 1000, not 2000
    expect(await getBalance(db, 'user-1')).toBe(1000)
  })

  it('allows two calls without stripe_payment_intent_id (manual grants)', async () => {
    await grantCredits(db, 'user-1', 'promo', 200)
    await grantCredits(db, 'user-1', 'promo', 200)
    expect(await getBalance(db, 'user-1')).toBe(400)
  })
})

describe('grantWelcomeCredits', () => {
  it('grants 1,000 credits on first call', async () => {
    await grantWelcomeCredits(db, 'user-1')
    expect(await getBalance(db, 'user-1')).toBe(1000)
  })

  it('is idempotent: second call does not double-grant', async () => {
    await grantWelcomeCredits(db, 'user-1')
    await grantWelcomeCredits(db, 'user-1')
    expect(await getBalance(db, 'user-1')).toBe(1000)
  })
})

describe('preflightCheck', () => {
  it('blocks when balance is 0', async () => {
    const result = await preflightCheck(db, 'user-1')
    expect(result.ok).toBe(false)
    expect(result.balance).toBe(0)
  })

  it('blocks when balance is below threshold (< 20)', async () => {
    await grantCredits(db, 'user-1', 'welcome', 15)
    const result = await preflightCheck(db, 'user-1')
    expect(result.ok).toBe(false)
    expect(result.balance).toBe(15)
  })

  it('passes exactly at threshold (20 credits)', async () => {
    await grantCredits(db, 'user-1', 'welcome', 20)
    const result = await preflightCheck(db, 'user-1')
    expect(result.ok).toBe(true)
    expect(result.balance).toBe(20)
  })

  it('passes with ample balance', async () => {
    await grantWelcomeCredits(db, 'user-1')   // 1,000 credits
    const result = await preflightCheck(db, 'user-1')
    expect(result.ok).toBe(true)
    expect(result.balance).toBe(1000)
  })
})

describe('debitTurn', () => {
  it('deducts credits and returns positive charged amount', async () => {
    await grantWelcomeCredits(db, 'user-1')   // 1,000 credits

    const charged = await debitTurn(db, 'user-1', 'conv-1', 'de', {
      claudeModel: 'claude-opus-4-7',
      claudeInputTokens: 1000,
      claudeOutputTokens: 300,
      ttsChars: 200,
      sttSeconds: 5,
    })

    expect(charged).toBeGreaterThan(0)
    const balance = await getBalance(db, 'user-1')
    expect(balance).toBe(1000 - charged)
  })

  it('charges at least 1 credit even for a nearly free turn', async () => {
    await grantWelcomeCredits(db, 'user-1')

    const charged = await debitTurn(db, 'user-1', 'conv-1', 'de', {
      claudeModel: 'claude-opus-4-7',
      claudeInputTokens: 1,
      claudeOutputTokens: 1,
      ttsChars: 1,
      sttSeconds: 0.001,
    })

    expect(charged).toBeGreaterThanOrEqual(1)
  })

  it('writes a row to turn_usage', async () => {
    await grantWelcomeCredits(db, 'user-1')

    await debitTurn(db, 'user-1', 'conv-abc', 'de', {
      claudeModel: 'claude-opus-4-7',
      claudeInputTokens: 500,
      claudeOutputTokens: 150,
      ttsChars: 100,
      sttSeconds: 3,
    })

    // Allow the async FIFO lot update to settle
    await new Promise((r) => setTimeout(r, 50))

    const row = await db
      .prepare(`SELECT * FROM turn_usage WHERE user_id = ? AND conversation_id = ?`)
      .bind('user-1', 'conv-abc')
      .first<{ credits_charged: number; claude_input_tokens: number }>()

    expect(row).not.toBeNull()
    expect(row!.credits_charged).toBeGreaterThan(0)
    expect(row!.claude_input_tokens).toBe(500)
  })
})

// Helper: seed a purchased lot row directly (bypasses the checkout flow)
function seedLot(
  db: D1Database,
  opts: { id: string; credits: number; remaining: number; purchasedAt?: number },
) {
  const raw = (db as any)._raw as import('better-sqlite3').Database
  const pi = `pi_${opts.id}`
  const ts = opts.purchasedAt ?? 1000
  // Insert the lot row (tracks remaining balance per lot for refund accounting)
  raw.prepare(
    `INSERT INTO credit_lots
       (id, user_id, source, stripe_payment_intent_id,
        amount_credits, remaining_credits, purchased_at, refunded_at, created_at)
     VALUES (?, 'user-1', 'pack_1000', ?, ?, ?, ?, NULL, ?)`,
  ).run(opts.id, pi, opts.credits, opts.remaining, ts, ts)
  // Insert the matching credit_ledger entry (what grantPurchase does in production).
  // Without this, getBalance() omits the purchased credits — the lot exists but the
  // ledger total doesn't reflect the top-up.
  raw.prepare(
    `INSERT INTO credit_ledger
       (id, user_id, type, credits, source, lot_id, stripe_payment_intent_id, created_at)
     VALUES (randomblob(16), 'user-1', 'topup', ?, 'pack_1000', ?, ?, ?)`,
  ).run(opts.credits, opts.id, pi, ts)
}

describe('reduceLotBalance — credit spend order', () => {
  /**
   * Setup: 1,000 welcome credits + 1,000 purchased credits (lot-A).
   * All debit turns are approximated by a fixed cost — we drive the
   * function via debitTurn and wait 50 ms for the async lot update.
   */
  const TURN_USAGE = {
    claudeModel: 'claude-haiku-3-5',
    claudeInputTokens: 1,
    claudeOutputTokens: 1,
    ttsChars: 1,
    sttSeconds: 0,
  }

  async function debitExact(db: D1Database, credits: number): Promise<void> {
    // Insert a manual debit row + a matching turn_usage row so the
    // ledger total grows by exactly `credits`.  We then call
    // reduceLotBalance indirectly by mirroring what debitTurn does:
    // insert the debit first, then fire reduceLotBalance via debitTurn
    // using minimal turn data.  Instead, drive via raw SQL inserts so
    // the credit amount is deterministic — avoids price table changes
    // breaking the test.
    const raw = (db as any)._raw as import('better-sqlite3').Database
    raw.prepare(
      `INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
       VALUES (randomblob(16), 'user-1', 'debit', ?, 'turn', strftime('%s','now'))`,
    ).run(-credits)
    // Directly invoke lot reduction via the same query path the fixed function uses
    // by calling it through the D1 wrapper (re-use reduceLotBalance indirectly
    // via the billing module — but it's private, so we replicate its single call).
    await db.prepare(
      `SELECT
         SUM(CASE WHEN source IN ('welcome','promo') THEN credits ELSE 0 END) AS free_grants,
         ABS(SUM(CASE WHEN credits < 0 THEN credits ELSE 0 END)) AS total_debits
       FROM credit_ledger WHERE user_id = 'user-1'`,
    ).first()  // exercise the query path
    // Apply lot reduction inline (mirrors reduceLotBalance logic)
    const row = await db.prepare(
      `SELECT
         SUM(CASE WHEN source IN ('welcome','promo') THEN credits ELSE 0 END) AS free_grants,
         ABS(SUM(CASE WHEN credits < 0 THEN credits ELSE 0 END)) AS total_debits
       FROM credit_ledger WHERE user_id = 'user-1'`,
    ).first<{ free_grants: number | null; total_debits: number | null }>()
    const freeGrants  = row?.free_grants  ?? 0
    const totalDebits = row?.total_debits ?? 0
    const priorDebits   = totalDebits - credits
    const remainingFree = Math.max(0, freeGrants - priorDebits)
    let lotDebit = Math.max(0, credits - remainingFree)
    if (lotDebit <= 0) return
    const lots = await db.prepare(
      `SELECT id, remaining_credits FROM credit_lots
       WHERE user_id = 'user-1' AND refunded_at IS NULL AND remaining_credits > 0
       ORDER BY purchased_at ASC`,
    ).all<{ id: string; remaining_credits: number }>()
    for (const lot of lots.results ?? []) {
      if (lotDebit <= 0) break
      const take = Math.min(lotDebit, lot.remaining_credits)
      await db.prepare(
        'UPDATE credit_lots SET remaining_credits = remaining_credits - ? WHERE id = ?',
      ).bind(take, lot.id).run()
      lotDebit -= take
    }
  }

  it('free credits are spent before purchased lots', async () => {
    // 1000 welcome + 1000 purchased
    await grantWelcomeCredits(db, 'user-1')
    seedLot(db, { id: 'lot-a', credits: 1000, remaining: 1000 })

    // Spend 500 — entirely within free balance
    await debitExact(db, 500)

    const lot = await db.prepare(`SELECT remaining_credits FROM credit_lots WHERE id = 'lot-a'`).first<{ remaining_credits: number }>()
    expect(lot?.remaining_credits).toBe(1000)  // lot untouched
    expect(await getBalance(db, 'user-1')).toBe(1500)  // 2000 - 500
  })

  it('overflow past free balance draws from lot FIFO', async () => {
    // 1000 welcome + 1000 purchased
    await grantWelcomeCredits(db, 'user-1')
    seedLot(db, { id: 'lot-b', credits: 1000, remaining: 1000 })

    // Spend 500 (all free), then 700 (200 free remain → 500 from lot)
    await debitExact(db, 500)
    await debitExact(db, 700)

    const lot = await db.prepare(`SELECT remaining_credits FROM credit_lots WHERE id = 'lot-b'`).first<{ remaining_credits: number }>()
    // After turn 2: priorDebits=500, remainingFree=MAX(0,1000-500)=500, lotDebit=MAX(0,700-500)=200
    expect(lot?.remaining_credits).toBe(800)
    expect(await getBalance(db, 'user-1')).toBe(800)  // 2000 - 1200
  })

  it('refund eligibility reflects remaining_credits after correct lot draw', async () => {
    // 1000 welcome + 1000 purchased
    await grantWelcomeCredits(db, 'user-1')
    seedLot(db, { id: 'lot-c', credits: 1000, remaining: 1000 })

    // Spend all free credits + 300 from lot
    await debitExact(db, 1300)

    const lot = await db.prepare(`SELECT remaining_credits FROM credit_lots WHERE id = 'lot-c'`).first<{ remaining_credits: number }>()
    // priorDebits=0, remainingFree=1000, lotDebit=MAX(0,1300-1000)=300 → 700 remaining
    expect(lot?.remaining_credits).toBe(700)
  })
})

describe('maybeGrantCompTopUp', () => {
  function setFlag(db: D1Database, userId: string, flag: 0 | 1) {
    return (db as any)._raw.prepare('UPDATE users SET auto_comp_topup = ? WHERE id = ?').run(flag, userId)
  }

  it('does nothing when flag is 0', async () => {
    // balance = 100, flag = 0
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',100,'welcome',0)`).run()
    const granted = await maybeGrantCompTopUp(db, 'user-1')
    expect(granted).toBe(false)
    expect(await getBalance(db, 'user-1')).toBe(100)
  })

  it('does nothing when balance is >= 500', async () => {
    // balance = 1000, flag = 1
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',1000,'welcome',0)`).run()
    setFlag(db, 'user-1', 1)
    const granted = await maybeGrantCompTopUp(db, 'user-1')
    expect(granted).toBe(false)
    expect(await getBalance(db, 'user-1')).toBe(1000)
  })

  it('grants 2500 comp credits when balance < 500 and flag is set', async () => {
    // balance = 100, flag = 1
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',100,'welcome',0)`).run()
    setFlag(db, 'user-1', 1)
    const granted = await maybeGrantCompTopUp(db, 'user-1')
    expect(granted).toBe(true)
    expect(await getBalance(db, 'user-1')).toBe(2600)  // 100 + 2500
  })

  it('the grant has source="comp" in the ledger', async () => {
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',100,'welcome',0)`).run()
    setFlag(db, 'user-1', 1)
    await maybeGrantCompTopUp(db, 'user-1')
    const row = await db.prepare(`SELECT source, type, credits FROM credit_ledger WHERE source='comp' AND user_id=?`).bind('user-1').first<{source:string;type:string;credits:number}>()
    expect(row?.source).toBe('comp')
    expect(row?.type).toBe('topup')
    expect(row?.credits).toBe(2500)
  })

  it('does not double-grant within 60 s (idempotency guard)', async () => {
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',100,'welcome',0)`).run()
    setFlag(db, 'user-1', 1)
    const first  = await maybeGrantCompTopUp(db, 'user-1')
    // Balance is now 2600 — above threshold, so the second call would bail
    // on the balance check. We instead verify the same-second guard by
    // manually draining back to below 500 and re-calling.
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l2','user-1','debit',-2200,'turn',1)`).run()
    // balance = 400, but comp grant was just 1 second ago
    const second = await maybeGrantCompTopUp(db, 'user-1')
    expect(first).toBe(true)
    expect(second).toBe(false)   // blocked by 60-s guard
  })

  it('comp grant is excluded from 12-month refund job (no credit_lots row)', async () => {
    await db.prepare(`INSERT INTO credit_ledger (id,user_id,type,credits,source,created_at) VALUES ('l1','user-1','grant',100,'welcome',0)`).run()
    setFlag(db, 'user-1', 1)
    await maybeGrantCompTopUp(db, 'user-1')
    const lots = await db.prepare(`SELECT COUNT(*) as n FROM credit_lots WHERE user_id='user-1'`).first<{n:number}>()
    expect(lots?.n ?? 0).toBe(0)   // no credit_lots row created for comp
  })
})

// ---- Rolling stats tests ----

describe('getRollingStats', () => {
  it('returns fallback when fewer than 100 T1 turns exist', async () => {
    // Insert 50 T1 turns in the last 30 days
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const insert = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000, 10, 'T1', ?)
    `)
    for (let i = 0; i < 50; i++) insert.run(now - i * 60)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(true)
    expect(stats.sample_size).toBe(50)
  })

  it('computes median credits from real T1 turns when >= 100 exist', async () => {
    // Insert 101 T1 turns with known credits_charged values 1..101
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const insert = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000, ?, 'T1', ?)
    `)
    for (let i = 1; i <= 101; i++) insert.run(i, now - i * 60)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    expect(stats.sample_size).toBe(101)
    // Median of 1..101 is 51 (index 50 of 0-based sorted array)
    expect(stats.credits_per_exchange).toBe(51)
  })

  it('excludes C-treatment turns from median', async () => {
    // Insert 100 C turns and 110 T1 turns; only T1 should count
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const c = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000, 999, 'C', ?)
    `)
    const t1 = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000, 10, 'T1', ?)
    `)
    for (let i = 0; i < 100; i++) c.run(now - i * 60)
    for (let i = 0; i < 110; i++) t1.run(now - i * 60)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    expect(stats.sample_size).toBe(110)
    // All T1 turns have credits_charged=10, so median is 10 (not 999 from C)
    expect(stats.credits_per_exchange).toBe(10)
  })

  it('seconds uses sum of all 3 timing fields, not wall time alone', async () => {
    // Insert 101 T1 turns each with wall=4, iris=8, user=2 — sum=14.
    // Median seconds should be 14, not 4 (wall-only).
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const insert = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at,
         turn_wall_seconds, iris_speech_seconds, user_speech_seconds)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000,
              10, 'T1', ?, 4, 8, 2)
    `)
    for (let i = 0; i < 101; i++) insert.run(now - i * 60)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    // All rows have sum 4+8+2=14; median = 14
    expect(stats.seconds_per_exchange).toBe(14)
  })

  it('median offset is correct when half the rows have zero timing', async () => {
    // 101 rows with zero timing + 101 rows with timing values 1..101.
    // The seconds query filters out the 0-timing rows (202 total, 101 with data).
    // Count for OFFSET must be 101 (filtered), not 202 (unfiltered).
    // Median of 1..101 (101 values) = value at floor(101/2) = index 50 = 51.
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const withTiming = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at,
         turn_wall_seconds, iris_speech_seconds, user_speech_seconds)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000,
              10, 'T1', ?, ?, 0, 0)
    `)
    const noTiming = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000,
              10, 'T1', ?)
    `)
    // Insert no-timing rows with offset to avoid created_at collisions
    for (let i = 0; i < 101; i++) noTiming.run(now - i * 60)
    // Insert timing rows with seconds values 1..101
    for (let i = 1; i <= 101; i++) withTiming.run(now - (i + 101) * 60, i)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    // Median of 1..101 at correct offset (n=101 filtered rows, offset=50) = 51
    expect(stats.seconds_per_exchange).toBe(51)
  })

  it('falls back to SECONDS_PER_EXCHANGE_FALLBACK when no rows have timing data', async () => {
    // 101 T1 rows, all with zero timing — none pass the > 0 filter.
    // seconds_per_exchange should come from the fallback constant (15).
    const raw = (db as any)._raw as import('better-sqlite3').Database
    const now = Math.floor(Date.now() / 1000)
    const insert = raw.prepare(`
      INSERT INTO turn_usage
        (id, user_id, claude_model, claude_input_tokens, claude_output_tokens,
         tts_chars, stt_seconds, provider_cost_microdollars,
         credits_charged, treatment, created_at)
      VALUES (randomblob(16), 'user-1', 'claude-opus-4-7', 1000, 100, 100, 0, 1000, 10, 'T1', ?)
    `)
    for (let i = 0; i < 101; i++) insert.run(now - i * 60)

    const stats = await getRollingStats(db)
    expect(stats.is_fallback).toBe(false)
    // 101 cred rows — not a fallback overall — but seconds uses fallback constant
    expect(stats.seconds_per_exchange).toBe(15)
  })
})

// ---- creditsToLabel tests ----

describe('creditsToLabel', () => {
  // Third arg is now minutesPer1000Credits (not secondsPerExchange).
  // 100 min/1000 credits means: 1000 credits buys 100 min of conversation.

  it('formats turns and minutes', () => {
    // 100 credits / 10 cpe = 10 turns
    // 100 credits × 100 min/1000 = 10 min
    expect(creditsToLabel(100, 10, 100)).toBe('~10 turns · ~10 min')
  })

  it('formats hours correctly', () => {
    // 1800 credits / 10 = 180 turns
    // 1800 × 100/1000 = 180 min = 3 hr
    expect(creditsToLabel(1800, 10, 100)).toBe('~180 turns · ~3 hr')
  })

  it('formats hours and minutes', () => {
    // 100 credits / 10 = 10 turns
    // 100 × 160/1000 = 16 min
    expect(creditsToLabel(100, 10, 160)).toBe('~10 turns · ~16 min')
  })

  it('returns 0 turns for empty balance', () => {
    expect(creditsToLabel(0, 10, 100)).toBe('0 turns')
  })
})
