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
} from '../../worker/billing'

// ---- Test DB setup ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function createBillingDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0001_initial.sql',       // users table
    '0017_billing.sql',       // billing tables
    '0033_auto_comp_topup.sql', // auto_comp_topup column on users
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  // Seed a test user
  raw.prepare(`INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)`)
    .run('user-1', 'a@test.com', 'hash', 1000000)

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
