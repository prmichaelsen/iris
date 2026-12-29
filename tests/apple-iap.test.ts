/**
 * Apple in-app purchase (design.iris-apple-iap~480d5261): the server grants
 * only what Apple's App Store Server API says was bought. Apple is faked.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import worker from '../worker/index'
import { appleBillingInfo, handleAppleRedeem, handleAppleNotification, fetchTransaction, jwsPayload } from '../worker/apple-iap'
import { getBalance, runExpiredCreditRefunds } from '../worker/billing'
import type { Env } from '../worker/tools'

function d1(db: Database.Database): D1Database {
  const prepare = (sql: string) => {
    let params: unknown[] = []
    const s = {
      bind(...p: unknown[]) { params = p; return s },
      async first() { return db.prepare(sql).get(...params) ?? null },
      async all() { return { results: db.prepare(sql).all(...params) } },
      async run() { return s._run() },
      _run() { return { meta: { changes: db.prepare(sql).run(...params).changes } } },
    }
    return s
  }
  return {
    prepare,
    async batch(list: Array<{ _run(): unknown }>) { return db.transaction(() => list.map((s) => s._run()))() },
  } as unknown as D1Database
}

let pem: string
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')
  pem = `-----BEGIN PRIVATE KEY-----\n${der}\n-----END PRIVATE KEY-----\n`
})

let raw: Database.Database
let DB: D1Database
let env: Env

beforeEach(() => {
  raw = new Database(':memory:')
  raw.pragma('foreign_keys = OFF')
  const dir = join(process.cwd(), 'migrations')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    raw.exec(readFileSync(join(dir, f), 'utf-8'))
  }
  raw.pragma('foreign_keys = ON')
  DB = d1(raw)
  for (const [id, email] of [['u1', 'u1@test.invalid'], ['u2', 'u2@test.invalid'], ['rev', 'appreview@askiris.chat']]) {
    raw.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)').run(id, email, 'h', 1)
    const now = Math.floor(Date.now() / 1000)
    raw.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(`tok-${id}`, id, now, now + 3600)
  }
  env = { DB, APPLE_IAP_KEY: pem, APPLE_IAP_KEY_ID: 'KID', APPLE_IAP_ISSUER_ID: 'ISS', IRIS_APPLE_IAP: 'on' } as unknown as Env
})

const jws = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`

const token = async (userId: string) => (await appleBillingInfo(env, userId))!.account_token

type Tx = Record<string, unknown>
/** Apple's two servers, each holding some transactions. */
function apple(production: Tx[], sandbox: Tx[] = [], productionStatus?: number) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const isSandbox = url.includes('sandbox')
    if (!isSandbox && productionStatus) return new Response('', { status: productionStatus })
    const tx = (isSandbox ? sandbox : production).find((t) => url.endsWith(`/${t.transactionId}`))
    return tx ? Response.json({ signedTransactionInfo: jws(tx) }) : new Response('', { status: 404 })
  }) as unknown as typeof fetch
}

async function bought(userId: string, over: Tx = {}): Promise<Tx> {
  return {
    transactionId: '2000001', bundleId: 'chat.askiris.app', productId: 'chat.askiris.app.pack850',
    appAccountToken: (await token(userId)).toUpperCase(), environment: 'Production', quantity: 1, ...over,
  }
}

const redeem = async (userId: string, fetcher: typeof fetch, id = '2000001') => {
  const res = await handleAppleRedeem(env, userId, new Request('https://askiris.chat/x', {
    method: 'POST', body: JSON.stringify({ transaction_id: id }),
  }), fetcher)
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

const notify = (type: string, fetcher: typeof fetch, id = '2000001') =>
  handleAppleNotification(env, new Request('https://askiris.chat/n', {
    method: 'POST',
    body: JSON.stringify({ signedPayload: jws({ notificationType: type, data: { signedTransactionInfo: jws({ transactionId: id }) } }) }),
  }), fetcher)

describe('off switch', () => {
  it('offers nothing and redeems nothing without the key', async () => {
    env = { DB } as unknown as Env
    expect(await appleBillingInfo(env, 'u1')).toBeNull()
    expect((await redeem('u1', apple([]))).status).toBe(503)
    expect((await notify('REFUND', apple([]))).status).toBe(503)
  })

  it('with the key but not "on", only sandbox accounts see the Apple packs', async () => {
    env = { ...env, IRIS_APPLE_IAP: undefined, IRIS_APPLE_SANDBOX_USER_IDS: 'u2' }
    expect(await appleBillingInfo(env, 'u1')).toBeNull()
    expect(await appleBillingInfo(env, 'u2')).not.toBeNull()
    expect(await appleBillingInfo(env, 'rev')).not.toBeNull()
  })

  it('keeps one account token per user', async () => {
    const a = await token('u1')
    expect(await token('u1')).toBe(a)
    expect(await token('u2')).not.toBe(a)
  })
})

describe('redeem', () => {
  it('grants the pack Apple names, once', async () => {
    const fetcher = apple([await bought('u1')])
    expect((await redeem('u1', fetcher)).body).toEqual({ status: 'credited', finish: true, credits: 850 })
    expect((await redeem('u1', fetcher)).body).toMatchObject({ status: 'credited', finish: true })
    expect(await getBalance(DB, 'u1')).toBe(850)
    const lot = raw.prepare('SELECT * FROM credit_lots').all() as Array<Record<string, unknown>>
    expect(lot).toHaveLength(1)
    expect(lot[0]).toMatchObject({ stripe_payment_intent_id: 'apple:2000001', amount_credits: 850 })
    const ledger = raw.prepare('SELECT source, credits FROM credit_ledger').all()
    expect(ledger).toEqual([{ source: 'apple_850', credits: 850 }])
  })

  it('does not credit another account', async () => {
    const fetcher = apple([await bought('u1')])
    expect((await redeem('u2', fetcher)).body).toEqual({ status: 'other_account', finish: false })
    expect(await getBalance(DB, 'u2')).toBe(0)
  })

  it('refuses a made-up id, a foreign bundle, an unknown product and a bad id', async () => {
    expect((await redeem('u1', apple([]))).status).toBe(404)
    for (const over of [{ bundleId: 'com.other' }, { productId: 'chat.askiris.app.free' }]) {
      expect((await redeem('u1', apple([await bought('u1', over)]))).body.status).toBe('rejected')
    }
    expect((await redeem('u1', apple([]), '../x')).status).toBe(400)
    expect(await getBalance(DB, 'u1')).toBe(0)
  })

  it('a sandbox purchase credits only allowed accounts', async () => {
    const tx = await bought('u1', { environment: 'Sandbox' })
    expect((await redeem('u1', apple([], [tx]))).body).toEqual({ status: 'rejected', finish: false })
    env.IRIS_APPLE_SANDBOX_USER_IDS = 'u1'
    expect((await redeem('u1', apple([], [tx]))).body.status).toBe('credited')
    expect(await getBalance(DB, 'u1')).toBe(850)
  })

  it('falls back to the sandbox when production answers 401 (unreleased app)', async () => {
    const tx = await bought('rev', { environment: 'Sandbox' })
    expect((await redeem('rev', apple([], [tx], 401))).body.status).toBe('credited')
  })

  it('grants nothing for a refunded purchase and lets the app finish it', async () => {
    const tx = await bought('u1', { revocationDate: 1 })
    expect((await redeem('u1', apple([tx]))).body).toEqual({ status: 'refunded', finish: true })
    expect(await getBalance(DB, 'u1')).toBe(0)
  })

  it('answers 502, keeps the purchase, when Apple cannot be reached', async () => {
    await token('u1')
    const down = vi.fn(async () => { throw new Error('network') }) as unknown as typeof fetch
    const res = await redeem('u1', down)
    expect(res.status).toBe(502)
    expect(res.body.error).toMatch(/safe/)
  })

  it('signs the request with the key as an ES256 token for this app', async () => {
    const fetcher = apple([await bought('u1')])
    await fetchTransaction(env, '2000001', fetcher)
    const [, init] = (fetcher as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    const auth = (init.headers as Record<string, string>).Authorization
    expect(auth.startsWith('Bearer ')).toBe(true)
    const jwt = auth.slice(7)
    expect(JSON.parse(Buffer.from(jwt.split('.')[0], 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'KID', typ: 'JWT' })
    expect(jwsPayload(jwt)).toMatchObject({ iss: 'ISS', aud: 'appstoreconnect-v1', bid: 'chat.askiris.app' })
  })
})

describe('refunds', () => {
  it('takes back unspent credits when Apple says revoked, and returns them if reversed', async () => {
    const tx = await bought('u1')
    await redeem('u1', apple([tx]))
    await notify('REFUND', apple([{ ...tx, revocationDate: 5 }]))
    expect(await getBalance(DB, 'u1')).toBe(0)
    await notify('REFUND', apple([{ ...tx, revocationDate: 5 }]))
    expect(await getBalance(DB, 'u1')).toBe(0)
    expect(raw.prepare("SELECT source FROM credit_ledger WHERE type = 'refund'").all()).toEqual([{ source: 'apple_refund' }])
    await notify('REFUND_REVERSED', apple([tx]))
    await notify('REFUND_REVERSED', apple([tx]))
    expect(await getBalance(DB, 'u1')).toBe(850)
  })

  it('ignores a forged refund: Apple does not call it revoked', async () => {
    const tx = await bought('u1')
    await redeem('u1', apple([tx]))
    await notify('REFUND', apple([tx]))
    expect(await getBalance(DB, 'u1')).toBe(850)
  })

  it('does not ask Apple about a purchase it does not hold', async () => {
    const fetcher = apple([])
    expect((await notify('REFUND', fetcher, '999')).status).toBe(200)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('the 12-month card refund job leaves Apple lots alone', async () => {
    await redeem('u1', apple([await bought('u1')]))
    const stripe = vi.fn() as unknown as typeof fetch
    const later = Math.floor(Date.now() / 1000) + 2 * 365 * 86400
    const result = await runExpiredCreditRefunds({ DB, STRIPE_SECRET_KEY: 'sk' }, { fetchOverride: stripe, nowOverride: later })
    expect(result).toEqual({ processed: 0, skipped: 0, failed: 0 })
    expect(stripe).not.toHaveBeenCalled()
  })
})

describe('routes', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const call = (path: string, init: RequestInit) => worker.fetch(new Request(`https://askiris.chat${path}`, init), env, ctx)

  it('redeem needs a signed-in user', async () => {
    const res = await call('/api/billing/apple/redeem', { method: 'POST', headers: { Origin: 'https://askiris.chat' }, body: '{}' })
    expect(res.status).toBe(401)
  })

  it('notifications arrive from Apple with no Origin', async () => {
    const res = await call('/api/billing/apple/notifications', { method: 'POST', body: '{}' })
    expect(res.status).toBe(400)
  })

  it('GET /api/billing carries the Apple info, or null when off', async () => {
    const get = async () => (await (await call('/api/billing', { headers: { Cookie: 'iris_session=tok-u1' } })).json()) as { apple: unknown }
    const data = await (await call('/api/billing', { headers: { Cookie: 'iris_session=tok-u1' } })).json() as { pack_labels: Record<string, string> }
    expect(Object.keys(data.pack_labels)).toEqual(expect.arrayContaining(['pack_1000', 'apple_850', 'apple_2100', 'apple_4250']))
    expect((await get()).apple).toMatchObject({ product_ids: expect.arrayContaining(['chat.askiris.app.pack2100']) })
    env = { DB } as unknown as Env
    expect((await get()).apple).toBeNull()
  })
})
