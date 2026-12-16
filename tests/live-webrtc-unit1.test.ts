/**
 * iris-live-webrtc unit 1 (design.iris-live-webrtc~dd89c0cf, "Unit 1
 * decision"): drop speculative replies, keep the spoken part of cut-off
 * ones. Covers worker/live-webrtc-turn.ts, shared/live-cutoff.ts, the SSE
 * cancel hook in worker/live-webrtc.ts, loadHistory's cut-off note, the
 * client segment cut, and that the control arm is unchanged.
 */

import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LiveTurnGuard, shouldDebitTurn, dropSpeculativeTurn, cutReplyContent,
  correctionMatchesReply, planCorrection, heardVerdict, userTextContinues,
} from '../worker/live-webrtc-turn'
import { openAiSseStream, lastAssistantText } from '../worker/live-webrtc'
import { alignSpokenPrefix, cutPieces, CUT_OFF_NOTE } from '../shared/live-cutoff'
import { loadHistory, loadHistoryForClient } from '../worker/db-helpers'
import { cutSegments, useConversationStore } from '../client/store/conversation'
import type { ContentBlock } from '../shared/types/widgets'
import type { TurnSegment } from '../shared/iris-types'

// ---- D1 shim (pattern from tests/admin-weblabs.test.ts) ----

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
  _run() { return this.db.prepare(this.sql).run(...this.params) }
}

function messagesDb(): { raw: Database.Database; d1: D1Database } {
  const raw = new Database(':memory:')
  raw.exec(`CREATE TABLE messages (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL,
    content TEXT NOT NULL, character TEXT, status TEXT DEFAULT 'complete',
    created_at INTEGER NOT NULL, updated_at INTEGER)`)
  raw.exec(readFileSync(join(process.cwd(), 'migrations/0090_messages_cut_off.sql'), 'utf-8'))
  const d1: unknown = {
    prepare(sql: string) { return new D1Stmt(raw, sql) },
    batch(stmts: D1Stmt[]) { return Promise.resolve(raw.transaction(() => stmts.map((s) => s._run()))()) },
  }
  return { raw, d1: d1 as D1Database }
}

function insert(raw: Database.Database, id: string, role: string, content: string, t: number, cutOff = 0): void {
  raw.prepare(`INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, cut_off)
    VALUES (?, 'c1', ?, ?, ?, 'complete', ?, ?)`).run(id, role, content, role === 'user' ? 'user' : 'iris', t, cutOff)
}

// ---- speculative replies ----

describe('speculative reply (cancelled before the first token)', () => {
  it('cancelling the SSE stream aborts the signal handed to the Claude call', async () => {
    const guard = new LiveTurnGuard()
    const sse = openAiSseStream('iris', () => guard.cancel())
    // Stand-in for anthropic.messages.stream(..., { signal }): rejects on abort.
    const claude = new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => resolve('reply'), 5_000)
      guard.signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')) })
    })
    await sse.readable.cancel()  // ElevenLabs drops the request
    await expect(claude).rejects.toThrow('aborted')
    expect(guard.aborted).toBe(true)
    expect(guard.speculative).toBe(true)
  })

  it('does not report a cancel after the stream was closed normally', async () => {
    let cancelled = false
    const sse = openAiSseStream('iris', () => { cancelled = true })
    sse.write('Hallo')
    sse.close()
    await sse.readable.cancel().catch(() => {})
    await new Promise((r) => setTimeout(r, 0))
    expect(cancelled).toBe(false)
  })

  it('skips the history write: the user row and streaming reply row are removed', async () => {
    const { raw, d1 } = messagesDb()
    insert(raw, 'u-old', 'user', 'Hallo', 1)
    insert(raw, 'a-old', 'assistant', 'Hallo! Wie geht es dir?', 2)
    insert(raw, 'u-spec', 'user', 'Ich gehe', 3)
    raw.prepare(`INSERT INTO messages (id, conversation_id, role, content, character, status, created_at)
      VALUES ('a-spec', 'c1', 'assistant', '', 'iris', 'streaming', 3)`).run()
    await dropSpeculativeTurn(d1, { userMsgId: 'u-spec', assistantMsgId: 'a-spec' })
    const ids = raw.prepare('SELECT id FROM messages ORDER BY created_at').all().map((r) => (r as { id: string }).id)
    expect(ids).toEqual(['u-old', 'a-old'])
  })

  it('skips the credit debit', () => {
    const guard = new LiveTurnGuard()
    guard.cancel()
    expect(shouldDebitTurn({ guard })).toBe(false)
  })

  it('a cancel after the first token is a cut-off, still billed', () => {
    const guard = new LiveTurnGuard()
    guard.commit()
    guard.cancel()
    expect(guard.speculative).toBe(false)
    expect(shouldDebitTurn({ guard })).toBe(true)
  })

  it('commit after a cancel does not turn a speculative reply into a kept one', () => {
    const guard = new LiveTurnGuard()
    guard.cancel()
    guard.commit()
    expect(guard.speculative).toBe(true)
  })
})

// ---- control arm ----

describe('control arm unchanged', () => {
  it('billing: debit unless the turn is free, as before', () => {
    expect(shouldDebitTurn({})).toBe(true)
    expect(shouldDebitTurn({ skipBilling: true })).toBe(false)
  })

  it('a correction without a live-webrtc reply is ignored', () => {
    expect(planCorrection(null, false, 'Hallo, wie geht es dir?', 'Hallo,')).toEqual({ action: 'ignore', reason: 'no_live_reply' })
  })

  it('loadHistory adds no note to rows that were not cut off', async () => {
    const { raw, d1 } = messagesDb()
    insert(raw, 'u1', 'user', 'Hallo', 1)
    insert(raw, 'a1', 'assistant', 'Hallo! Wie geht es dir?', 2)
    const h = await loadHistory(d1, 'c1')
    expect(h).toEqual([
      { role: 'user', content: 'Hallo' },
      { role: 'assistant', content: 'Hallo! Wie geht es dir?' },
    ])
  })
})

// ---- cut-off replies ----

const REPLY = 'Super, du warst im Kino! Welchen Film hast du gesehen? Erzähl mir mehr davon.'
const SPOKEN = 'Super, du warst im Kino! Welchen Film'

describe('cut-off reply (learner interrupted Iris)', () => {
  it('keeps the spoken part of a plain reply', () => {
    const r = cutReplyContent(REPLY, SPOKEN)
    expect(r).toEqual({ content: 'Super, du warst im Kino! Welchen Film', spoken: 'Super, du warst im Kino! Welchen Film' })
  })

  it('history marks the reply cut off so the next Claude turn knows', async () => {
    const { raw, d1 } = messagesDb()
    insert(raw, 'u1', 'user', 'Ich war im Kino', 1)
    insert(raw, 'a1', 'assistant', SPOKEN, 2, 1)
    const h = await loadHistory(d1, 'c1')
    expect(h[1]).toEqual({ role: 'assistant', content: `${SPOKEN}\n\n${CUT_OFF_NOTE}` })
  })

  it('lines up when the saved reply has paragraph breaks ElevenLabs got as spaces', () => {
    const saved = 'Gut gemacht!\n\nJetzt ein kleines Quiz. Bist du bereit?'
    expect(cutReplyContent(saved, 'Gut gemacht! Jetzt ein')?.content).toBe('Gut gemacht!\n\nJetzt ein')
  })

  it('lines up across a bracketed character-voice tag that was not spoken', () => {
    const saved = 'Hallo! [laughs] Das ist lustig. Was noch?'
    expect(alignSpokenPrefix(saved, 'Hallo! Das ist lustig.')).toBe('Hallo! [laughs] Das ist lustig.'.length)
  })

  it('keeps badges and widgets, trims text after the cut', () => {
    const blocks = [
      { type: 'text', text: 'Okay, ein Quiz.' },
      { type: 'tool_badge', label: 'Quiz started', status: 'success', icon: 'list' },
      { type: 'text', text: 'Viel Glück! Du schaffst das.' },
    ] as unknown as ContentBlock[]
    const r = cutReplyContent(blocks, 'Okay, ein Quiz. Viel Glück!')
    expect(r?.content).toEqual([
      { type: 'text', text: 'Okay, ein Quiz.' },
      { type: 'tool_badge', label: 'Quiz started', status: 'success', icon: 'list' },
      { type: 'text', text: 'Viel Glück!' },
    ])
    const early = cutReplyContent(blocks, 'Okay,')
    expect(early?.content).toEqual([
      { type: 'text', text: 'Okay,' },
      { type: 'tool_badge', label: 'Quiz started', status: 'success', icon: 'list' },
    ])
  })

  it('a cut exactly at a piece end stays in that piece', () => {
    expect(cutPieces(['Hallo. ', 'Wie geht es?'], 'Hallo.')).toEqual({ piece: 0, offset: 6 })
  })

  it('returns null when the corrected text does not line up', () => {
    expect(cutReplyContent(REPLY, 'Something completely different')).toBeNull()
  })

  it('planCorrection applies to the last reply when the original matches', () => {
    const plan = planCorrection({ msgId: 'a1', content: REPLY }, false, REPLY, SPOKEN)
    expect(plan).toMatchObject({ action: 'apply', msgId: 'a1', spoken: SPOKEN, aligned: true, empty: false })
  })

  it('planCorrection waits for a running live turn when the original is not the last reply', () => {
    expect(planCorrection({ msgId: 'a1', content: 'Alt.' }, true, REPLY, SPOKEN)).toEqual({ action: 'defer' })
    expect(planCorrection(null, true, REPLY, SPOKEN)).toEqual({ action: 'defer' })
  })

  it('planCorrection ignores a correction about some other reply', () => {
    expect(planCorrection({ msgId: 'a1', content: 'Ganz anders.' }, false, REPLY, SPOKEN)).toEqual({ action: 'ignore', reason: 'mismatch' })
  })

  it('nothing spoken: empty', () => {
    expect(planCorrection({ msgId: 'a1', content: REPLY }, false, REPLY, '')).toMatchObject({ action: 'apply', empty: true, spoken: '' })
  })

  it('correctionMatchesReply checks the original against the saved text', () => {
    expect(correctionMatchesReply(REPLY, REPLY)).toBe(true)
    expect(correctionMatchesReply('Kurz.', REPLY)).toBe(false)
  })
})

describe('client bubble cut', () => {
  it('trims text segments and keeps badges', () => {
    const segs: TurnSegment[] = [
      { type: 'text', text: 'Okay, ein Quiz.\n\n' },
      { type: 'badge', label: 'Quiz started', status: 'success', icon: 'list' },
      { type: 'text', text: 'Viel Glück! Du schaffst das.' },
    ]
    expect(cutSegments(segs, 'Okay, ein')).toEqual([
      { type: 'text', text: 'Okay, ein' },
      { type: 'badge', label: 'Quiz started', status: 'success', icon: 'list' },
    ])
  })

  it('falls back to the corrected text when it does not line up', () => {
    expect(cutSegments([{ type: 'text', text: 'Hallo!' }], 'Tschüss')).toEqual([{ type: 'text', text: 'Tschüss' }])
  })
})

describe('ElevenLabs history helper', () => {
  it('lastAssistantText returns the last assistant message', () => {
    expect(lastAssistantText([
      { role: 'system', content: 's' },
      { role: 'assistant', content: 'Hallo!' },
      { role: 'user', content: 'Hi' },
    ])).toBe('Hallo!')
    expect(lastAssistantText([{ role: 'user', content: 'Hi' }])).toBe('')
  })
})

// Live run 2026-12-16 (E2E account, deploy 77417a8): ElevenLabs answered
// "Heute Abend." speculatively, cancelled after 57 chars had streamed, and
// its next request carried no assistant message. After a barge-in its
// history held the spoken part ("...und hat eine sehr...").
describe('heard verdict from ElevenLabs history (next request)', () => {
  const SENT = 'Schön! Was machst du heute Abend? Ein neues Hobby, oder g'
  it('unheard: ElevenLabs history has no trace of the reply', () => {
    expect(heardVerdict(SENT, '')).toEqual({ kind: 'unheard' })
    expect(heardVerdict(SENT, 'Hallo! Wie geht es dir?')).toEqual({ kind: 'unheard' })
  })
  it('heard: ElevenLabs history has the whole reply', () => {
    expect(heardVerdict('Klar, frag nur! Was möchtest du wissen?', 'Klar, frag nur! Was möchtest du wissen?')).toEqual({ kind: 'heard' })
  })
  it('cut: ElevenLabs history has the spoken part', () => {
    const sent = 'Berlin ist die Hauptstadt von Deutschland und hat eine sehr bewegte Geschichte.'
    const el = 'Berlin ist die Hauptstadt von Deutschland und hat eine sehr...'
    expect(heardVerdict(sent, el)).toEqual({ kind: 'cut', spoken: el })
  })
  it('a new go-live session (empty ElevenLabs history) never drops an older reply', () => {
    // Live 2026-12-16: the originator restarted live; the new conversation's
    // first request had no history and the old reply must not be dropped.
    expect(heardVerdict(SENT, '', 'sessA', 'sessB')).toEqual({ kind: 'other_session' })
    expect(heardVerdict(SENT, '', 'sessA', 'sessA')).toEqual({ kind: 'unheard' })
  })
  it('a widget-only reply (nothing streamed) counts as heard', () => {
    expect(heardVerdict('', '')).toEqual({ kind: 'heard' })
  })
})

describe('merged utterance', () => {
  it('the speculative fragment continues into the next user turn', () => {
    expect(userTextContinues('Heute Abend.', 'Heute Abend mit meinem Bruder ins Kino.')).toBe(true)
    expect(userTextContinues('Ich gehe heute Abend.', 'Ich gehe heute Abend mit meinem Bruder ins Kino.')).toBe(true)
  })
  it('an unrelated next turn keeps the old user row', () => {
    expect(userTextContinues('Ja.', 'Wie heißt die Hauptstadt von Bayern, weißt du das?')).toBe(false)
    expect(userTextContinues('Hallo', 'Moment, warte mal. Ich habe eine Frage.')).toBe(false)
  })
})

describe('client drop of an unheard reply', () => {
  it('removes the reply bubble and the fragment user bubble', () => {
    const mk = (id: string, role: 'user' | 'assistant', text: string) => ({
      id, role, speakerName: role === 'user' ? 'You' : 'Iris', characterId: '',
      segments: [{ type: 'text' as const, text }], widgets: [], status: 'complete' as const, createdAt: '',
    })
    useConversationStore.setState({
      turns: [mk('u0', 'user', 'Hallo'), mk('a0', 'assistant', 'Hallo!'), mk('u1', 'user', 'Heute Abend.'), mk('a1', 'assistant', 'Schön! Was')],
      liveTurn: null,
    })
    useConversationStore.getState().dropLiveTurn('a1', 'Heute Abend.')
    expect(useConversationStore.getState().turns.map((t) => t.id)).toEqual(['u0', 'a0'])
  })
})

// ---- cut-off dash on reload ----

describe('client history carries cut_off (dash after reload)', () => {
  it('loadHistoryForClient returns cut_off=1 for a cut reply and 0 otherwise', async () => {
    const { raw, d1 } = messagesDb()
    insert(raw, 'u1', 'user', 'Ich war im Kino', 1)
    insert(raw, 'a1', 'assistant', SPOKEN, 2, 1)
    insert(raw, 'a2', 'assistant', 'Hallo! Wie geht es dir?', 3)
    const h = await loadHistoryForClient(d1, 'c1')
    expect(h.map((m) => [m.id, m.cut_off])).toEqual([['u1', 0], ['a1', 1], ['a2', 0]])
    // The dash is drawn by the client; the stored text never carries it.
    expect(h[1].content).toBe(SPOKEN)
    expect(h.some((m) => m.content.includes('—'))).toBe(false)
  })
})
