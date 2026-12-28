/* @scry.entry
id: code.iris-ai-consent-worker-test~fea740cd
kind: code
status: active
weight: 0.7
tags: ["topic:iris", "iris", "topic:consent", "consent", "topic:testing", "testing", "topic:apple", "apple"]
summary: >
  A3 server-side checks: migration 0096 runs on a fresh users table (version column, timestamp, append-only ai_consent_log with accept/decline CHECK); the DO guards every binary frame, live_start, ptt_caption_start and text_input with the consent check and re-reads D1 on ai_consent; the live-webrtc session endpoint refuses a token before consent; /api/settings returns ai_consent_version and POST /api/consent/ai is routed. Also: Apple 5.1.2(i), consent_required, server guard.
rationale: >
  The client gate alone can be bypassed by a stale or modified page; the server must refuse audio and text until the stored acceptance covers the current disclosure.
applies: >
  changing the DO audio path, changing live-webrtc session minting, applying migration 0096, reviewing Apple 5.1.2(i) compliance
seeded_questions:
  - "Does the iris server block audio before consent?"
  - "ai_consent_log schema test"
  - "consent_required live-webrtc 403"
@scry.entry.end */
/**
 * A3 (Apple 5.1.2(i)) server side. The migration is executed for real on
 * better-sqlite3 (D1 shim pattern from live-webrtc-unit1.test.ts). The
 * guard placement is asserted on the source, the pattern used by
 * do-connect-ready.test.ts: a guard moved below a provider call would
 * leak audio, and these assertions fail when that happens.
 */
import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AI_CONSENT_VERSION, hasAiConsent } from '../shared/ai-consent'
import {
  needsAiGrading, gradeItemAsync, type QuizItemSpec,
} from '../worker/tools/generate-quiz'
import type { GeneratedQuizItemAnswer } from '../shared/types/widgets'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('migration 0096', () => {
  it('adds the consent columns and the append-only decision log', () => {
    const db = new Database(':memory:')
    db.exec('CREATE TABLE users (id TEXT PRIMARY KEY)')
    db.exec(read('migrations/0096_ai_consent.sql'))
    db.prepare("INSERT INTO users (id) VALUES ('u1')").run()
    const u = db.prepare('SELECT ai_consent_version, ai_consent_at FROM users WHERE id = ?').get('u1') as
      { ai_consent_version: number; ai_consent_at: string | null }
    expect(u.ai_consent_version).toBe(0)
    expect(u.ai_consent_at).toBeNull()
    db.prepare("UPDATE users SET ai_consent_version = 1, ai_consent_at = datetime('now') WHERE id = 'u1'").run()
    db.prepare("INSERT INTO ai_consent_log (user_id, version, decision) VALUES ('u1', 1, 'accept')").run()
    db.prepare("INSERT INTO ai_consent_log (user_id, version, decision) VALUES ('u1', 1, 'decline')").run()
    expect(db.prepare('SELECT COUNT(*) AS n FROM ai_consent_log').get()).toEqual({ n: 2 })
    expect(() =>
      db.prepare("INSERT INTO ai_consent_log (user_id, version, decision) VALUES ('u1', 1, 'maybe')").run(),
    ).toThrow()
    const after = db.prepare('SELECT ai_consent_at FROM users WHERE id = ?').get('u1') as { ai_consent_at: string }
    expect(after.ai_consent_at).toBeTruthy()
  })
})

describe('shared consent contract', () => {
  it('only the current version counts as consent', () => {
    expect(hasAiConsent(AI_CONSENT_VERSION)).toBe(true)
    expect(hasAiConsent(AI_CONSENT_VERSION - 1)).toBe(false)
    expect(hasAiConsent(0)).toBe(false)
    expect(hasAiConsent(null)).toBe(false)
    expect(hasAiConsent(undefined)).toBe(false)
  })
})

describe('IrisConversationDO consent guards', () => {
  const src = read('worker/durable-objects/IrisConversationDO.ts')

  it('loads the stored version on connect', () => {
    expect(src).toContain('text_only_mode, email, ai_consent_version')
    expect(src).toContain('this.aiConsentVersion = savedLang?.ai_consent_version ?? 0')
  })

  it('refuses every binary frame before any provider forwarding', () => {
    const body = src.slice(src.indexOf('protected async onMessage('))
    const guard = body.indexOf('if (!this.aiConsentOk())')
    const gemini = body.indexOf('this.geminiLive.sendPCM')
    const live = body.indexOf('this.liveSTT.sendPCM')
    const ptt = body.indexOf('this.pttSTT.sendPCM')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(gemini)
    expect(guard).toBeLessThan(live)
    expect(guard).toBeLessThan(ptt)
    // The check must wait for the D1 load, not race it.
    const wait = body.indexOf('await this.connectReady', body.indexOf('// Binary frame'))
    expect(wait).toBeGreaterThan(-1)
    expect(wait).toBeLessThan(guard)
  })

  it('guards live_start, ptt_caption_start and text_input', () => {
    for (const t of ['live_start', 'ptt_caption_start', 'text_input']) {
      const at = src.indexOf(`msg.type === '${t}'`)
      const next = src.indexOf('} else if', at + 1)
      const section = src.slice(at, next === -1 ? undefined : next)
      expect(section, t).toContain('if (!this.aiConsentOk()) { this.rejectForConsent(); return }')
    }
  })

  it('refreshes consent from D1, never from the client claim', () => {
    const at = src.indexOf("msg.type === 'ai_consent'")
    const section = src.slice(at, src.indexOf('} else if', at + 1))
    expect(section).toContain('SELECT ai_consent_version FROM users WHERE id = ?')
    expect(section).not.toContain('msg.version')
  })
})

describe('Worker endpoints', () => {
  it('routes POST /api/consent/ai and returns the version in /api/settings', () => {
    const src = read('worker/index.ts')
    expect(src).toContain("url.pathname === '/api/consent/ai' && request.method === 'POST'")
    expect(src).toContain('SELECT tts_speed, text_only_mode, ai_consent_version FROM users')
    expect(src).toContain('ai_consent_version: row?.ai_consent_version ?? 0')
    // Accept writes a server-generated timestamp; a stale version is refused.
    expect(src).toContain("ai_consent_at = datetime('now')")
    expect(src).toContain('stale_version')
  })

  it('refuses a live-webrtc conversation token before consent', () => {
    const src = read('worker/live-webrtc.ts')
    const handler = src.slice(src.indexOf('export async function handleLiveWebrtcSession'))
    const guard = handler.indexOf('consent_required')
    const mint = handler.indexOf('/v1/convai/conversation/token')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(mint)
  })
})

describe('AI quiz grading waits for consent', () => {
  const translate: QuizItemSpec = {
    item_id: 't', kind: 'translate', direction: 'to_en', source: 'Hallo', reference: 'Hello',
  }
  const blank: QuizItemSpec = {
    item_id: 'b', kind: 'fill-blank', sentence: 'Ich ___', expected: 'gehe',
    translation: 'I go', accepted_answers: ['geh'],
  }

  it('says which answers would reach Anthropic, matching the grader', async () => {
    let calls = 0
    const anthropic = { messages: { create: async () => { calls++; throw new Error('off') } } }
    const cases: Array<[QuizItemSpec, string, boolean]> = [
      [translate, 'Hello', true],
      [translate, '  ', false],
      [blank, 'gehe', false],
      [blank, 'geh', false],
      [blank, 'gehst', true],
    ]
    for (const [spec, typed, expected] of cases) {
      const answer = { item_id: spec.item_id, kind: spec.kind, typed_answer: typed } as GeneratedQuizItemAnswer
      expect(needsAiGrading(spec, answer)).toBe(expected)
      calls = 0
      await gradeItemAsync(spec, answer, anthropic as never)
      expect(calls > 0).toBe(expected)
    }
  })

  it('checks consent before grading and before the finish note', () => {
    const src = read('worker/durable-objects/IrisConversationDO.ts')
    const handler = src.slice(src.indexOf('private async handleWidgetAnswer('))
    const gate = handler.indexOf('needsAiGrading(')
    expect(gate).toBeGreaterThan(-1)
    expect(gate).toBeLessThan(handler.indexOf('await gradeWidgetItem('))
    expect(src).toContain('imperfect.length > 0 && this.aiConsentOk()')
  })

  it('stacks the consent screen above the quiz overlay', () => {
    expect(read('client/styles.css')).toMatch(/\.mic-gate-overlay\.ai-consent-overlay \{\s*z-index: 350;/)
  })
})

describe('character scene seed admin check', () => {
  it('reads the user id where getCurrentUser puts it', () => {
    const src = read('worker/index.ts')
    expect(src).toContain('adminIds.includes(session.user.id)')
    expect(src).not.toContain('session.userId')
  })
})
