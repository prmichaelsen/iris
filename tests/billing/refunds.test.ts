/**
 * Tests for the 12-month unused-credit refund cron job.
 *
 * Uses the same better-sqlite3 D1 mock as ledger.test.ts.
 * Fetch is replaced with a lightweight mock — no real Stripe calls.
 *
 * Key invariants checked:
 *   1. Only lots with purchased_at <= now - 12 months are eligible.
 *   2. Lots with remaining_credits = 0 are skipped.
 *   3. Lots already refunded (refunded_at IS NOT NULL) are skipped.
 *   4. Refund amount = remaining_credits (cents), since 1 credit = $0.01.
 *   5. Idempotent: a lot processed once is not re-processed next run.
 *   6. On Stripe success: lot.refunded_at set, remaining_credits = 0,
 *      credit_ledger row inserted with type='refund', source='refund_12mo'.
 *   7. On Stripe failure (non-2xx): lot untouched, result.failed incremented.
 *   8. Lots with remaining_credits < 50¢ (MIN_REFUND_CREDITS) are skipped.
 *   9. No refunds before Dec 2027 — recently purchased lots (< 12 mo) ignored.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runExpiredCreditRefunds } from '../../worker/billing'

// ---- D1 mock (identical to ledger.test.ts) ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function createBillingDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0001_initial.sql',
    '0017_billing.sql',
    '0024_email_service.sql',   // adds ui_locale column
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  raw.prepare(`INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)`)
    .run('user-1', 'a@test.com', 'hash', 1_000_000)

  return wrapAsD1(raw)
}

function wrapAsD1(db: Database.Database): D1Database {
  const d1: any = {
    _raw: db,
    prepare(sql: string) { return new D1Stmt(db, sql) },
    batch(stmts: any[]) { return db.transaction(() => stmts.map((s) => s._run()))() },
    exec(sql: string) { db.exec(sql) },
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

const NOW_SEC = 1_750_000_000  // arbitrary fixed "now" for tests
const THIRTEEN_MONTHS_AGO = NOW_SEC - (13 * 30 * 24 * 60 * 60)   // ~13 months
const SIX_MONTHS_AGO      = NOW_SEC - (6  * 30 * 24 * 60 * 60)   // ~6 months

/** Insert a credit_lot row directly. */
function insertLot(
  db: D1Database,
  opts: {
    id:              string
    piId:            string
    userId?:         string
    source?:         string
    amountCredits:   number
    remainingCredits: number
    purchasedAt:     number
    refundedAt?:     number | null
  },
) {
  const raw = (db as any)._raw as Database.Database
  raw.prepare(
    `INSERT INTO credit_lots
       (id, user_id, source, stripe_payment_intent_id,
        amount_credits, remaining_credits, purchased_at, refunded_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    opts.id,
    opts.userId ?? 'user-1',
    opts.source  ?? 'pack_1000',
    opts.piId,
    opts.amountCredits,
    opts.remainingCredits,
    opts.purchasedAt,
    opts.refundedAt ?? null,
    opts.purchasedAt,
  )
  // Mirror ledger entry for the original grant (the job only reads lots,
  // but grantCredits idempotency guard uses credit_ledger; not needed here)
}

/** Build a mock fetch that returns a successful Stripe refund. */
function mockFetchOk(refundId = 're_test_ok'): typeof globalThis.fetch {
  return async (_url: RequestInfo, _init?: RequestInit) => {
    return new Response(JSON.stringify({ id: refundId }), { status: 200 })
  }
}

/** Build a mock fetch that returns a Stripe error. */
function mockFetchError(status = 402, body = '{"error":{"message":"card_declined"}}'): typeof globalThis.fetch {
  return async (_url: RequestInfo, _init?: RequestInit) => {
    return new Response(body, { status })
  }
}

// ---- Tests ----

let db: D1Database

beforeEach(() => { db = createBillingDb() })

const env = () => ({ DB: db, STRIPE_SECRET_KEY: 'sk_test_xxx' })

describe('runExpiredCreditRefunds — eligibility', () => {
  it('processes a lot purchased 13 months ago', async () => {
    insertLot(db, {
      id: 'lot-1', piId: 'pi_13mo',
      amountCredits: 1000, remainingCredits: 300,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    expect(result.processed).toBe(1)
    expect(result.skipped).toBe(0)
    expect(result.failed).toBe(0)
  })

  it('skips a lot purchased 6 months ago (not yet due)', async () => {
    insertLot(db, {
      id: 'lot-new', piId: 'pi_6mo',
      amountCredits: 1000, remainingCredits: 800,
      purchasedAt: SIX_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    // Nothing is due — no lots processed
    expect(result.processed).toBe(0)
    expect(result.skipped).toBe(0)
    expect(result.failed).toBe(0)
  })
})

describe('runExpiredCreditRefunds — lot state after success', () => {
  it('marks lot refunded_at and zeroes remaining_credits', async () => {
    insertLot(db, {
      id: 'lot-2', piId: 'pi_state',
      amountCredits: 500, remainingCredits: 200,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    const lot = await db.prepare(
      'SELECT refunded_at, remaining_credits FROM credit_lots WHERE id = ?',
    ).bind('lot-2').first<{ refunded_at: number; remaining_credits: number }>()

    expect(lot).not.toBeNull()
    expect(lot!.refunded_at).toBe(NOW_SEC)
    expect(lot!.remaining_credits).toBe(0)
  })

  it('inserts a credit_ledger row with type=refund source=refund_12mo', async () => {
    insertLot(db, {
      id: 'lot-3', piId: 'pi_ledger',
      amountCredits: 1000, remainingCredits: 400,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    const row = await db.prepare(
      `SELECT type, credits, source, lot_id FROM credit_ledger
       WHERE lot_id = ? AND source = 'refund_12mo'`,
    ).bind('lot-3').first<{ type: string; credits: number; source: string; lot_id: string }>()

    expect(row).not.toBeNull()
    expect(row!.type).toBe('refund')
    expect(row!.credits).toBe(-400)
    expect(row!.source).toBe('refund_12mo')
    expect(row!.lot_id).toBe('lot-3')
  })

  it('refund amount equals remaining_credits (1 credit = 1 cent)', async () => {
    // This test verifies the 1:1 credit-to-cent invariant.
    // 750 credits remaining → $7.50 → 750 cents sent to Stripe.
    let capturedBody: string | undefined

    const captureFetch: typeof globalThis.fetch = async (_url, init) => {
      capturedBody = (init?.body as string) ?? ''
      return new Response(JSON.stringify({ id: 're_captured' }), { status: 200 })
    }

    insertLot(db, {
      id: 'lot-4', piId: 'pi_amount',
      amountCredits: 1000, remainingCredits: 750,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    await runExpiredCreditRefunds(env(), {
      fetchOverride: captureFetch,
      nowOverride: NOW_SEC,
    })

    expect(capturedBody).toBeDefined()
    // URLSearchParams body: amount=750&payment_intent=pi_amount&...
    const params = new URLSearchParams(capturedBody!)
    expect(params.get('amount')).toBe('750')
    expect(params.get('payment_intent')).toBe('pi_amount')
  })
})

describe('runExpiredCreditRefunds — idempotency', () => {
  it('does not re-process a lot already refunded', async () => {
    insertLot(db, {
      id: 'lot-idem', piId: 'pi_idem',
      amountCredits: 1000, remainingCredits: 0,
      purchasedAt: THIRTEEN_MONTHS_AGO,
      refundedAt: THIRTEEN_MONTHS_AGO + 100,
    })

    let fetchCalls = 0
    const countFetch: typeof globalThis.fetch = async () => {
      fetchCalls++
      return new Response(JSON.stringify({ id: 're_x' }), { status: 200 })
    }

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: countFetch,
      nowOverride: NOW_SEC,
    })

    expect(result.processed).toBe(0)
    expect(fetchCalls).toBe(0)  // Stripe never called
  })

  it('second run after first success is a no-op', async () => {
    insertLot(db, {
      id: 'lot-run2', piId: 'pi_run2',
      amountCredits: 1000, remainingCredits: 300,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    // First run
    await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    // Second run — lot now has refunded_at set
    let secondFetchCalls = 0
    const result2 = await runExpiredCreditRefunds(env(), {
      fetchOverride: async () => { secondFetchCalls++; return new Response('{}', { status: 200 }) },
      nowOverride: NOW_SEC + 100,
    })

    expect(result2.processed).toBe(0)
    expect(secondFetchCalls).toBe(0)
  })
})

describe('runExpiredCreditRefunds — skip conditions', () => {
  it('skips lots with remaining_credits = 0', async () => {
    insertLot(db, {
      id: 'lot-zero', piId: 'pi_zero',
      amountCredits: 1000, remainingCredits: 0,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    expect(result.processed).toBe(0)
  })

  it('skips lots with remaining_credits < 50 (below Stripe minimum)', async () => {
    insertLot(db, {
      id: 'lot-tiny', piId: 'pi_tiny',
      amountCredits: 100, remainingCredits: 30,  // 30¢ < 50¢ minimum
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: NOW_SEC,
    })

    expect(result.processed).toBe(0)
    expect(result.skipped).toBe(1)
  })
})

describe('runExpiredCreditRefunds — Stripe failure handling', () => {
  it('increments failed on non-2xx Stripe response, lot untouched', async () => {
    insertLot(db, {
      id: 'lot-fail', piId: 'pi_fail',
      amountCredits: 1000, remainingCredits: 500,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchError(402),
      nowOverride: NOW_SEC,
    })

    expect(result.failed).toBe(1)
    expect(result.processed).toBe(0)

    // Lot must still be untouched so next cron run can retry
    const lot = await db.prepare(
      'SELECT refunded_at, remaining_credits FROM credit_lots WHERE id = ?',
    ).bind('lot-fail').first<{ refunded_at: number | null; remaining_credits: number }>()

    expect(lot!.refunded_at).toBeNull()
    expect(lot!.remaining_credits).toBe(500)
  })
})

describe('runExpiredCreditRefunds — no STRIPE_SECRET_KEY', () => {
  it('returns zero counts and does not throw when key is missing', async () => {
    insertLot(db, {
      id: 'lot-nokey', piId: 'pi_nokey',
      amountCredits: 1000, remainingCredits: 500,
      purchasedAt: THIRTEEN_MONTHS_AGO,
    })

    const result = await runExpiredCreditRefunds(
      { DB: db, STRIPE_SECRET_KEY: undefined },
      { fetchOverride: mockFetchOk(), nowOverride: NOW_SEC },
    )

    expect(result.processed).toBe(0)
    expect(result.failed).toBe(0)
  })
})

describe('runExpiredCreditRefunds — Dec 2027 invariant', () => {
  it('no lots are due if all were purchased in 2026 (before 12-month window)', async () => {
    // Simulate iris going live Dec 2026. Oldest possible lot is ~Dec 2026.
    // With nowOverride = Dec 2026, no lot is yet 12 months old.
    const DEC_2026 = 1_767_225_600  // 2026-12-31T00:00:00Z approx
    const DEC_2026_LAUNCH = DEC_2026 - 30 * 24 * 60 * 60  // ~Dec 1, 2026

    insertLot(db, {
      id: 'lot-2026', piId: 'pi_2026',
      amountCredits: 1000, remainingCredits: 800,
      purchasedAt: DEC_2026_LAUNCH,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: DEC_2026,  // "now" is still Dec 2026
    })

    expect(result.processed).toBe(0)
  })

  it('the same lot becomes eligible in Dec 2027 (12 months later)', async () => {
    const DEC_2026_LAUNCH = 1_764_633_600  // ~Dec 1, 2026 unix
    const DEC_2027        = DEC_2026_LAUNCH + 365 * 24 * 60 * 60 + 1  // just past 12 months

    insertLot(db, {
      id: 'lot-2026-b', piId: 'pi_2026_b',
      amountCredits: 1000, remainingCredits: 800,
      purchasedAt: DEC_2026_LAUNCH,
    })

    const result = await runExpiredCreditRefunds(env(), {
      fetchOverride: mockFetchOk(),
      nowOverride: DEC_2027,
    })

    expect(result.processed).toBe(1)
  })
})
