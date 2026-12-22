/* @scry.entry
id: code.iris-live-call-billing~63687af2
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:billing", "billing", "topic:webrtc", "webrtc", "topic:elevenlabs", "elevenlabs", "weblab:iris-live-webrtc", "live-calls", "call-minutes"]
summary: >
  iris-live-webrtc unit 2: call-minute billing. A live_calls row per
  go-live session (written at session mint); the page reports the
  ElevenLabs conversation ID on connect and asks to settle on hang-up;
  settling reads ElevenLabs' own per-call charge (charging.platform_price,
  voice and silence buckets) and writes one credit_ledger debit
  'livecall_<conversation_id>' at 2.5x. A cron sweep settles calls whose
  page never reported the end and finds unreported conversations by the
  ElevenLabs user_id (= call id). In-call preflight holds the call's
  unsettled time at the active rate (20 credits/min). Replies on this
  path are Claude-only (turnAudioUsage). Also: weighted call minutes,
  silence 5 percent, platform_price, settle sweep, liveCallPreflight,
  callChargeFromConversation, sweepLiveCalls, call-start, call-end.
rationale: >
  Charges what ElevenLabs bills for the call (talking time at the full
  rate, pauses over 10 s at 5%) instead of a per-turn audio estimate,
  with a guard so a learner cannot run a call past their balance.
applies: >
  changing iris live-webrtc billing, debugging a live call charge,
  settling ElevenLabs conversations, building the call breakdown display
seeded_questions:
  - "How are iris live WebRTC calls charged?"
  - "iris live_calls settle ElevenLabs platform_price"
  - "Why was a live call not charged?"
  - "How does the in-call balance guard work?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

import type { Env } from './tools/shared'
import { getCurrentUser, nowSec } from './auth'
import { preflightCheck, reduceLotBalance, isE2EBillingBypass } from './billing'
import { PREFLIGHT_MIN_CREDITS } from '../shared/billing-constants'

export const LIVE_CALL_START_PATH = '/api/live-webrtc/call-start'
export const LIVE_CALL_END_PATH = '/api/live-webrtc/call-end'
/** GET ?id=<call_id>: the settled breakdown for the "Call ended" notice. */
export const LIVE_CALL_SUMMARY_PATH = '/api/live-webrtc/call'

const EL_BASE = 'https://api.elevenlabs.io'
const MARKUP_RATIO = 2.5
const CREDITS_PER_DOLLAR = 100
/** ElevenLabs Agents rates, verified 2026-12-16 (design doc, Q2). */
export const ACTIVE_USD_PER_MIN = 0.08
export const SILENCE_USD_PER_MIN = 0.004
/** Worst-case hold while a call is open: the active rate at 2.5x. */
export const ACTIVE_CREDITS_PER_MIN = Math.round(ACTIVE_USD_PER_MIN * MARKUP_RATIO * CREDITS_PER_DOLLAR)
/** The agent's max_duration_seconds. */
export const MAX_CALL_SECONDS = 7200
/** A session with no ElevenLabs conversation after this is closed at 0. */
const NO_CONVERSATION_AFTER_S = 3 * 60 * 60

/**
 * What Iris says when a live-webrtc reply is blocked for credits; the
 * page ends the call after it (same words as CreditNotice).
 */
export const LIVE_OUT_OF_CREDITS_LINE = "You're out of credits. Top up to keep talking with Iris."
/** Spoken-line allowance before the page hangs up. */
export const LIVE_END_AFTER_MS = 6_000

/** Call id = the session token's tail (the DO's session key). */
export function callIdFromSessionToken(token: string): string {
  return token.slice(-16)
}

// ---- Pure helpers (unit-tested) ----

export interface CallCharge {
  usd: number
  credits: number
  callSeconds: number
  voiceMin: number
  silenceMin: number
  irisSpeakingS: number
}

type Bucket = { quantity?: unknown; price?: unknown }
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/**
 * ElevenLabs conversation detail -> our charge, or null while ElevenLabs
 * has not finished the call (status not done/failed). USD is ElevenLabs'
 * own platform_price; else the sum of the bucket prices; else the bucket
 * minutes at the verified rates.
 */
export function callChargeFromConversation(d: unknown): CallCharge | null {
  const conv = (d ?? {}) as { status?: unknown; metadata?: Record<string, unknown> }
  if (conv.status !== 'done' && conv.status !== 'failed') return null
  const meta = conv.metadata ?? {}
  const ch = (meta.charging ?? {}) as Record<string, unknown>
  const cats = (((ch.platform_usage ?? {}) as Record<string, unknown>).category_usage ?? {}) as Record<string, Bucket>
  const voice = cats.voice ?? {}
  const silence = cats.silence ?? {}
  const voiceMin = num(voice.quantity)
  const silenceMin = num(silence.quantity)
  let usd = num(ch.platform_price)
  if (usd <= 0) usd = num(voice.price) + num(silence.price)
  if (usd <= 0) usd = voiceMin * ACTIVE_USD_PER_MIN + silenceMin * SILENCE_USD_PER_MIN
  const tts = (ch.tts_usage ?? {}) as Record<string, unknown>
  return {
    usd,
    credits: Math.round(usd * MARKUP_RATIO * CREDITS_PER_DOLLAR),
    callSeconds: num(meta.call_duration_secs),
    voiceMin,
    silenceMin,
    irisSpeakingS: num(tts.total_audio_output_seconds),
  }
}

export interface OpenCall {
  conversation_id: string | null
  started_at: number
  ended_at: number | null
}

/**
 * Credits held for calls not yet settled: connected time at the active
 * rate (worst case), capped at the agent's max duration. A session that
 * never reported a conversation (did not connect) holds nothing.
 */
export function heldCredits(calls: OpenCall[], nowS: number): number {
  let held = 0
  for (const c of calls) {
    if (!c.conversation_id) continue
    const end = c.ended_at ?? nowS
    const secs = Math.min(Math.max(0, end - c.started_at), MAX_CALL_SECONDS)
    held += Math.ceil((secs / 60) * ACTIVE_CREDITS_PER_MIN)
  }
  return held
}

/**
 * Audio usage a turn is charged for. ElevenLabs' call minutes already
 * cover listening and speaking on the live-webrtc path, so its replies are
 * Claude-only; every other path is unchanged.
 */
export function turnAudioUsage(
  sttModel: string, ttsChars: number, sttSeconds: number,
): { ttsChars: number; sttSeconds: number } {
  if (sttModel === 'elevenlabs_convai_webrtc') return { ttsChars: 0, sttSeconds: 0 }
  return { ttsChars, sttSeconds }
}

// ---- D1 ----

export async function recordCallSession(db: D1Database, callId: string, userId: string, nowS = nowSec()): Promise<void> {
  await db
    .prepare('INSERT OR IGNORE INTO live_calls (id, user_id, started_at) VALUES (?, ?, ?)')
    .bind(callId, userId, nowS)
    .run()
}

/** Count one charged reply (and its credits) against the session's call. */
export async function recordLiveReply(db: D1Database, callId: string, credits: number): Promise<void> {
  if (!callId) return
  await db
    .prepare('UPDATE live_calls SET replies = replies + 1, reply_credits = reply_credits + ? WHERE id = ?')
    .bind(credits, callId)
    .run()
}

/** preflightCheck minus the credits held for the user's open calls. */
export async function liveCallPreflight(
  db: D1Database, userId: string, nowS = nowSec(),
): Promise<{ ok: boolean; balance: number; held: number }> {
  const pf = await preflightCheck(db, userId)
  const rows = await db
    .prepare('SELECT conversation_id, started_at, ended_at FROM live_calls WHERE user_id = ? AND settled_at IS NULL')
    .bind(userId)
    .all<OpenCall>()
  const held = heldCredits(rows.results ?? [], nowS)
  // E2E accounts bypass the block in preflightCheck; keep that.
  if (isE2EBillingBypass(userId)) return { ok: true, balance: pf.balance, held }
  return { ok: pf.balance - held >= PREFLIGHT_MIN_CREDITS, balance: pf.balance, held }
}

// ---- ElevenLabs ----

function elKey(env: Env): string {
  return env.IRIS_LIVE_EL_API_KEY ?? env.ELEVENLABS_API_KEY
}

async function fetchConversation(env: Env, conversationId: string): Promise<unknown> {
  const r = await fetch(`${EL_BASE}/v1/convai/conversations/${encodeURIComponent(conversationId)}`, {
    headers: { 'xi-api-key': elKey(env) },
  })
  if (!r.ok) throw new Error(`conversation_${r.status}`)
  return r.json()
}

/** The agent's conversation started with ElevenLabs user_id = callId, if any. */
async function findConversationForCall(env: Env, callId: string): Promise<string | null> {
  if (!env.IRIS_LIVE_AGENT_ID) return null
  const q = `agent_id=${encodeURIComponent(env.IRIS_LIVE_AGENT_ID)}&user_id=${encodeURIComponent(callId)}&page_size=5`
  const r = await fetch(`${EL_BASE}/v1/convai/conversations?${q}`, { headers: { 'xi-api-key': elKey(env) } })
  if (!r.ok) throw new Error(`conversations_${r.status}`)
  const d = await r.json() as { conversations?: Array<{ conversation_id?: string }> }
  return d.conversations?.[0]?.conversation_id ?? null
}

interface CallRow extends OpenCall {
  id: string
  user_id: string
}

export type SettleResult = 'settled' | 'pending' | 'no_conversation'

/** Settle one call from ElevenLabs' charge. Safe to run more than once. */
export async function settleCall(env: Env, row: CallRow, nowS = nowSec()): Promise<SettleResult> {
  const db = env.DB
  let convId = row.conversation_id
  if (!convId) {
    convId = await findConversationForCall(env, row.id)
    if (convId) {
      await db
        .prepare('UPDATE live_calls SET conversation_id = ? WHERE id = ? AND conversation_id IS NULL')
        .bind(convId, row.id)
        .run()
    } else if (row.ended_at !== null || nowS - row.started_at > NO_CONVERSATION_AFTER_S) {
      await db
        .prepare(`UPDATE live_calls SET settled_at = ?, credits = 0, last_error = 'no_conversation'
                  WHERE id = ? AND settled_at IS NULL`)
        .bind(nowS, row.id)
        .run()
      console.log(`[live-call] settled_no_conversation: call_id=${row.id}`)
      return 'no_conversation'
    } else {
      return 'pending'
    }
  }
  const charge = callChargeFromConversation(await fetchConversation(env, convId))
  if (!charge) {
    await db.prepare('UPDATE live_calls SET settle_attempts = settle_attempts + 1 WHERE id = ?').bind(row.id).run()
    return 'pending'
  }
  const res = await db.batch([
    db.prepare(
      `UPDATE live_calls SET settled_at = ?, call_seconds = ?, voice_min = ?, silence_min = ?,
         iris_speaking_s = ?, platform_usd_micro = ?, credits = ?, last_error = NULL
       WHERE id = ? AND settled_at IS NULL`,
    ).bind(
      nowS, charge.callSeconds, charge.voiceMin, charge.silenceMin, charge.irisSpeakingS,
      Math.round(charge.usd * 1_000_000), charge.credits, row.id,
    ),
    db.prepare(
      `INSERT OR IGNORE INTO credit_ledger (id, user_id, type, credits, source, created_at)
       SELECT ?, ?, 'debit', ?, 'live_call', ? WHERE ? > 0`,
    ).bind(`livecall_${convId}`, row.user_id, -charge.credits, nowS, charge.credits),
  ])
  const debited = (res[1]?.meta?.changes ?? 0) > 0
  if (debited) {
    reduceLotBalance(db, row.user_id, charge.credits).catch((err) =>
      console.warn('[live-call] lot FIFO update failed:', err),
    )
  }
  console.log(`[live-call] settled: call_id=${row.id} conversation_id=${convId} usd=${charge.usd.toFixed(5)} credits=${charge.credits} voice_min=${charge.voiceMin.toFixed(3)} silence_min=${charge.silenceMin.toFixed(3)} debited=${debited}`)
  return 'settled'
}

/** Cron: settle open calls (page closed without reporting, or still processing). */
export async function sweepLiveCalls(env: Env, nowS = nowSec()): Promise<void> {
  const rows = await env.DB
    .prepare(
      `SELECT id, user_id, conversation_id, started_at, ended_at FROM live_calls
       WHERE settled_at IS NULL AND (ended_at IS NOT NULL OR started_at < ?)
       ORDER BY started_at ASC LIMIT 25`,
    )
    // An open call is settled once its max duration has passed.
    .bind(nowS - MAX_CALL_SECONDS - 300)
    .all<CallRow>()
  for (const row of rows.results ?? []) {
    try {
      await settleCall(env, row, nowS)
    } catch (err) {
      console.warn(`[live-call] sweep settle failed: call_id=${row.id}`, err)
      await env.DB.prepare('UPDATE live_calls SET settle_attempts = settle_attempts + 1, last_error = ? WHERE id = ?')
        .bind(String((err as Error)?.message ?? err).slice(0, 200), row.id).run()
    }
  }
}

// ---- HTTP ----

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

async function callForRequest(request: Request, env: Env): Promise<{ row: CallRow; body: Record<string, unknown> } | Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const session = await getCurrentUser(env.DB, request)
  if (!session) return json({ error: 'unauthorized' }, 401)
  let body: Record<string, unknown>
  try { body = await request.json() as Record<string, unknown> }
  catch { return json({ error: 'bad_json' }, 400) }
  const callId = typeof body.call_id === 'string' ? body.call_id : ''
  const row = callId
    ? await env.DB
      .prepare('SELECT id, user_id, conversation_id, started_at, ended_at FROM live_calls WHERE id = ? AND user_id = ?')
      .bind(callId, session.user.id)
      .first<CallRow>()
    : null
  if (!row) return json({ error: 'unknown_call' }, 404)
  return { row, body }
}

/** POST /api/live-webrtc/call-start {call_id, conversation_id} */
export async function handleLiveCallStart(request: Request, env: Env): Promise<Response> {
  const got = await callForRequest(request, env)
  if (got instanceof Response) return got
  const convId = typeof got.body.conversation_id === 'string' ? got.body.conversation_id : ''
  if (!/^conv_[a-z0-9]{8,64}$/.test(convId)) return json({ error: 'bad_conversation_id' }, 400)
  const r = await env.DB
    .prepare('UPDATE live_calls SET conversation_id = ? WHERE id = ? AND conversation_id IS NULL')
    .bind(convId, got.row.id)
    .run()
    .catch((err) => { console.warn('[live-call] call-start update failed:', err); return null })
  console.log(`[live-call] call_start: call_id=${got.row.id} conversation_id=${convId} recorded=${(r?.meta?.changes ?? 0) > 0}`)
  return json({ ok: true })
}

/** POST /api/live-webrtc/call-end {call_id}: mark ended, settle in the background. */
export async function handleLiveCallEnd(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const got = await callForRequest(request, env)
  if (got instanceof Response) return got
  const nowS = nowSec()
  await env.DB.prepare('UPDATE live_calls SET ended_at = ? WHERE id = ? AND ended_at IS NULL').bind(nowS, got.row.id).run()
  const row: CallRow = { ...got.row, ended_at: got.row.ended_at ?? nowS }
  console.log(`[live-call] call_end: call_id=${row.id} seconds=${row.ended_at! - row.started_at}`)
  // ElevenLabs marks the conversation done a few seconds after hang-up.
  ctx.waitUntil((async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 5_000))
      try {
        const fresh = await env.DB
          .prepare('SELECT id, user_id, conversation_id, started_at, ended_at FROM live_calls WHERE id = ? AND settled_at IS NULL')
          .bind(row.id)
          .first<CallRow>()
        if (!fresh) return
        if ((await settleCall(env, fresh)) !== 'pending') return
      } catch (err) {
        console.warn(`[live-call] end settle failed: call_id=${row.id}`, err)
      }
    }
  })())
  return json({ ok: true })
}

// ---- Call summary (Q5: "Call ended" notice) ----

export interface CallSummaryRow {
  started_at?: number | null
  ended_at?: number | null
  settled_at: number | null
  call_seconds: number | null
  voice_min: number | null
  silence_min: number | null
  iris_speaking_s: number | null
  credits: number | null
  replies: number
  reply_credits: number
}

/**
 * The notice's numbers. `settled: false` until ElevenLabs' charge is in;
 * a call settled with no conversation (never connected) has no times.
 * total_credits = call credits + reply credits: everything the call cost.
 */
export function callSummary(row: CallSummaryRow): Record<string, unknown> {
  // Not settled: no ElevenLabs numbers yet. The reply charges are already
  // booked (Claude, per turn) and the wall time is known, so the page can
  // show estimates; nothing here is a billed amount.
  if (row.settled_at === null) {
    const wall = row.started_at != null && row.ended_at != null ? Math.max(0, row.ended_at - row.started_at) : null
    return { settled: false, wall_seconds: wall, replies: row.replies ?? 0, reply_credits: row.reply_credits ?? 0 }
  }
  return {
    settled: true,
    call_seconds: row.call_seconds,
    voice_min: row.voice_min,
    silence_min: row.silence_min,
    iris_speaking_s: row.iris_speaking_s,
    call_credits: row.credits ?? 0,
    replies: row.replies,
    reply_credits: row.reply_credits,
    total_credits: (row.credits ?? 0) + row.reply_credits,
  }
}

/** GET /api/live-webrtc/call?id=<call_id> (own calls only). */
export async function handleLiveCallSummary(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405)
  const session = await getCurrentUser(env.DB, request)
  if (!session) return json({ error: 'unauthorized' }, 401)
  const callId = new URL(request.url).searchParams.get('id') ?? ''
  const row = callId
    ? await env.DB
      .prepare(
        `SELECT started_at, ended_at, settled_at, call_seconds, voice_min, silence_min, iris_speaking_s, credits,
                replies, reply_credits
         FROM live_calls WHERE id = ? AND user_id = ?`,
      )
      .bind(callId, session.user.id)
      .first<CallSummaryRow>()
    : null
  if (!row) return json({ error: 'unknown_call' }, 404)
  // The learner's last chat message when the call ended, so the page can
  // keep the notice after it on reload (live user turns carry a client id,
  // history uses the D1 message id). rowid breaks same-second ties.
  const last = row.ended_at !== null
    ? await env.DB
      .prepare(
        `SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE c.user_id = ? AND m.created_at <= ?
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1`,
      )
      .bind(session.user.id, row.ended_at)
      .first<{ id: string }>()
      .catch(() => null)
    : null
  return json({ ...callSummary(row), last_message_id: last?.id ?? null })
}
