/// <reference types="@cloudflare/workers-types" />
/**
 * Iris billing module.
 *
 * Credit unit: 1 credit = $0.01 of retail price (1 dollar = 100 credits).
 * Markup: 2.5× over upstream cost.
 *
 * Pack pricing:
 *   pack_1000 — 1,000 credits  · $10
 *   pack_2500 — 2,500 credits  · $25
 *   pack_5000 — 5,000 credits  · $50
 *   custom    — $5–$500 → credits = dollar_amount × 100
 *
 * Debit order: welcome/promo grants first (non-refundable), then
 * purchased lots FIFO (oldest first). Purchased lots track
 * remaining_credits for 12-month refund accounting.
 *
 * Balance source of truth: SUM(credits) FROM credit_ledger WHERE user_id = ?
 */

import { newId, nowSec } from './auth'
import { PREFLIGHT_MIN_CREDITS } from '../shared/billing-constants'
import { APPLE_PRODUCTS } from '../shared/apple-products'

// ---- Pricing constants ----

const PRICE_OPUS_INPUT_PER_M        = 5.00  // USD per 1M input tokens (claude-opus-4-7)
const PRICE_OPUS_OUTPUT_PER_M       = 25.00 // USD per 1M output tokens
// Prompt-cache token pricing (Anthropic docs, claude-opus-4-7):
//   cache read:  0.1× input  = $0.50/M
//   cache write: 1.25× input = $6.25/M (5-minute TTL cache creation)
const PRICE_OPUS_CACHE_READ_PER_M   = 0.50  // USD per 1M cache-read tokens
const PRICE_OPUS_CACHE_WRITE_PER_M  = 6.25  // USD per 1M cache-creation tokens
const PRICE_STT_PER_HOUR            = 0.40  // USD/hr — scribe_v2_realtime
const PRICE_TTS_PER_K_CHARS         = 0.04  // USD/1k chars — eleven_v4_turbo
const MARKUP_RATIO                  = 2.5   // 2.5× upstream cost
const CREDITS_PER_DOLLAR            = 100   // 1 credit = $0.01
// PREFLIGHT_MIN_CREDITS imported from shared/billing-constants (20 credits ~ half a turn)
// Minimum and maximum custom purchase in CENTS ($5–$500)
export const CUSTOM_MIN_CENTS       = 500
export const CUSTOM_MAX_CENTS       = 50_000

// Fallback credits/exchange used when fewer than 100 T1 turns exist in the
// rolling window. Derived from the §6 projection in
// design.iris-user-facts-memory~8e5ea07a: ~$0.026/turn × 2.5 markup ×
// 100 credits/dollar ≈ 6.5 credits/turn. Using 7 as a round conservative
// value that is close to the projected cost.
const CREDITS_PER_EXCHANGE_FALLBACK = 7

// Fallback per-turn duration — used before MIN_ROLLING_SAMPLE T1 turns
// accumulate. Grounded in production data (2026-12-11): avg turn_wall=4.4s,
// iris_speech=8.3s, user_speech=1.9s → ~14.6s. 15s is the data-grounded
// conservative lower bound. Prior value of 60s was an unchecked estimate
// that overshot by 4×. Raised to match reality.
const SECONDS_PER_EXCHANGE_FALLBACK = 15

// Fallback minutes per 1,000 credits — used when no turns with
// iris_speech_seconds > 0 exist in the rolling window.
// Grounded in production data (2026-12-11):
//   avg iris_speech = 8.3 s/turn ÷ ~7 credits/turn × 1,000 / 60 ≈ 20 min
// Prior value of 50 was elapsed session wall-time and overstated by ~2.5×.
const MINUTES_PER_1000_CREDITS_FALLBACK = 20

// Fallback real-conversation-to-iris-speech ratio.
// Grounded in production data (2026-12-12):
//   62.8 min real conversation / 19.3 min Iris speech ≈ 3.3 over 139 turns.
// Using 3 as the round conservative floor (matches directive spec).
const REAL_CONV_RATIO_FALLBACK = 3

// ---- Pack definitions ----

// Note: `time` strings are intentionally absent from PACKS — they are
// computed dynamically from rolling stats and injected by getBillingPageData.
// Hard-coded time strings were removed to prevent drift (2026-12-09).
export const PACKS = {
  pack_1000: { credits: 1_000, amount_cents: 1_000, label: '1,000' },
  pack_2500: { credits: 2_500, amount_cents: 2_500, label: '2,500' },
  pack_5000: { credits: 5_000, amount_cents: 5_000, label: '5,000' },
} as const
export type PackId = keyof typeof PACKS

/** Format credits as "~N turns · ~X min". */
export function creditsToLabel(
  credits: number,
  creditsPerExchange: number,
  minutesPer1000Credits: number,
): string {
  if (credits <= 0) return '0 turns'
  const exchanges = Math.round(credits / creditsPerExchange)
  const totalMins = Math.round(credits * minutesPer1000Credits / 1000)
  const timePart  = totalMins < 60
    ? `${totalMins} min`
    : `${Math.floor(totalMins / 60)} hr${totalMins % 60 > 0 ? ` ${totalMins % 60} min` : ''}`
  return `~${exchanges} turns · ~${timePart}`
}

// ---- Turn usage type ----

export interface TurnUsage {
  claudeModel: string
  claudeInputTokens: number
  claudeOutputTokens: number
  // Prompt-cache token counts from Anthropic API response (0 when not cached)
  cacheReadInputTokens?: number
  cacheCreationInputTokens?: number
  ttsChars: number
  ttsModel?: string
  sttSeconds: number
  sttModel?: string
  // Timing (populated by IrisConversationDO T1 path; default 0 on C path)
  userSpeechSeconds?: number
  irisSpeechSeconds?: number
  turnWallSeconds?: number
  // Weblab treatment: 'T1' = IrisConversationDO, 'C' = legacy handler
  treatment?: 'T1' | 'C'
}

// ---- Env type (extends shared Env) ----

export interface BillingEnv {
  DB: D1Database
  STRIPE_SECRET_KEY?: string       // wrangler secret put STRIPE_SECRET_KEY
  STRIPE_WEBHOOK_SECRET?: string   // wrangler secret put STRIPE_WEBHOOK_SECRET
}

// ---- Balance ----

export async function getBalance(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT SUM(credits) AS total FROM credit_ledger WHERE user_id = ?')
    .bind(userId)
    .first<{ total: number | null }>()
  return row?.total ?? 0
}

// ---- Preflight check ----

export async function preflightCheck(
  db: D1Database,
  userId: string,
): Promise<{ ok: boolean; balance: number }> {
  const balance = await getBalance(db, userId)
  return { ok: balance >= PREFLIGHT_MIN_CREDITS, balance }
}

// ---- Grant credits (idempotent) ----

/**
 * Grants credits to a user. For top-up purchases, pass stripe_payment_intent_id
 * to enforce idempotency — a second call with the same payment_intent_id is a
 * no-op and returns false. Returns true on first grant, false if already applied.
 */
export async function grantCredits(
  db: D1Database,
  userId: string,
  source: string,
  credits: number,
  stripePaymentIntentId?: string,
  lotId?: string,
): Promise<boolean> {
  if (stripePaymentIntentId) {
    const existing = await db
      .prepare('SELECT id FROM credit_ledger WHERE stripe_payment_intent_id = ?')
      .bind(stripePaymentIntentId)
      .first<{ id: string }>()
    if (existing) return false
  }

  const isTopup = !['welcome', 'promo'].includes(source)
  const type = isTopup ? 'topup' : 'grant'
  const id = newId()
  const now = nowSec()

  await db
    .prepare(
      `INSERT INTO credit_ledger
         (id, user_id, type, credits, source, lot_id, stripe_payment_intent_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, userId, type, credits, source, lotId ?? null, stripePaymentIntentId ?? null, now)
    .run()

  return true
}

// ---- Welcome grant at signup ----

/** Welcome grants allowed in any 24 hours, across all users. */
export const WELCOME_GRANT_DAILY_CAP = 50

export type WelcomeGrantResult = 'granted' | 'already' | 'unverified' | 'capped'

/**
 * Grants 1,000 welcome credits to a user whose email is confirmed, while the
 * daily cap allows. Safe to call again: a capped or unconfirmed user is
 * granted by a later call.
 */
export async function grantWelcomeCredits(
  db: D1Database,
  userId: string,
  cap: number = WELCOME_GRANT_DAILY_CAP,
): Promise<WelcomeGrantResult> {
  const welcomeId = `welcome_${userId}`
  const now = nowSec()
  const user = await db
    .prepare('SELECT email_verified_at FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email_verified_at: number | null }>()
  if (!user?.email_verified_at) return 'unverified'
  const has = await db
    .prepare('SELECT id FROM credit_ledger WHERE id = ?')
    .bind(welcomeId)
    .first<{ id: string }>()
  if (has) return 'already'
  // The cap is checked inside the INSERT so parallel grants cannot pass it.
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO credit_ledger
         (id, user_id, type, credits, source, created_at)
       SELECT ?, ?, 'grant', 1000, 'welcome', ?
       WHERE (SELECT COUNT(*) FROM credit_ledger WHERE source = 'welcome' AND created_at > ?) < ?`,
    )
    .bind(welcomeId, userId, now, now - 86_400, cap)
    .run()
  return res.meta.changes > 0 ? 'granted' : 'capped'
}

// ---- Auto-comp top-up ----

/**
 * Threshold (in credits) below which an auto-comp grant fires.
 * Keeps 500 as a minimum floor so conversations aren't interrupted.
 */
const COMP_TOPUP_THRESHOLD = 500
const COMP_TOPUP_AMOUNT    = 2_500

/**
 * If the user's auto_comp_topup flag is set and their balance is below
 * COMP_TOPUP_THRESHOLD, grants COMP_TOPUP_AMOUNT complimentary credits.
 *
 * Guards against double-grants from concurrent requests: skips if a comp
 * grant was already written in the last 60 seconds.
 *
 * Comp grants are written directly to credit_ledger with source='comp'
 * and type='topup'; no credit_lots row is created, so they are
 * automatically excluded from the 12-month unused-credit refund job
 * (which only inspects credit_lots).
 *
 * Returns true if a grant was issued, false otherwise.
 */
export async function maybeGrantCompTopUp(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  // Check flag + balance in a single round-trip
  const [user, balance] = await Promise.all([
    db
      .prepare('SELECT auto_comp_topup FROM users WHERE id = ?')
      .bind(userId)
      .first<{ auto_comp_topup: number | null }>(),
    getBalance(db, userId),
  ])

  if (!user?.auto_comp_topup || balance >= COMP_TOPUP_THRESHOLD) return false

  // Guard: skip if a comp grant was written in the last 60 s — this prevents
  // double-grants from two concurrent debit calls both seeing sub-500 balance.
  const recent = await db
    .prepare(
      `SELECT id FROM credit_ledger
       WHERE user_id = ? AND source = 'comp' AND created_at > ?
       LIMIT 1`,
    )
    .bind(userId, nowSec() - 60)
    .first<{ id: string }>()

  if (recent) return false

  // Grant 2,500 comp credits (no Stripe PI, no lot)
  const id  = newId()
  const now = nowSec()
  await db
    .prepare(
      `INSERT INTO credit_ledger
         (id, user_id, type, credits, source, created_at)
       VALUES (?, ?, 'topup', ?, 'comp', ?)`,
    )
    .bind(id, userId, COMP_TOPUP_AMOUNT, now)
    .run()

  console.info(
    `[iris billing] comp top-up: granted ${COMP_TOPUP_AMOUNT} credits to user ${userId} (balance was ${balance})`,
  )
  return true
}

// ---- Debit a turn ----

/**
 * Records usage for one conversation turn, debits credits from the ledger,
 * and best-effort reduces purchased lot remaining_credits (FIFO).
 * Returns the number of credits charged (always >= 1).
 */
export async function debitTurn(
  db: D1Database,
  userId: string,
  conversationId: string | undefined,
  language: string | undefined,
  usage: TurnUsage,
): Promise<number> {
  // Compute provider cost in USD.
  // input_tokens from the Anthropic API excludes cached tokens — cache read
  // and write tokens are billed separately at their own rates.
  const cacheRead  = usage.cacheReadInputTokens    ?? 0
  const cacheWrite = usage.cacheCreationInputTokens ?? 0
  const claudeCost =
    (usage.claudeInputTokens * PRICE_OPUS_INPUT_PER_M  / 1_000_000) +
    (usage.claudeOutputTokens * PRICE_OPUS_OUTPUT_PER_M / 1_000_000) +
    (cacheRead  * PRICE_OPUS_CACHE_READ_PER_M  / 1_000_000) +
    (cacheWrite * PRICE_OPUS_CACHE_WRITE_PER_M / 1_000_000)
  const sttCost   = (usage.sttSeconds / 3600) * PRICE_STT_PER_HOUR
  const ttsCost   = (usage.ttsChars   / 1000) * PRICE_TTS_PER_K_CHARS
  const totalUsd  = claudeCost + sttCost + ttsCost

  // Apply markup; convert to integer credits (floor to 1)
  const credits = Math.max(1, Math.round(totalUsd * MARKUP_RATIO * CREDITS_PER_DOLLAR))
  const microdollars = Math.round(totalUsd * 1_000_000)
  const now = nowSec()

  const usageId  = newId()
  const ledgerId = newId()

  await db.batch([
    db
      .prepare(
        `INSERT INTO turn_usage
           (id, user_id, conversation_id, language, claude_model,
            claude_input_tokens, claude_output_tokens,
            cache_read_input_tokens, cache_creation_input_tokens,
            tts_chars, tts_model, stt_seconds, stt_model,
            user_speech_seconds, iris_speech_seconds, turn_wall_seconds,
            treatment,
            provider_cost_microdollars, credits_charged, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        usageId, userId, conversationId ?? null, language ?? null,
        usage.claudeModel, usage.claudeInputTokens, usage.claudeOutputTokens,
        cacheRead, cacheWrite,
        usage.ttsChars, usage.ttsModel ?? null, usage.sttSeconds, usage.sttModel ?? null,
        usage.userSpeechSeconds ?? 0,
        usage.irisSpeechSeconds ?? 0,
        usage.turnWallSeconds   ?? 0,
        usage.treatment ?? 'C',
        microdollars, credits, now,
      ),
    db
      .prepare(
        `INSERT INTO credit_ledger
           (id, user_id, type, credits, source, conversation_id, created_at)
         VALUES (?, ?, 'debit', ?, 'turn', ?, ?)`,
      )
      .bind(ledgerId, userId, -credits, conversationId ?? null, now),
  ])

  // Best-effort: reduce lot remaining_credits (FIFO — purchased lots only).
  // This is for 12-month refund accounting; balance truth is the ledger SUM.
  reduceLotBalance(db, userId, credits).catch((err) =>
    console.warn('[iris billing] lot FIFO update failed:', err),
  )

  return credits
}

/**
 * Reduce remaining_credits across purchased lots FIFO (oldest first).
 *
 * Credit spend order: free (welcome + promo) credits are consumed first.
 * Purchased lots are only drawn down after the free balance is exhausted.
 *
 * How it works:
 *   total_debits (including this turn) are already in the ledger when this
 *   runs. We compute remaining_free = MAX(0, free_grants - prior_debits)
 *   where prior_debits = total_debits - creditsToDebit. Any amount of this
 *   turn that exceeds remaining_free is drawn from purchased lots FIFO.
 */
export async function reduceLotBalance(
  db: D1Database,
  userId: string,
  creditsToDebit: number,
): Promise<void> {
  // Single query: free grants and total debits (including this turn)
  const row = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN source IN ('welcome','promo') THEN credits ELSE 0 END) AS free_grants,
         ABS(SUM(CASE WHEN credits < 0 THEN credits ELSE 0 END)) AS total_debits
       FROM credit_ledger WHERE user_id = ?`,
    )
    .bind(userId)
    .first<{ free_grants: number | null; total_debits: number | null }>()

  const freeGrants   = row?.free_grants  ?? 0
  const totalDebits  = row?.total_debits ?? 0

  // Debits before this turn. Remaining free = what wasn't yet spent.
  const priorDebits   = totalDebits - creditsToDebit
  const remainingFree = Math.max(0, freeGrants - priorDebits)

  // Only the portion of this turn that exceeds free credits touches lots.
  let lotDebit = Math.max(0, creditsToDebit - remainingFree)
  if (lotDebit <= 0) return

  // Reduce across lots FIFO (oldest purchase first)
  const lots = await db
    .prepare(
      `SELECT id, remaining_credits FROM credit_lots
       WHERE user_id = ? AND refunded_at IS NULL AND remaining_credits > 0
       ORDER BY purchased_at ASC`,
    )
    .bind(userId)
    .all<{ id: string; remaining_credits: number }>()

  for (const lot of lots.results ?? []) {
    if (lotDebit <= 0) break
    const take = Math.min(lotDebit, lot.remaining_credits)
    await db
      .prepare('UPDATE credit_lots SET remaining_credits = remaining_credits - ? WHERE id = ?')
      .bind(take, lot.id)
      .run()
    lotDebit -= take
  }
}

// ---- Stripe Checkout ----

/**
 * Creates a Stripe Checkout session for a pack or custom amount.
 *
 * For packs: price comes from PACKS constant.
 * For custom: amount_cents must be in [CUSTOM_MIN_CENTS, CUSTOM_MAX_CENTS].
 *
 * Returns the session URL to redirect the client to.
 */
export async function createCheckoutSession(
  env: BillingEnv,
  pack: PackId | 'custom',
  userId: string,
  amountCents: number | undefined, // required for custom
  successUrl: string,
  cancelUrl: string,
): Promise<{ url: string; sessionId: string }> {
  const key = env.STRIPE_SECRET_KEY
  if (!key) throw new Error('STRIPE_SECRET_KEY not configured')

  let unitAmount: number
  let productName: string
  let credits: number
  let source: string

  if (pack === 'custom') {
    if (!amountCents || amountCents < CUSTOM_MIN_CENTS || amountCents > CUSTOM_MAX_CENTS) {
      throw new Error(`Custom amount must be between $${CUSTOM_MIN_CENTS / 100} and $${CUSTOM_MAX_CENTS / 100}`)
    }
    unitAmount  = amountCents
    credits     = amountCents * (CREDITS_PER_DOLLAR / 100)
    productName = `${credits.toLocaleString()} iris credits`
    source      = 'custom'
  } else {
    const p    = PACKS[pack]
    unitAmount  = p.amount_cents
    credits     = p.credits
    productName = `${p.label} iris credits`
    source      = pack
  }

  // Build form-encoded body for Stripe REST API
  // metadata goes on both the session AND the payment_intent so both
  // checkout.session.completed and payment_intent.succeeded carry it.
  const body = new URLSearchParams({
    mode:                                       'payment',
    success_url:                                successUrl,
    cancel_url:                                 cancelUrl,
    'line_items[0][quantity]':                  '1',
    'line_items[0][price_data][currency]':      'usd',
    'line_items[0][price_data][unit_amount]':   String(unitAmount),
    'line_items[0][price_data][product_data][name]': productName,
    // Digital goods tax code — required because Stripe Managed Payments
    // (Stripe Tax) is enabled on this account. txcd_10402000 = general
    // digital goods / online services (non-subscription).
    'line_items[0][price_data][product_data][tax_code]': 'txcd_10402000',
    // Session-level metadata (for checkout.session.completed)
    'metadata[user_id]':                        userId,
    'metadata[pack]':                           source,
    'metadata[credits]':                        String(credits),
    // PI-level metadata (for payment_intent.succeeded)
    'payment_intent_data[metadata][user_id]':   userId,
    'payment_intent_data[metadata][pack]':      source,
    'payment_intent_data[metadata][credits]':   String(credits),
    // Note: payment_intent_data[statement_descriptor] is incompatible with
    // Managed Payments (enabled on this account). The account-level statement
    // descriptor ('ASKIRIS') already shows on bank statements.
  })

  const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method:  'POST',
    headers: {
      Authorization:  `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  })

  if (!resp.ok) {
    const err = await resp.text()
    throw new Error(`Stripe checkout session failed (${resp.status}): ${err}`)
  }

  const session = await resp.json() as { id: string; url: string }
  return { url: session.url, sessionId: session.id }
}

// ---- Stripe Webhook ----

/**
 * Verifies a Stripe webhook signature and processes the event.
 * Returns true if the event was handled, false if it was ignored.
 * Throws on signature verification failure or Stripe API error.
 */
export async function handleStripeWebhook(
  env: BillingEnv,
  rawBody: string,
  sigHeader: string,
): Promise<boolean> {
  const secret = env.STRIPE_WEBHOOK_SECRET
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET not configured')

  // Verify signature (Stripe uses HMAC-SHA256 with the raw body)
  const verified = await verifyStripeSignature(rawBody, sigHeader, secret)
  if (!verified) throw new Error('Invalid Stripe webhook signature')

  const event = JSON.parse(rawBody) as { type: string; data: { object: Record<string, unknown> } }

  if (event.type === 'checkout.session.completed') {
    // Primary handler: fires when user completes Stripe Checkout.
    // payment_status must be 'paid' — async methods (bank transfers) may
    // fire 'unpaid' first; credit grant happens when payment_intent.succeeded
    // fires for those cases.
    const session = event.data.object as {
      id: string
      payment_intent: string | null
      payment_status: string
      metadata: { user_id?: string; credits?: string; pack?: string }
    }
    if (session.payment_status !== 'paid') return false

    const userId  = session.metadata.user_id
    const credits = parseInt(session.metadata.credits ?? '0', 10)
    const source  = session.metadata.pack ?? 'custom'
    const piId    = session.payment_intent

    if (!userId || !credits || !piId) {
      console.warn('[iris billing] checkout.session.completed: missing fields', session.id)
      return false
    }
    return grantPurchase(env.DB, piId, userId, source, credits)
  }

  if (event.type === 'payment_intent.succeeded') {
    // Fallback / async-payment handler. For card payments this fires
    // milliseconds after checkout.session.completed — grantPurchase is
    // idempotent so a double-fire is a safe no-op.
    const pi = event.data.object as {
      id: string
      metadata: { user_id?: string; credits?: string; pack?: string }
    }
    const userId  = pi.metadata.user_id
    const credits = parseInt(pi.metadata.credits ?? '0', 10)
    const source  = pi.metadata.pack ?? 'custom'

    if (!userId || !credits) {
      console.warn('[iris billing] payment_intent.succeeded: missing metadata', pi.id)
      return false
    }
    return grantPurchase(env.DB, pi.id, userId, source, credits)
  }

  if (event.type === 'charge.refunded') {
    // Refund handler: mark lots as refunded so the 12-month refund
    // accounting reflects the return. Debit any remaining unspent lot
    // credits from the ledger.
    const charge = event.data.object as {
      id: string
      payment_intent: string | null
      amount_refunded: number
      refunded: boolean
    }
    if (!charge.payment_intent) return false
    await processRefund(env.DB, charge.payment_intent, charge.amount_refunded)
    return true
  }

  return false
}

/**
 * Idempotently grant purchased credits + insert lot. Returns true on first
 * grant. piId is a Stripe payment intent, or 'apple:<transactionId>'.
 */
export async function grantPurchase(
  db: D1Database,
  piId: string,
  userId: string,
  source: string,
  credits: number,
): Promise<boolean> {
  const lotId = newId()
  const now   = nowSec()

  // credit_lots.source allows only the web pack ids and 'custom' (CHECK in
  // 0017_billing.sql). An Apple lot is known by its 'apple:' payment id.
  const lotSource = piId.startsWith('apple:') ? 'custom' : source

  // Insert lot (idempotent via UNIQUE stripe_payment_intent_id)
  await db
    .prepare(
      `INSERT OR IGNORE INTO credit_lots
         (id, user_id, source, stripe_payment_intent_id, amount_credits, remaining_credits,
          purchased_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(lotId, userId, lotSource, piId, credits, credits, now, now)
    .run()

  // Resolve actual lot id (may already exist on duplicate webhook)
  const existing = await db
    .prepare('SELECT id FROM credit_lots WHERE stripe_payment_intent_id = ?')
    .bind(piId)
    .first<{ id: string }>()
  const resolvedLotId = existing?.id ?? lotId

  // Grant credits (idempotent via unique index on stripe_payment_intent_id)
  return grantCredits(db, userId, source, credits, piId, resolvedLotId)
}

/** Mark a lot as refunded and debit any remaining credits from the ledger. */
export async function processRefund(
  db: D1Database,
  piId: string,
  amountRefundedCents: number,
): Promise<void> {
  const lot = await db
    .prepare(
      `SELECT id, user_id, remaining_credits FROM credit_lots
       WHERE stripe_payment_intent_id = ? AND refunded_at IS NULL`,
    )
    .bind(piId)
    .first<{ id: string; user_id: string; remaining_credits: number }>()
  if (!lot) return // already refunded or unknown PI

  const now = nowSec()
  // Mark lot refunded
  await db
    .prepare('UPDATE credit_lots SET refunded_at = ?, remaining_credits = 0 WHERE id = ?')
    .bind(now, lot.id)
    .run()

  // Debit any remaining unspent credits from ledger
  if (lot.remaining_credits > 0) {
    const ledgerId = newId()
    await db
      .prepare(
        `INSERT INTO credit_ledger
           (id, user_id, type, credits, source, lot_id, created_at)
         VALUES (?, ?, 'refund', ?, ?, ?, ?)`,
      )
      .bind(ledgerId, lot.user_id, -lot.remaining_credits, piId.startsWith('apple:') ? 'apple_refund' : 'refund', lot.id, now)
      .run()
    console.info(
      `[iris billing] refund processed: lot ${lot.id} user ${lot.user_id} ` +
      `-${lot.remaining_credits} credits ($${amountRefundedCents / 100} refunded)`,
    )
  }
}

// ---- Stripe signature verification ----

const STRIPE_SIGNATURE_TOLERANCE_S = 300 // 5 minutes

async function verifyStripeSignature(
  payload: string,
  header: string,
  secret: string,
): Promise<boolean> {
  try {
    // Parse t= and v1= from the Stripe-Signature header
    const parts = Object.fromEntries(
      header.split(',').map((p) => {
        const [k, ...v] = p.split('=')
        return [k.trim(), v.join('=')]
      }),
    )
    const timestamp  = parts['t']
    const v1Received = parts['v1']
    if (!timestamp || !v1Received) return false

    // Reject events older than 5 minutes (replay attack prevention)
    const eventAge = Math.abs(Date.now() / 1000 - parseInt(timestamp, 10))
    if (eventAge > STRIPE_SIGNATURE_TOLERANCE_S) {
      console.warn(`[iris billing] stale webhook timestamp (age ${eventAge}s)`)
      return false
    }

    const signed = `${timestamp}.${payload}`
    const key    = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const sigBuf  = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed))
    const sigHex  = Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    return sigHex === v1Received
  } catch {
    return false
  }
}

// ---- Billing page data ----

export type BillingActivityFilter = 'all' | 'use' | 'top'

export interface BillingActivity {
  id: string
  type: 'grant' | 'topup' | 'debit' | 'refund'
  credits: number
  source: string
  conversation_id: string | null
  created_at: number
  /**
   * iris-live-webrtc: the call breakdown for a 'live_call' debit, from
   * live_calls (design.iris-live-webrtc~dd89c0cf, Q5). Absent otherwise.
   */
  call?: LiveCallBreakdown
}

/** Minutes and seconds of one settled live call (live_calls row). */
export interface LiveCallBreakdown {
  call_seconds: number
  /** Speaking and listening: ElevenLabs' "voice" (active) minutes. */
  voice_min: number
  /** Pauses over 10 s, charged at one twentieth of the rate. */
  silence_min: number
  iris_speaking_s: number
  replies: number
  reply_credits: number
}

export interface MonthUsage {
  tts_credits:      number
  claude_credits:   number
  stt_credits:      number
  total_credits:    number
}

export interface ActivityCounts {
  all: number
  use: number
  top: number
}

/** Rolling-median stats derived from real T1 usage. */
export interface RollingStats {
  /** Median credits charged per T1 turn over the last 30 days. */
  credits_per_exchange:     number
  /** Median wall-clock seconds per T1 turn over the last 30 days. */
  seconds_per_exchange:     number
  /** Number of T1 turns used to compute the medians. */
  sample_size:              number
  /** True when fewer than 100 T1 turns existed and fallback constants apply. */
  is_fallback:              boolean
  /** Minutes of Iris TTS audio per 1,000 credits. Computed from
   *  SUM(iris_speech_seconds) / SUM(credits_charged) over rolling 30-day
   *  turns where iris_speech_seconds > 0. Does not include gaps, user
   *  speech, or server processing time. Falls back to
   *  MINUTES_PER_1000_CREDITS_FALLBACK (20) with no speech data. */
  minutes_per_1000_credits: number
  /** Number of turns with iris_speech_seconds > 0 used for the rate. */
  session_sample_size:      number
  /** Ratio of real conversation time to Iris speech time.
   *  real_time = sum of inter-turn gaps < 5 min within each conversation;
   *  ratio = total_real_secs / total_iris_speech_secs over rolling 30-day
   *  T1 turns. Falls back to REAL_CONV_RATIO_FALLBACK (3) with no data. */
  real_conversation_ratio:  number
}

export interface BillingPageData {
  balance:          number
  /** Dynamic label: "~N exchanges · about X min". */
  approx_label:     string
  /** Pack time labels keyed by pack id, web and Apple. */
  pack_labels:      Record<string, string>
  stats:            RollingStats
  month_usage:      MonthUsage
  activity_counts:  ActivityCounts  // total row counts (for filter chips)
  activity:         BillingActivity[]
  next_cursor:      number | null   // created_at of last row; null if no more
  has_more:         boolean
}

const ACTIVITY_PAGE_SIZE = 100
// Minimum T1 sample size before falling back to compile-time constants
const MIN_ROLLING_SAMPLE = 100

/**
 * Compute rolling median credits/turn and seconds/turn from real T1 turns
 * in the last 30 days.  Uses a SQLite percentile approximation via
 * ORDER BY + LIMIT/OFFSET (D1 has no MEDIAN aggregate).
 *
 * Seconds measure: sum of all three timing fields — turn_wall_seconds
 * (server processing), iris_speech_seconds (TTS audio duration), and
 * user_speech_seconds (STT audio duration). This is the perceived turn
 * length from the user's perspective, not just server latency.
 * Production data 2026-12-11: avg wall=4.4s, iris=8.3s, user=1.9s → ~14.6s.
 * Using wall alone understated by ~3-4×.
 *
 * Median offset fix: the seconds query applies a `> 0` filter (rows without
 * timing data are excluded). The count used for OFFSET must use the same
 * WHERE clause; using the unfiltered n is off-centre once some rows have 0.
 *
 * Falls back to compile-time constants when fewer than MIN_ROLLING_SAMPLE T1
 * turns exist in the window.
 */
export async function getRollingStats(db: D1Database, nowOverride?: number): Promise<RollingStats> {
  const cutoff = (nowOverride ?? nowSec()) - 30 * 86400

  // Four parallel queries:
  //   credCountRow — T1 turn count for credits median (all T1 rows)
  //   secCountRow  — T1 turn count for seconds median (rows with timing data)
  //   speechRow    — SUM(iris_speech_seconds) / SUM(credits_charged) minutes rate
  //   ratioRow     — real conversation time ÷ Iris speech time (via LAG window fn)
  //
  // The speech rate query uses only Iris's TTS audio duration — not elapsed
  // session time, not user speech, not server processing time. This matches
  // the originator's definition: "1 minute of conversation = 1 minute of
  // generated Iris recordings" (2026-12-12).
  //
  // The ratio query computes: for each consecutive pair of turns in the same
  // conversation, the gap = created_at diff. Gaps < 5 min (300 s) count as
  // conversation time; gaps >= 5 min are breaks and are excluded. The ratio
  // is total_real_secs / total_iris_speech_secs (production 2026-12-12: ~3.3).
  const [credCountRow, secCountRow, speechRow, ratioRow] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM turn_usage
         WHERE treatment = 'T1' AND created_at >= ?`,
      )
      .bind(cutoff)
      .first<{ n: number | null }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM turn_usage
         WHERE treatment = 'T1' AND created_at >= ?
           AND (turn_wall_seconds + iris_speech_seconds + user_speech_seconds) > 0`,
      )
      .bind(cutoff)
      .first<{ n: number | null }>(),
    db
      .prepare(
        `SELECT
           SUM(iris_speech_seconds) * 1000.0 / SUM(credits_charged) / 60.0 AS rate,
           COUNT(*) AS n
         FROM turn_usage
         WHERE treatment = 'T1' AND created_at >= ? AND iris_speech_seconds > 0`,
      )
      .bind(cutoff)
      .first<{ rate: number | null; n: number | null }>(),
    db
      .prepare(
        `WITH ordered AS (
           SELECT conversation_id, created_at, iris_speech_seconds
           FROM turn_usage
           WHERE treatment = 'T1' AND created_at >= ?
         ),
         gaps AS (
           SELECT
             created_at - LAG(created_at) OVER (
               PARTITION BY conversation_id ORDER BY created_at
             ) AS gap_sec,
             iris_speech_seconds
           FROM ordered
         )
         SELECT
           SUM(CASE WHEN gap_sec > 0 AND gap_sec < 300 THEN gap_sec ELSE 0 END)
             AS total_real_secs,
           SUM(iris_speech_seconds) AS total_iris_speech_secs
         FROM gaps`,
      )
      .bind(cutoff)
      .first<{ total_real_secs: number | null; total_iris_speech_secs: number | null }>(),
  ])

  const nCred = credCountRow?.n ?? 0
  const nSec  = secCountRow?.n  ?? 0
  const minutesPer1000Credits = speechRow?.rate != null
    ? Math.round(speechRow.rate)
    : MINUTES_PER_1000_CREDITS_FALLBACK
  const sessionSampleSize = speechRow?.n ?? 0

  // Compute real conversation ratio: total_real_secs / total_iris_speech_secs.
  // Falls back to REAL_CONV_RATIO_FALLBACK when no iris speech data is available.
  const totalRealSecs  = ratioRow?.total_real_secs        ?? 0
  const totalIrisSecs  = ratioRow?.total_iris_speech_secs ?? 0
  const realConvRatio  = totalIrisSecs > 0
    ? totalRealSecs / totalIrisSecs
    : REAL_CONV_RATIO_FALLBACK

  if (nCred < MIN_ROLLING_SAMPLE) {
    return {
      credits_per_exchange:     CREDITS_PER_EXCHANGE_FALLBACK,
      seconds_per_exchange:     SECONDS_PER_EXCHANGE_FALLBACK,
      sample_size:              nCred,
      is_fallback:              true,
      minutes_per_1000_credits: minutesPer1000Credits,
      session_sample_size:      sessionSampleSize,
      real_conversation_ratio:  REAL_CONV_RATIO_FALLBACK,
    }
  }

  // SQLite median: row at position floor(n/2) when sorted ascending.
  // Each query uses its own n so the offset is correct for its own WHERE.
  const midCred = Math.floor(nCred / 2)
  const midSec  = Math.floor(nSec  / 2)

  const [credRow, secRow] = await Promise.all([
    db
      .prepare(
        `SELECT credits_charged AS v FROM turn_usage
         WHERE treatment = 'T1' AND created_at >= ?
         ORDER BY credits_charged ASC LIMIT 1 OFFSET ?`,
      )
      .bind(cutoff, midCred)
      .first<{ v: number | null }>(),
    nSec > 0
      ? db
          .prepare(
            `SELECT (turn_wall_seconds + iris_speech_seconds + user_speech_seconds) AS v
             FROM turn_usage
             WHERE treatment = 'T1' AND created_at >= ?
               AND (turn_wall_seconds + iris_speech_seconds + user_speech_seconds) > 0
             ORDER BY (turn_wall_seconds + iris_speech_seconds + user_speech_seconds) ASC
             LIMIT 1 OFFSET ?`,
          )
          .bind(cutoff, midSec)
          .first<{ v: number | null }>()
      : Promise.resolve(null),
  ])

  return {
    credits_per_exchange:     credRow?.v ?? CREDITS_PER_EXCHANGE_FALLBACK,
    seconds_per_exchange:     secRow?.v  ?? SECONDS_PER_EXCHANGE_FALLBACK,
    sample_size:              nCred,
    is_fallback:              false,
    minutes_per_1000_credits: minutesPer1000Credits,
    session_sample_size:      sessionSampleSize,
    real_conversation_ratio:  realConvRatio,
  }
}

type ActivityQueryRow = Omit<BillingActivity, 'call'> & {
  lc_call_seconds: number | null
  lc_voice_min: number | null
  lc_silence_min: number | null
  lc_iris_speaking_s: number | null
  lc_replies: number | null
  lc_reply_credits: number | null
}

export function activityFromRow(r: ActivityQueryRow): BillingActivity {
  const { lc_call_seconds, lc_voice_min, lc_silence_min, lc_iris_speaking_s, lc_replies, lc_reply_credits, ...row } = r
  if (row.source !== 'live_call' || lc_call_seconds == null) return row
  return {
    ...row,
    call: {
      call_seconds: lc_call_seconds,
      voice_min: lc_voice_min ?? 0,
      silence_min: lc_silence_min ?? 0,
      iris_speaking_s: lc_iris_speaking_s ?? 0,
      replies: lc_replies ?? 0,
      reply_credits: lc_reply_credits ?? 0,
    },
  }
}

/** Fetch one page of activity rows.  cursor = last seen created_at (exclusive). */
export async function getActivityPage(
  db: D1Database,
  userId: string,
  cursor?: number,
  filter?: BillingActivityFilter,
): Promise<{ rows: BillingActivity[]; next_cursor: number | null; has_more: boolean }> {
  const f = filter ?? 'all'
  const typeClause =
    f === 'use' ? `AND cl.type = 'debit'` :
    f === 'top' ? `AND cl.type != 'debit'` : ''
  const cursorClause = cursor ? 'AND cl.created_at < ?' : ''

  const bindings: (string | number)[] = [userId]
  if (cursor) bindings.push(cursor)
  bindings.push(ACTIVITY_PAGE_SIZE + 1)

  // A live call's debit row is 'livecall_<conversation_id>' (live-call-
  // billing.ts settleCall); join its live_calls row for the breakdown.
  const rows = await db
    .prepare(
      `SELECT cl.id, cl.type, cl.credits, cl.source, cl.conversation_id, cl.created_at,
              lc.call_seconds AS lc_call_seconds, lc.voice_min AS lc_voice_min,
              lc.silence_min AS lc_silence_min, lc.iris_speaking_s AS lc_iris_speaking_s,
              lc.replies AS lc_replies, lc.reply_credits AS lc_reply_credits
       FROM credit_ledger cl
       LEFT JOIN live_calls lc
         ON cl.source = 'live_call' AND lc.conversation_id = substr(cl.id, 10)
       WHERE cl.user_id = ? ${typeClause} ${cursorClause}
       ORDER BY cl.created_at DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<ActivityQueryRow>()

  const all = (rows.results ?? []).map(activityFromRow)
  const hasMore = all.length > ACTIVITY_PAGE_SIZE
  const page = all.slice(0, ACTIVITY_PAGE_SIZE)
  const nextCursor = hasMore ? page[page.length - 1].created_at : null
  return { rows: page, next_cursor: nextCursor, has_more: hasMore }
}

export async function getBillingPageData(
  db: D1Database,
  userId: string,
  opts: { cursor?: number; filter?: BillingActivityFilter } = {},
): Promise<BillingPageData> {
  const [balance, stats, usageRow, countsRow, activityPage] = await Promise.all([
    getBalance(db, userId),
    getRollingStats(db),
    // This month usage split from turn_usage
    (async () => {
      const start = getMonthStart()
      const r = await db
        .prepare(
          `SELECT
             SUM(tts_chars   * ? / 1000.0 * ? * ?) AS tts_credits,
             SUM((claude_input_tokens  * ? + claude_output_tokens * ?
                  + cache_read_input_tokens * ? + cache_creation_input_tokens * ?)
                 / 1000000.0 * ? * ?) AS claude_credits,
             SUM(stt_seconds / 3600.0  * ? * ? * ?)  AS stt_credits
           FROM turn_usage WHERE user_id = ? AND created_at >= ?`,
        )
        .bind(
          PRICE_TTS_PER_K_CHARS, MARKUP_RATIO, CREDITS_PER_DOLLAR,
          PRICE_OPUS_INPUT_PER_M, PRICE_OPUS_OUTPUT_PER_M,
          PRICE_OPUS_CACHE_READ_PER_M, PRICE_OPUS_CACHE_WRITE_PER_M,
          MARKUP_RATIO, CREDITS_PER_DOLLAR,
          PRICE_STT_PER_HOUR, MARKUP_RATIO, CREDITS_PER_DOLLAR,
          userId, start,
        )
        .first<{ tts_credits: number | null; claude_credits: number | null; stt_credits: number | null }>()
      return {
        tts_credits:    Math.round(r?.tts_credits    ?? 0),
        claude_credits: Math.round(r?.claude_credits ?? 0),
        stt_credits:    Math.round(r?.stt_credits    ?? 0),
      }
    })(),
    // Total counts per filter type (cheap COUNT query for filter chip labels)
    db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN type = 'debit' THEN 1 ELSE 0 END) AS use_count,
           SUM(CASE WHEN type != 'debit' THEN 1 ELSE 0 END) AS top_count
         FROM credit_ledger WHERE user_id = ?`,
      )
      .bind(userId)
      .first<{ total: number | null; use_count: number | null; top_count: number | null }>(),
    getActivityPage(db, userId, opts.cursor, opts.filter),
  ])

  const { credits_per_exchange, minutes_per_1000_credits } = stats

  // Balance label: "~N turns · ~N Iris voice minutes"
  // Uses always-minutes format (no hr/min conversion) with "Iris voice minutes" unit.
  const balanceTurns = Math.round(balance / credits_per_exchange)
  const balanceMins  = Math.round(balance * minutes_per_1000_credits / 1000)
  const approxLabel  = balance > 0
    ? `~${balanceTurns} turns · ~${balanceMins} Iris voice minutes`
    : 'No conversation credits remaining'

  // Per-pack labels (dynamic)
  const allPacks = [
    ...Object.entries(PACKS).map(([id, p]) => [id, p.credits] as const),
    ...Object.values(APPLE_PRODUCTS).map((p) => [p.pack, p.credits] as const),
  ]
  const packLabels = Object.fromEntries(
    allPacks.map(([id, credits]) => [
      id,
      creditsToLabel(credits, credits_per_exchange, minutes_per_1000_credits),
    ]),
  )

  return {
    balance,
    approx_label: approxLabel,
    pack_labels:  packLabels,
    stats,
    month_usage: {
      ...usageRow,
      total_credits: usageRow.tts_credits + usageRow.claude_credits + usageRow.stt_credits,
    },
    activity_counts: {
      all: countsRow?.total    ?? 0,
      use: countsRow?.use_count ?? 0,
      top: countsRow?.top_count ?? 0,
    },
    activity: activityPage.rows,
    next_cursor: activityPage.next_cursor,
    has_more: activityPage.has_more,
  }
}

function getMonthStart(): number {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCHours(0, 0, 0, 0)
  return Math.floor(d.getTime() / 1000)
}

// ---- 12-month unused-credit refund job ----

/** 12 months in seconds (365 days). */
const TWELVE_MONTHS_SECS = 365 * 24 * 60 * 60

/**
 * Minimum refund amount in credits (= cents).
 * Stripe requires >= $0.50 (50 cents) per refund for most currencies.
 */
const MIN_REFUND_CREDITS = 50

export interface ExpiredCreditRefundResult {
  processed: number  // lots successfully refunded
  skipped:   number  // lots skipped (< minimum, etc.)
  failed:    number  // lots for which the Stripe refund call failed
}

/**
 * Finds all purchased credit lots that are 12+ months old with unused
 * credits and issues Stripe refunds for each. Called from the Worker's
 * scheduled handler (daily cron).
 *
 * Lots bought through Apple are left alone: only Apple can refund them.
 *
 * Idempotent: lots already refunded (refunded_at IS NOT NULL) are not
 * re-processed. The lot and ledger updates happen atomically after each
 * successful Stripe refund — a crash between the Stripe call and the DB
 * write is safe because the cron will re-query the same lot (refunded_at
 * still NULL) and attempt the refund again; Stripe handles duplicate
 * refund attempts gracefully (returns the existing refund object).
 *
 * @param env - billing env with STRIPE_SECRET_KEY and DB
 * @param opts.fetchOverride - replace global fetch (for unit tests)
 * @param opts.nowOverride   - override current unix timestamp (for tests)
 */
export async function runExpiredCreditRefunds(
  env: BillingEnv,
  opts: {
    fetchOverride?: typeof globalThis.fetch
    nowOverride?: number
  } = {},
): Promise<ExpiredCreditRefundResult> {
  const key = env.STRIPE_SECRET_KEY
  if (!key) {
    console.warn('[iris billing] runExpiredCreditRefunds: STRIPE_SECRET_KEY not set, skipping')
    return { processed: 0, skipped: 0, failed: 0 }
  }

  const fetcher = opts.fetchOverride ?? globalThis.fetch
  const now = opts.nowOverride ?? nowSec()
  const cutoff = now - TWELVE_MONTHS_SECS

  // Fetch all eligible lots: purchased >= 12 months ago, still have credits
  const lotsRes = await env.DB
    .prepare(
      `SELECT id, user_id, stripe_payment_intent_id, amount_credits, remaining_credits, purchased_at
       FROM credit_lots
       WHERE refunded_at IS NULL
         AND remaining_credits > 0
         AND stripe_payment_intent_id IS NOT NULL
         AND stripe_payment_intent_id NOT LIKE 'apple:%'  -- Apple refunds its own sales
         AND purchased_at <= ?
       ORDER BY purchased_at ASC`,
    )
    .bind(cutoff)
    .all<{
      id: string
      user_id: string
      stripe_payment_intent_id: string
      amount_credits: number
      remaining_credits: number
      purchased_at: number
    }>()

  const lots = lotsRes.results ?? []
  console.info(
    `[iris billing] 12-month refund job: ${lots.length} lot(s) eligible (cutoff ${new Date(cutoff * 1000).toISOString()})`,
  )

  let processed = 0
  let skipped   = 0
  let failed    = 0

  for (const lot of lots) {
    // 1 credit = 1 cent, so remaining_credits = refund amount in cents
    const refundCents = lot.remaining_credits

    if (refundCents < MIN_REFUND_CREDITS) {
      console.info(
        `[iris billing] 12-month refund: lot ${lot.id} skipped (` +
        `${refundCents}¢ < ${MIN_REFUND_CREDITS}¢ minimum)`,
      )
      skipped++
      continue
    }

    // Issue Stripe refund
    let refundId: string
    try {
      const resp = await fetcher('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        headers: {
          Authorization:  `Bearer ${key}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          payment_intent: lot.stripe_payment_intent_id,
          amount:         String(refundCents),
          // Label so it appears in Stripe Dashboard
          'metadata[reason]': '12mo_unused_credits',
          'metadata[lot_id]': lot.id,
        }).toString(),
      })

      if (!resp.ok) {
        const errText = await resp.text()
        console.error(
          `[iris billing] 12-month refund: lot ${lot.id} Stripe error ` +
          `(${resp.status}): ${errText}`,
        )
        failed++
        continue
      }

      const refundObj = await resp.json() as { id: string }
      refundId = refundObj.id
    } catch (err) {
      console.error(`[iris billing] 12-month refund: lot ${lot.id} fetch error:`, err)
      failed++
      continue
    }

    // Atomically mark lot refunded + debit credits from ledger
    try {
      const ledgerId = newId()
      await env.DB.batch([
        env.DB
          .prepare(
            'UPDATE credit_lots SET refunded_at = ?, remaining_credits = 0 WHERE id = ?',
          )
          .bind(now, lot.id),
        env.DB
          .prepare(
            `INSERT INTO credit_ledger
               (id, user_id, type, credits, source, lot_id, created_at)
             VALUES (?, ?, 'refund', ?, 'refund_12mo', ?, ?)`,
          )
          .bind(ledgerId, lot.user_id, -lot.remaining_credits, lot.id, now),
      ])
    } catch (err) {
      // DB write failed after successful Stripe refund. The lot still has
      // refunded_at = NULL so the next cron run will retry. Stripe will
      // return the existing refund object — no double charge.
      console.error(
        `[iris billing] 12-month refund: lot ${lot.id} DB write failed ` +
        `(Stripe refund ${refundId} issued):`,
        err,
      )
      failed++
      continue
    }

    console.info(
      `[iris billing] 12-month refund: lot ${lot.id} user ${lot.user_id} ` +
      `refunded ${refundCents}¢ (${lot.remaining_credits} credits) via ${refundId}`,
    )
    processed++
  }

  console.info(
    `[iris billing] 12-month refund job done: ` +
    `processed=${processed} skipped=${skipped} failed=${failed}`,
  )
  return { processed, skipped, failed }
}

// ---- Out-of-credits friendly messages ----

export const OUT_OF_CREDITS_MSG = {
  en: "You've run out of credits. Visit Billing to top up.",
  de: 'Dir sind die Credits ausgegangen. Gehe zu Abrechnung, um aufzuladen.',
}
