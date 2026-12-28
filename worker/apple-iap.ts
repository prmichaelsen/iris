/// <reference types="@cloudflare/workers-types" />
/**
 * Credit packs bought through Apple in-app purchase
 * (design.iris-apple-iap~480d5261).
 *
 * The app sends only a transaction id. This module reads that transaction
 * from Apple's App Store Server API and grants from what Apple returns, so
 * the app cannot forge credits. Nothing in a request is trusted, including
 * the notification body: it only says which transaction to read again.
 *
 * Off until APPLE_IAP_KEY, APPLE_IAP_KEY_ID and APPLE_IAP_ISSUER_ID are set.
 */
import {
  APPLE_BUNDLE_ID,
  APPLE_PRODUCTS,
  APPLE_PRODUCT_IDS,
  type AppleBillingInfo,
  type AppleProductId,
  type AppleRedeemResult,
} from '../shared/apple-products'
import { PACKS, grantPurchase, processRefund } from './billing'
import { PROTECTED_EMAILS } from './account-deletion'
import { nowSec } from './auth'

export interface AppleIapEnv {
  DB: D1Database
  /** Contents of the In-App Purchase .p8 key (wrangler secret). */
  APPLE_IAP_KEY?: string
  APPLE_IAP_KEY_ID?: string
  APPLE_IAP_ISSUER_ID?: string
  /** "on" offers Apple purchases to everyone; otherwise only to sandbox accounts. */
  IRIS_APPLE_IAP?: string
  /** Comma-separated user ids that may redeem sandbox (free) purchases. */
  IRIS_APPLE_SANDBOX_USER_IDS?: string
}

const PRODUCTION_HOST = 'https://api.storekit.itunes.apple.com'
const SANDBOX_HOST = 'https://api.storekit-sandbox.itunes.apple.com'
const APPLE_TIMEOUT_MS = 10_000

export const applePaymentId = (transactionId: string) => `apple:${transactionId}`

export function appleIapConfigured(env: AppleIapEnv): boolean {
  return !!(env.APPLE_IAP_KEY && env.APPLE_IAP_KEY_ID && env.APPLE_IAP_ISSUER_ID)
}

/** TestFlight and App Review pay with sandbox money, which costs nothing. */
export async function sandboxAllowed(env: AppleIapEnv, userId: string): Promise<boolean> {
  const ids = (env.IRIS_APPLE_SANDBOX_USER_IDS ?? '').split(',').map((s) => s.trim())
  if (ids.includes(userId)) return true
  const user = await env.DB
    .prepare('SELECT email FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email: string }>()
  return !!user && PROTECTED_EMAILS.has(user.email.toLowerCase())
}

/** The UUID that binds an Apple purchase to this account. */
async function accountToken(db: D1Database, userId: string): Promise<string> {
  await db
    .prepare('UPDATE users SET apple_account_token = ? WHERE id = ? AND apple_account_token IS NULL')
    .bind(crypto.randomUUID(), userId)
    .run()
  const row = await db
    .prepare('SELECT apple_account_token AS t FROM users WHERE id = ?')
    .bind(userId)
    .first<{ t: string }>()
  return row!.t
}

/** What the iPhone app needs to sell packs, or null when Apple purchases are off. */
export async function appleBillingInfo(env: AppleIapEnv, userId: string): Promise<AppleBillingInfo | null> {
  if (!appleIapConfigured(env)) return null
  if (env.IRIS_APPLE_IAP !== 'on' && !(await sandboxAllowed(env, userId))) return null
  return { account_token: await accountToken(env.DB, userId), product_ids: APPLE_PRODUCT_IDS }
}

// ---- App Store Server API ----

const b64url = (bytes: ArrayBuffer | Uint8Array | string): string => {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes)
  let bin = ''
  for (const b of data) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Payload of a signed (JWS) value. The signature is not checked: see the header. */
export function jwsPayload<T>(jws: unknown): T | null {
  if (typeof jws !== 'string') return null
  const part = jws.split('.')[1]
  if (!part) return null
  try {
    const bin = atob(part.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes)) as T
  } catch {
    return null
  }
}

async function apiToken(env: AppleIapEnv): Promise<string> {
  const pem = env.APPLE_IAP_KEY!.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const iat = nowSec()
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: env.APPLE_IAP_KEY_ID, typ: 'JWT' }))
  const body = b64url(JSON.stringify({
    iss: env.APPLE_IAP_ISSUER_ID, iat, exp: iat + 300, aud: 'appstoreconnect-v1', bid: APPLE_BUNDLE_ID,
  }))
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(`${head}.${body}`),
  )
  return `${head}.${body}.${b64url(signature)}`
}

export interface AppleTransaction {
  transactionId: string
  bundleId: string
  productId: string
  quantity?: number
  appAccountToken?: string
  environment?: string
  revocationDate?: number
  /** Set here: which Apple server the transaction came from. */
  sandbox: boolean
}

/**
 * Reads one transaction from Apple. Null when Apple has no such transaction;
 * throws when Apple cannot be asked. The production server answers 401 for an
 * app that is not yet released, so both 401 and 404 go on to the sandbox.
 */
export async function fetchTransaction(
  env: AppleIapEnv,
  transactionId: string,
  fetcher: typeof fetch = fetch,
): Promise<AppleTransaction | null> {
  const token = await apiToken(env)
  for (const host of [PRODUCTION_HOST, SANDBOX_HOST]) {
    const res = await fetcher(`${host}/inApps/v1/transactions/${transactionId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(APPLE_TIMEOUT_MS),
    })
    const sandbox = host === SANDBOX_HOST
    if (res.status === 404) continue
    if (res.status === 401 && !sandbox) continue
    if (!res.ok) throw new Error(`App Store Server API ${res.status}`)
    const { signedTransactionInfo } = await res.json() as { signedTransactionInfo?: string }
    const tx = jwsPayload<AppleTransaction>(signedTransactionInfo)
    if (!tx) throw new Error('App Store Server API: unreadable transaction')
    return { ...tx, sandbox: sandbox || tx.environment === 'Sandbox' }
  }
  return null
}

// ---- Redeem ----

const json = (body: unknown, status = 200) => Response.json(body, { status })
const isTransactionId = (v: unknown): v is string => typeof v === 'string' && /^[0-9]{1,32}$/.test(v)

/** POST /api/billing/apple/redeem {transaction_id}, for the signed-in user. */
export async function handleAppleRedeem(
  env: AppleIapEnv,
  userId: string,
  request: Request,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (!appleIapConfigured(env)) return json({ error: 'Apple purchases are not available yet.' }, 503)
  const body = await request.json().catch(() => null) as { transaction_id?: unknown } | null
  const id = body?.transaction_id
  if (!isTransactionId(id)) return json({ error: 'transaction_id is required' }, 400)

  let tx: AppleTransaction | null
  try {
    tx = await fetchTransaction(env, id, fetcher)
  } catch (err) {
    console.error('[iris apple] transaction lookup failed:', err)
    return json({ error: 'Apple could not be reached. Your purchase is safe and will be added shortly.' }, 502)
  }
  const reply = (result: AppleRedeemResult) => json(result)
  if (!tx) return json({ error: 'Apple does not know this purchase.' }, 404)

  const pack = APPLE_PRODUCTS[tx.productId as AppleProductId]
  if (tx.bundleId !== APPLE_BUNDLE_ID || !pack) {
    console.warn(`[iris apple] rejected transaction ${id}: ${tx.bundleId} ${tx.productId}`)
    return reply({ status: 'rejected', finish: false })
  }
  const owner = await env.DB
    .prepare('SELECT apple_account_token AS t FROM users WHERE id = ?')
    .bind(userId)
    .first<{ t: string | null }>()
  if (!owner?.t || tx.appAccountToken?.toLowerCase() !== owner.t.toLowerCase()) {
    return reply({ status: 'other_account', finish: false })
  }
  if (tx.sandbox && !(await sandboxAllowed(env, userId))) {
    console.warn(`[iris apple] sandbox transaction ${id} refused for user ${userId}`)
    return reply({ status: 'rejected', finish: false })
  }
  if (tx.revocationDate) return reply({ status: 'refunded', finish: true })

  const credits = PACKS[pack].credits * (tx.quantity ?? 1)
  await grantPurchase(env.DB, applePaymentId(tx.transactionId), userId, pack, credits)
  return reply({ status: 'credited', finish: true, credits })
}

// ---- App Store Server Notifications V2 ----

interface Notification {
  notificationType?: string
  data?: { signedTransactionInfo?: string }
}

/**
 * POST /api/billing/apple/notifications. Apple retries on a non-200 answer.
 * The sender is not verified, so a refund is applied only to a purchase this
 * database holds and only when Apple itself says the transaction is revoked.
 */
export async function handleAppleNotification(
  env: AppleIapEnv,
  request: Request,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (!appleIapConfigured(env)) return json({ error: 'not configured' }, 503)
  const body = await request.json().catch(() => null) as { signedPayload?: unknown } | null
  const note = jwsPayload<Notification>(body?.signedPayload)
  if (!note) return json({ error: 'signedPayload is required' }, 400)

  const type = note.notificationType
  const id = jwsPayload<{ transactionId?: string }>(note.data?.signedTransactionInfo)?.transactionId
  if ((type !== 'REFUND' && type !== 'REFUND_REVERSED') || !isTransactionId(id)) return json({ received: true })

  const lot = await env.DB
    .prepare('SELECT id, user_id, amount_credits, refunded_at FROM credit_lots WHERE stripe_payment_intent_id = ?')
    .bind(applePaymentId(id))
    .first<{ id: string; user_id: string; amount_credits: number; refunded_at: number | null }>()
  if (!lot) return json({ received: true })

  let tx: AppleTransaction | null
  try {
    tx = await fetchTransaction(env, id, fetcher)
  } catch (err) {
    console.error('[iris apple] notification lookup failed:', err)
    return json({ error: 'try again' }, 502)
  }
  if (!tx) return json({ received: true })

  if (tx.revocationDate) {
    const product = APPLE_PRODUCTS[tx.productId as AppleProductId]
    await processRefund(env.DB, applePaymentId(id), product ? PACKS[product].amount_cents : 0)
  } else if (lot.refunded_at) {
    await restoreLot(env.DB, lot.id, lot.user_id)
  }
  return json({ received: true })
}

/** Apple reversed a refund: give back what the refund took. */
async function restoreLot(db: D1Database, lotId: string, userId: string): Promise<void> {
  const taken = await db
    .prepare("SELECT SUM(credits) AS total FROM credit_ledger WHERE lot_id = ? AND type = 'refund'")
    .bind(lotId)
    .first<{ total: number | null }>()
  const credits = -(taken?.total ?? 0)
  const statements = [
    db.prepare('UPDATE credit_lots SET refunded_at = NULL, remaining_credits = ? WHERE id = ?').bind(credits, lotId),
  ]
  if (credits > 0) {
    statements.push(
      db.prepare(
        `INSERT OR IGNORE INTO credit_ledger (id, user_id, type, credits, source, lot_id, created_at)
         VALUES (?, ?, 'topup', ?, 'refund_reversed', ?, ?)`,
      ).bind(`applerev_${lotId}`, userId, credits, lotId, nowSec()),
    )
  }
  await db.batch(statements)
}
