/**
 * There is no user-facing refund route. A signed-in user cannot refund any
 * payment (another user's, or their own spent one). The originator refunds in
 * the Stripe dashboard; the charge.refunded webhook takes back only the
 * credits still unspent.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac } from 'node:crypto'
import worker from '../../worker/index'
import { handleStripeWebhook, getBalance } from '../../worker/billing'

function createDb() {
  const raw = new Database(':memory:')
  for (const file of ['0001_initial.sql', '0017_billing.sql']) {
    raw.exec(readFileSync(join(process.cwd(), 'migrations', file), 'utf-8'))
  }
  const now = Math.floor(Date.now() / 1000)
  for (const id of ['buyer', 'other']) {
    raw.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)')
      .run(id, `${id}@test.invalid`, 'hash', 1)
    raw.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
      .run(`tok-${id}`, id, now, now + 3600)
  }
  const d1 = {
    prepare(sql: string) {
      let params: unknown[] = []
      const stmt = {
        bind(...p: unknown[]) { params = p; return stmt },
        async first() { return raw.prepare(sql).get(...params) ?? null },
        async run() { return { meta: { changes: raw.prepare(sql).run(...params).changes } } },
      }
      return stmt
    },
  } as unknown as D1Database
  return { raw, d1 }
}

/** A purchased lot of 1000 credits with `remaining` still unspent. */
function seedPurchase(raw: Database.Database, userId: string, pi: string, remaining: number) {
  raw.prepare(`INSERT INTO credit_lots (id, user_id, source, stripe_payment_intent_id,
      amount_credits, remaining_credits, purchased_at, created_at)
    VALUES (?, ?, 'pack_1000', ?, 1000, ?, 1, 1)`).run(`lot-${pi}`, userId, pi, remaining)
  raw.prepare(`INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
    VALUES (?, ?, 'topup', ?, 'pack_1000', 1)`).run(`led-${pi}`, userId, remaining)
}

afterEach(() => vi.unstubAllGlobals())

describe('POST /api/billing/refund is gone', () => {
  const cases = [
    { name: "another user's payment intent", pi: 'pi_other' },
    { name: 'the caller\'s own spent lot', pi: 'pi_spent' },
  ]
  for (const c of cases) {
    it(`sends nothing to Stripe for ${c.name}`, async () => {
      const { raw, d1 } = createDb()
      seedPurchase(raw, 'other', 'pi_other', 1000)
      seedPurchase(raw, 'buyer', 'pi_spent', 0)
      const stripe = vi.fn()
      vi.stubGlobal('fetch', stripe)
      const assets = vi.fn(async () => new Response('Not allowed', { status: 405 }))

      const res = await worker.fetch(
        new Request('https://askiris.chat/api/billing/refund', {
          method: 'POST',
          headers: { Cookie: 'iris_session=tok-buyer', Origin: 'https://askiris.chat', 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_intent_id: c.pi }),
        }),
        { DB: d1, STRIPE_SECRET_KEY: 'sk_test_x', ASSETS: { fetch: assets } } as never,
        { waitUntil() {}, passThroughOnException() {} } as never,
      )

      expect(res.status).toBe(405)
      expect(assets).toHaveBeenCalledOnce()
      expect(stripe).not.toHaveBeenCalled()
    })
  }
})

describe('dashboard refund (charge.refunded webhook)', () => {
  const secret = 'whsec_test'
  async function refund(d1: D1Database, pi: string) {
    const body = JSON.stringify({
      type: 'charge.refunded',
      data: { object: { payment_intent: pi, amount_refunded: 1000, refunded: true } },
    })
    const t = Math.floor(Date.now() / 1000)
    const v1 = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')
    await handleStripeWebhook({ DB: d1, STRIPE_WEBHOOK_SECRET: secret }, body, `t=${t},v1=${v1}`)
  }

  it('takes back the unspent credits of the refunded lot only', async () => {
    const { raw, d1 } = createDb()
    seedPurchase(raw, 'buyer', 'pi_part', 400)
    seedPurchase(raw, 'other', 'pi_other', 1000)
    await refund(d1, 'pi_part')
    expect(await getBalance(d1, 'buyer')).toBe(0)
    expect(await getBalance(d1, 'other')).toBe(1000)
  })

  it('takes nothing back twice and nothing from a spent lot', async () => {
    const { raw, d1 } = createDb()
    seedPurchase(raw, 'buyer', 'pi_spent', 0)
    seedPurchase(raw, 'buyer', 'pi_full', 1000)
    await refund(d1, 'pi_spent')
    await refund(d1, 'pi_full')
    await refund(d1, 'pi_full')
    expect(await getBalance(d1, 'buyer')).toBe(0)
  })
})
