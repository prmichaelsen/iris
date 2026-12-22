/**
 * iris-live-webrtc Q5 (design.iris-live-webrtc~dd89c0cf): the call
 * breakdown. The "Call ended" notice reads GET /api/live-webrtc/call, and
 * Billing > Recent activity gets the same live_calls numbers joined onto
 * the call's 'livecall_<conversation_id>' debit. Both format through
 * client/live-call-summary.ts, so they show the same times.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const auth = vi.hoisted(() => ({ userId: 'u1' as string | null }))
vi.mock('../worker/auth', async (orig) => ({
  ...(await orig<typeof import('../worker/auth')>()),
  getCurrentUser: async () => (auth.userId ? { user: { id: auth.userId }, sessionToken: 't' } : null),
}))

import { buildEstimate } from '../client/live-call-estimate'
import { callSummary, handleLiveCallSummary } from '../worker/live-call-billing'
import { getActivityPage } from '../worker/billing'
import { callEndedText, callBreakdownText, fmtCallClock, billedPhrase } from '../client/live-call-summary'
import type { Env } from '../worker/tools/shared'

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
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
}

function makeDb(): { raw: Database.Database; d1: D1Database } {
  const raw = new Database(':memory:')
  raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY);
    CREATE TABLE credit_ledger (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL,
      credits INTEGER NOT NULL, source TEXT NOT NULL, lot_id TEXT, stripe_payment_intent_id TEXT,
      conversation_id TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE conversations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL);
    CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL,
      content TEXT NOT NULL, created_at INTEGER NOT NULL);
    INSERT INTO users (id) VALUES ('u1'), ('u2');
    INSERT INTO conversations (id, user_id) VALUES ('cv1', 'u1'), ('cv2', 'u2');
    INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES
      ('m1', 'cv1', 'assistant', 'Hallo', 1100),
      ('m2', 'cv1', 'user', 'Drei Berliner', 1290),
      ('m3', 'cv1', 'assistant', 'Gerne', 1290),
      ('m4', 'cv1', 'assistant', 'after hang-up', 1295),
      ('x1', 'cv2', 'user', 'other learner', 1291);`)
  raw.exec(readFileSync(join(process.cwd(), 'migrations/0091_live_calls.sql'), 'utf-8'))
  const d1: unknown = { prepare(sql: string) { return new D1Stmt(raw, sql) } }
  return { raw, d1: d1 as D1Database }
}

// The mocks' spike call: 291 s, talking 2.85 min, quiet 2.0 min.
function seedSettledCall(raw: Database.Database) {
  raw.prepare(`INSERT INTO live_calls (id, user_id, conversation_id, started_at, ended_at, settled_at,
      call_seconds, voice_min, silence_min, iris_speaking_s, platform_usd_micro, credits, replies, reply_credits)
    VALUES ('call1', 'u1', 'conv_abc12345', 1000, 1291, 1300, 291, 2.85, 2.0, 83, 235800, 59, 8, 84)`).run()
  raw.prepare(`INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
    VALUES ('livecall_conv_abc12345', 'u1', 'debit', -59, 'live_call', 1300),
           ('turn_1', 'u1', 'debit', -12, 'claude', 1200),
           ('topup_1', 'u1', 'topup', 1000, 'pack_1000', 900)`).run()
}

const req = (id: string) => new Request(`https://askiris.site/api/live-webrtc/call?id=${id}`)

beforeEach(() => { auth.userId = 'u1' })

describe('call summary endpoint', () => {
  it('reports not settled until ElevenLabs charge is in', async () => {
    const { raw, d1 } = makeDb()
    raw.prepare(`INSERT INTO live_calls (id, user_id, started_at, ended_at) VALUES ('c2', 'u1', 1000, 1060)`).run()
    const r = await handleLiveCallSummary(req('c2'), { DB: d1 } as unknown as Env)
    expect(r.status).toBe(200)
    // ended 1060, before m1. The estimate inputs ride along: wall time and booked reply credits.
    expect(await r.json()).toEqual({
      settled: false, wall_seconds: 60, replies: 0, reply_credits: 0, last_message_id: null,
    })
  })

  it('returns the settled breakdown with total = call + reply credits', async () => {
    const { raw, d1 } = makeDb()
    seedSettledCall(raw)
    const body = await (await handleLiveCallSummary(req('call1'), { DB: d1 } as unknown as Env)).json()
    expect(body).toMatchObject({
      settled: true, call_seconds: 291, voice_min: 2.85, silence_min: 2,
      call_credits: 59, replies: 8, reply_credits: 84, total_credits: 143,
    })
  })

  it("names the learner's last message at hang-up as the notice anchor", async () => {
    const { raw, d1 } = makeDb()
    seedSettledCall(raw) // ended_at 1291
    const body = await (await handleLiveCallSummary(req('call1'), { DB: d1 } as unknown as Env)).json()
    // m2 and m3 share a second: insertion order wins; m4 is after hang-up; x1 is another learner's.
    expect(body.last_message_id).toBe('m3')
  })

  it("does not show another learner's call", async () => {
    const { raw, d1 } = makeDb()
    seedSettledCall(raw)
    auth.userId = 'u2'
    expect((await handleLiveCallSummary(req('call1'), { DB: d1 } as unknown as Env)).status).toBe(404)
    auth.userId = null
    expect((await handleLiveCallSummary(req('call1'), { DB: d1 } as unknown as Env)).status).toBe(401)
  })

  it('a call that never connected settles with no times', () => {
    expect(callSummary({
      settled_at: 5, call_seconds: null, voice_min: null, silence_min: null,
      iris_speaking_s: null, credits: 0, replies: 0, reply_credits: 0,
    })).toMatchObject({ settled: true, call_seconds: null, total_credits: 0 })
  })
})

describe('Billing activity carries the call breakdown', () => {
  it('joins live_calls onto the live call debit only', async () => {
    const { raw, d1 } = makeDb()
    seedSettledCall(raw)
    const page = await getActivityPage(d1, 'u1')
    expect(page.rows.map((r) => r.id)).toEqual(['livecall_conv_abc12345', 'turn_1', 'topup_1'])
    expect(page.rows[0].call).toEqual({
      call_seconds: 291, voice_min: 2.85, silence_min: 2, iris_speaking_s: 83, replies: 8, reply_credits: 84,
    })
    expect(page.rows[1].call).toBeUndefined()
    expect(page.rows[2].call).toBeUndefined()
    expect('lc_call_seconds' in page.rows[1]).toBe(false)
  })

  it('filters and cursor still work with the join', async () => {
    const { raw, d1 } = makeDb()
    seedSettledCall(raw)
    expect((await getActivityPage(d1, 'u1', undefined, 'use')).rows.map((r) => r.id))
      .toEqual(['livecall_conv_abc12345', 'turn_1'])
    expect((await getActivityPage(d1, 'u1', undefined, 'top')).rows.map((r) => r.id)).toEqual(['topup_1'])
    expect((await getActivityPage(d1, 'u1', 1250)).rows.map((r) => r.id)).toEqual(['turn_1', 'topup_1'])
  })
})

describe('notice and Billing text', () => {
  it('formats clock times', () => {
    expect(fmtCallClock(291)).toBe('4:51')
    expect(fmtCallClock(5)).toBe('0:05')
    expect(fmtCallClock(3725)).toBe('1:02:05')
  })

  it('notice: Call ended, call time, then speaking and listening (billed), then credits', () => {
    // Never "adding up the time": with no numbers at all it is just "Call ended".
    expect(callEndedText(null)).toBe('Call ended')
    expect(callEndedText({ settled: false })).toBe('Call ended')
    // Unsettled with an estimate: the same line, same words.
    expect(callEndedText({ settled: false }, buildEstimate(291, 120, 84)))
      .toBe('Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits')
    // The server's booked reply credits replace the estimate's own.
    expect(callEndedText({ settled: false, reply_credits: 100 }, buildEstimate(291, 120, 84)))
      .toBe('Call ended · 4:51 call · 2:51 speaking and listening (billed) · 159 credits')
    expect(callEndedText({
      settled: true, call_seconds: 291, voice_min: 2.85, silence_min: 2, total_credits: 143,
    })).toBe('Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits')
    expect(callEndedText({ settled: true, call_seconds: null })).toBe('Call ended')
  })

  it('Billing line shows the same call and billed times as the notice', () => {
    const c = { call_seconds: 291, voice_min: 2.85, silence_min: 2 }
    const line = callBreakdownText(c)
    expect(line).toBe('4:51 call · 2:51 speaking and listening (billed) · 2:00 quiet at 1/20 rate')
    const notice = callEndedText({ settled: true, ...c, total_credits: 143 })
    expect(notice).toContain('4:51 call')
    expect(notice).toContain(billedPhrase(2.85))
    expect(line).toContain(billedPhrase(2.85))
    expect(callBreakdownText({ ...c, silence_min: 0 })).not.toContain('quiet')
  })

  it('uses no emoji or unicode symbol icons', () => {
    const all = callEndedText({ settled: true, call_seconds: 291, voice_min: 2.85, total_credits: 143 })
      + callBreakdownText({ call_seconds: 291, voice_min: 2.85, silence_min: 2 })
    expect(all).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u)
  })
})
