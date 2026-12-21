/**
 * Weblab iris-gemini-live: off for everyone, T1 for an email override, and
 * the live-mode entry points in the Durable Object branch on it.
 *
 * With the weblab off (control) live mode is today's path: ElevenLabs
 * speech to text, Claude, ElevenLabs text to speech. With it on, a
 * learner's live_start opens a Gemini Live session instead.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMigratedDb, rawOf } from '../helpers/migrated-db'
import { isGeminiLiveEnabled, GEMINI_LIVE_FEATURE } from '../../worker/gemini-live'
import { evaluateFeature } from '../../worker/weblab'

const doSrc = readFileSync(join(process.cwd(), 'worker/durable-objects/IrisConversationDO.ts'), 'utf8')

describe('iris-gemini-live weblab', () => {
  let db: D1Database
  beforeEach(() => { db = createMigratedDb() })

  it('is registered with control and T1 and starts off', async () => {
    const f = rawOf(db).prepare(`SELECT rollout_state, default_treatment FROM weblab_features WHERE feature_key = ?`)
      .get(GEMINI_LIVE_FEATURE) as { rollout_state: string; default_treatment: string }
    expect(f.rollout_state).toBe('off')
    expect(f.default_treatment).toBe('control')
    const t = rawOf(db).prepare(`SELECT treatment_key FROM weblab_treatments WHERE feature_key = ? ORDER BY treatment_key`)
      .all(GEMINI_LIVE_FEATURE) as { treatment_key: string }[]
    expect(t.map((r) => r.treatment_key)).toEqual(['T1', 'control'])
  })

  it('is off for everyone by default: control keeps the ElevenLabs path', async () => {
    expect(await isGeminiLiveEnabled(db, 'user-1', 'someone@example.com')).toBe(false)
    expect((await evaluateFeature(db, GEMINI_LIVE_FEATURE, { userId: 'user-1' })).treatment).toBe('control')
  })

  it('is on for an email override, off for other emails', async () => {
    rawOf(db).prepare(
      `INSERT INTO weblab_email_overrides (feature_key, email, treatment, created_by, created_at)
       VALUES (?, 'owner@example.com', 'T1', 'test', datetime('now'))`,
    ).run(GEMINI_LIVE_FEATURE)
    expect(await isGeminiLiveEnabled(db, 'user-1', 'owner@example.com')).toBe(true)
    expect(await isGeminiLiveEnabled(db, 'user-2', 'other@example.com')).toBe(false)
  })

  it('a broken weblab lookup counts as control', async () => {
    const broken = { prepare() { throw new Error('d1 down') } } as unknown as D1Database
    expect(await isGeminiLiveEnabled(broken, 'user-1', 'a@b.c')).toBe(false)
  })
})

describe('Durable Object live-mode branches on the weblab', () => {
  it('live_start asks the weblab before opening ElevenLabs speech to text', () => {
    const body = doSrc.slice(doSrc.indexOf('private async handleLiveStart('))
    const gate = body.indexOf('isGeminiLiveEnabled(')
    const stt = body.indexOf('openRealtimeSTT(')
    expect(gate).toBeGreaterThan(-1)
    expect(stt).toBeGreaterThan(gate)
    expect(body.slice(gate, stt)).toContain('handleGeminiLiveStart()')
  })

  it('mic audio goes to Gemini when a Gemini call is open, before the ElevenLabs session', () => {
    const body = doSrc.slice(doSrc.indexOf('protected async onMessage('))
    const g = body.indexOf('this.geminiLive?.open')
    const stt = body.indexOf('this.liveSTT && !this.liveSTT.closed')
    expect(g).toBeGreaterThan(-1)
    expect(stt).toBeGreaterThan(g)
  })

  it('typed lines and silent instructions go to Gemini while a call is open; control runs Claude', () => {
    const body = doSrc.slice(doSrc.indexOf('private async runTurn('))
    const route = body.indexOf('this.geminiLive?.open')
    const claude = body.indexOf('new Anthropic(')
    expect(route).toBeGreaterThan(-1)
    expect(claude).toBeGreaterThan(route)
    expect(body.slice(route, route + 200)).toContain('sendLine(transcript')
  })

  it('live_stop and a reconnect close the Gemini call', () => {
    expect(doSrc.slice(doSrc.indexOf('private handleLiveStop('))).toMatch(/geminiLive[\s\S]{0,120}stop\(\)/)
    expect(doSrc.slice(doSrc.indexOf('Drop live mode on reconnect'))).toMatch(/this\.geminiLive[\s\S]{0,200}g\.stop\(\)/)
  })
})
