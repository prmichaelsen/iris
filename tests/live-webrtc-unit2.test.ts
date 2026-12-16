/**
 * iris-live-webrtc unit 2 (design.iris-live-webrtc~dd89c0cf, "Billing
 * formula (unit 2)"): calls are charged from ElevenLabs' own per-call
 * charge at 2.5x, replies on that path are Claude-only, open calls hold
 * credits at the active rate, and the normal live path's debit is
 * unchanged. Covers worker/live-call-billing.ts and migration 0091.
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  callChargeFromConversation, heldCredits, turnAudioUsage, settleCall,
  liveCallPreflight, recordCallSession, recordLiveReply, callIdFromSessionToken,
  sweepLiveCalls, ACTIVE_CREDITS_PER_MIN, MAX_CALL_SECONDS,
} from '../worker/live-call-billing'
import { debitTurn, type TurnUsage } from '../worker/billing'
import type { Env } from '../worker/tools/shared'

// ---- D1 shim ----

class D1Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T = unknown>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = unknown>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() { return this._run() }
  _run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
}

function billingDb(): { raw: Database.Database; d1: D1Database } {
  const raw = new Database(':memory:')
  raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, auto_comp_topup INTEGER);
    CREATE TABLE credit_ledger (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL,
      credits INTEGER NOT NULL, source TEXT NOT NULL, lot_id TEXT, stripe_payment_intent_id TEXT,
      conversation_id TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE credit_lots (id TEXT PRIMARY KEY, user_id TEXT, remaining_credits INTEGER,
      purchased_at INTEGER, refunded_at INTEGER, updated_at INTEGER);
    CREATE TABLE turn_usage (id TEXT PRIMARY KEY, user_id TEXT, conversation_id TEXT, language TEXT,
      claude_model TEXT, claude_input_tokens INTEGER, claude_output_tokens INTEGER,
      cache_read_input_tokens INTEGER, cache_creation_input_tokens INTEGER, tts_chars INTEGER,
      tts_model TEXT, stt_seconds REAL, stt_model TEXT, user_speech_seconds REAL,
      iris_speech_seconds REAL, turn_wall_seconds REAL, treatment TEXT,
      provider_cost_microdollars INTEGER, credits_charged INTEGER, created_at INTEGER);
    INSERT INTO users (id) VALUES ('u1');`)
  raw.exec(readFileSync(join(process.cwd(), 'migrations/0091_live_calls.sql'), 'utf-8'))
  const d1: unknown = {
    prepare(sql: string) { return new D1Stmt(raw, sql) },
    batch(stmts: D1Stmt[]) { return Promise.resolve(raw.transaction(() => stmts.map((s) => s._run()))()) },
  }
  return { raw, d1: d1 as D1Database }
}

function grant(raw: Database.Database, credits: number): void {
  raw.prepare(`INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
    VALUES (?, 'u1', 'grant', ?, 'promo', 0)`).run(`g${credits}${Math.random()}`, credits)
}

const balance = (raw: Database.Database): number =>
  (raw.prepare(`SELECT SUM(credits) AS b FROM credit_ledger WHERE user_id = 'u1'`).get() as { b: number }).b

// ElevenLabs GET /v1/convai/conversations/conv_1901m9y4eyavexpazh6zx2whn6az,
// trimmed to the fields we read (2026-12-16).
const DONE_CALL = {
  status: 'done',
  metadata: {
    call_duration_secs: 115,
    charging: {
      platform_price: 0.12220148510718717,
      platform_usage: { category_usage: {
        voice: { credits: 731, price: 0.12055784655486543, quantity: 1.5069730819358178 },
        silence: { credits: 10, price: 0.001643638552321742, quantity: 0.41090963808043546 },
      } },
      tts_usage: { total_audio_output_seconds: 13.017625 },
    },
  },
}

afterEach(() => { vi.unstubAllGlobals() })

describe('call charge from ElevenLabs', () => {
  it('uses platform_price at 2.5x and reads the three counts', () => {
    const c = callChargeFromConversation(DONE_CALL)!
    expect(c.credits).toBe(31) // 0.1222 x 2.5 x 100 = 30.55
    expect(c.callSeconds).toBe(115)
    expect(c.voiceMin).toBeCloseTo(1.507, 3)
    expect(c.silenceMin).toBeCloseTo(0.411, 3)
    expect(c.irisSpeakingS).toBeCloseTo(13.02, 2)
  })

  it('is null until ElevenLabs marks the call done', () => {
    expect(callChargeFromConversation({ ...DONE_CALL, status: 'processing' })).toBeNull()
    expect(callChargeFromConversation({ ...DONE_CALL, status: 'in-progress' })).toBeNull()
  })

  it('falls back to bucket prices, then to bucket minutes at the verified rates', () => {
    const noPrice = structuredClone(DONE_CALL) as typeof DONE_CALL
    noPrice.metadata.charging.platform_price = 0
    expect(callChargeFromConversation(noPrice)!.usd).toBeCloseTo(0.1222, 4)
    const noPrices = structuredClone(noPrice)
    noPrices.metadata.charging.platform_usage.category_usage.voice.price = 0
    noPrices.metadata.charging.platform_usage.category_usage.silence.price = 0
    // 1.507 x 0.08 + 0.411 x 0.004
    expect(callChargeFromConversation(noPrices)!.usd).toBeCloseTo(0.12220, 4)
  })

  it('an active minute is 20 credits, a quiet minute 1', () => {
    expect(ACTIVE_CREDITS_PER_MIN).toBe(20)
    const c = callChargeFromConversation({ status: 'done', metadata: { charging: {
      platform_usage: { category_usage: { voice: { quantity: 1 }, silence: { quantity: 1 } } },
    } } })!
    expect(c.credits).toBe(21)
  })
})

describe('held credits for open calls', () => {
  it('holds connected time at the active rate, capped at the max call', () => {
    expect(heldCredits([{ conversation_id: 'conv_a', started_at: 1000, ended_at: null }], 1090)).toBe(30)
    expect(heldCredits([{ conversation_id: 'conv_a', started_at: 1000, ended_at: 1060 }], 9999)).toBe(20)
    expect(heldCredits([{ conversation_id: 'conv_a', started_at: 0, ended_at: null }], 99_999))
      .toBe(MAX_CALL_SECONDS / 60 * 20)
  })

  it('a session that never connected holds nothing', () => {
    expect(heldCredits([{ conversation_id: null, started_at: 0, ended_at: null }], 600)).toBe(0)
  })
})

describe('reply debit: Claude-only on live-webrtc, normal path unchanged', () => {
  const usage = (stt: string): TurnUsage => {
    const audio = turnAudioUsage(stt, 300, 4)
    return {
      claudeModel: 'claude-opus-4-7', claudeInputTokens: 2000, claudeOutputTokens: 150,
      cacheReadInputTokens: 6000, cacheCreationInputTokens: 0,
      ttsChars: audio.ttsChars, ttsModel: 'eleven_v4_turbo', sttSeconds: audio.sttSeconds, sttModel: stt,
      treatment: 'T1',
    }
  }

  it('turnAudioUsage passes the normal path through untouched', () => {
    expect(turnAudioUsage('scribe_v2_realtime', 300, 4)).toEqual({ ttsChars: 300, sttSeconds: 4 })
    expect(turnAudioUsage('elevenlabs_convai_webrtc', 300, 4)).toEqual({ ttsChars: 0, sttSeconds: 0 })
  })

  it('the normal live debit is the same credits as before unit 2', async () => {
    const { d1 } = billingDb()
    // Pre-unit-2 formula: Claude + STT ($0.40/h) + TTS ($0.04/1k chars), x2.5, x100.
    const usd = 2000 * 5e-6 + 150 * 25e-6 + 6000 * 0.5e-6 + (4 / 3600) * 0.4 + 0.3 * 0.04
    expect(await debitTurn(d1, 'u1', 'c1', 'deu', usage('scribe_v2_realtime')))
      .toBe(Math.round(usd * 2.5 * 100))
  })

  it('a live-webrtc reply is charged for Claude tokens only', async () => {
    const { d1 } = billingDb()
    const claudeUsd = 2000 * 5e-6 + 150 * 25e-6 + 6000 * 0.5e-6
    expect(await debitTurn(d1, 'u1', 'c1', 'deu', usage('elevenlabs_convai_webrtc')))
      .toBe(Math.round(claudeUsd * 2.5 * 100))
  })
})

describe('settling a call', () => {
  const env = (d1: D1Database): Env => ({ DB: d1, ELEVENLABS_API_KEY: 'k', IRIS_LIVE_AGENT_ID: 'agent_x' } as unknown as Env)
  const stubFetch = (body: unknown) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })))

  it('writes one live_call debit and the breakdown counts; settling twice charges once', async () => {
    const { raw, d1 } = billingDb()
    grant(raw, 1000)
    await recordCallSession(d1, 'call1', 'u1', 1000)
    raw.prepare(`UPDATE live_calls SET conversation_id = 'conv_1901', ended_at = 1115`).run()
    stubFetch(DONE_CALL)
    const row = { id: 'call1', user_id: 'u1', conversation_id: 'conv_1901', started_at: 1000, ended_at: 1115 }
    expect(await settleCall(env(d1), row, 1200)).toBe('settled')
    expect(await settleCall(env(d1), row, 1300)).toBe('settled')
    const debits = raw.prepare(`SELECT id, credits, source FROM credit_ledger WHERE type = 'debit'`).all()
    expect(debits).toEqual([{ id: 'livecall_conv_1901', credits: -31, source: 'live_call' }])
    expect(balance(raw)).toBe(969)
    const call = raw.prepare(`SELECT * FROM live_calls WHERE id = 'call1'`).get() as Record<string, number>
    expect(call.settled_at).toBe(1200)
    expect(call.credits).toBe(31)
    expect(call.call_seconds).toBe(115)
    expect(call.iris_speaking_s).toBeCloseTo(13.02, 2)
  })

  it('stays pending while ElevenLabs is still processing', async () => {
    const { raw, d1 } = billingDb()
    await recordCallSession(d1, 'call1', 'u1', 1000)
    stubFetch({ ...DONE_CALL, status: 'processing' })
    const row = { id: 'call1', user_id: 'u1', conversation_id: 'conv_1901', started_at: 1000, ended_at: 1115 }
    expect(await settleCall(env(d1), row, 1200)).toBe('pending')
    expect(raw.prepare(`SELECT COUNT(*) AS n FROM credit_ledger`).get()).toEqual({ n: 0 })
  })

  it('finds an unreported conversation by its ElevenLabs user_id (the call id)', async () => {
    const { raw, d1 } = billingDb()
    await recordCallSession(d1, 'call1', 'u1', 1000)
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes('user_id=call1') ? { conversations: [{ conversation_id: 'conv_found' }] } : DONE_CALL,
    )))
    vi.stubGlobal('fetch', fetchMock)
    await sweepLiveCalls(env(d1), 1000 + MAX_CALL_SECONDS + 600)
    expect(raw.prepare(`SELECT conversation_id, credits FROM live_calls`).get())
      .toEqual({ conversation_id: 'conv_found', credits: 31 })
  })

  it('a session that never connected closes at zero once it ended', async () => {
    const { raw, d1 } = billingDb()
    await recordCallSession(d1, 'call1', 'u1', 1000)
    stubFetch({ conversations: [] })
    const row = { id: 'call1', user_id: 'u1', conversation_id: null, started_at: 1000, ended_at: 1010 }
    expect(await settleCall(env(d1), row, 1100)).toBe('no_conversation')
    expect(raw.prepare(`SELECT credits, last_error FROM live_calls`).get())
      .toEqual({ credits: 0, last_error: 'no_conversation' })
  })
})

describe('in-call balance guard', () => {
  it('blocks a reply when an open call would take the balance under the minimum', async () => {
    const { raw, d1 } = billingDb()
    grant(raw, 100)
    await recordCallSession(d1, 'call1', 'u1', 1000)
    expect((await liveCallPreflight(d1, 'u1', 1300)).ok).toBe(true) // not connected: nothing held
    raw.prepare(`UPDATE live_calls SET conversation_id = 'conv_a'`).run()
    const pf = await liveCallPreflight(d1, 'u1', 1240) // 4 min open = 80 held
    expect(pf).toEqual({ ok: true, balance: 100, held: 80 })
    expect((await liveCallPreflight(d1, 'u1', 1300)).ok).toBe(false) // 5 min = 100 held
  })
})

describe('reply count and call id', () => {
  it('counts each charged reply against the session', async () => {
    const { raw, d1 } = billingDb()
    await recordCallSession(d1, 'call1', 'u1', 1000)
    await recordLiveReply(d1, 'call1', 12)
    await recordLiveReply(d1, 'call1', 9)
    expect(raw.prepare(`SELECT replies, reply_credits FROM live_calls`).get())
      .toEqual({ replies: 2, reply_credits: 21 })
  })

  it('the call id is the session token tail the DO already uses', () => {
    expect(callIdFromSessionToken('payload.abcdefghijklmnopqrstuvwxyz')).toBe('klmnopqrstuvwxyz')
  })
})
