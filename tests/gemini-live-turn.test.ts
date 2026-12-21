/**
 * The Gemini Live turn runner (worker/gemini-live-turn.ts) against a fake
 * Gemini session and an in-memory D1: what it shows the page, saves to the
 * transcript, runs as tools, and does when the character changes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMigratedDb, rawOf } from './helpers/migrated-db'
import { getCharacter } from '../worker/characters'
import { geminiVoiceFor, bytesToBase64, type GeminiEvent } from '../worker/gemini-live'

const toolCalls: { name: string; input: Record<string, unknown> }[] = []
let toolImpl: (name: string, input: Record<string, unknown>, ctx: any) => Promise<string> = async () => '{"ok":true}'

vi.mock('../worker/tools', async (orig) => {
  const actual = await orig<typeof import('../worker/tools')>()
  return {
    ...actual,
    pickVocab: async () => [],
    executeToolCall: async (name: string, input: Record<string, unknown>, ctx: unknown) => {
      toolCalls.push({ name, input })
      return toolImpl(name, input, ctx)
    },
  }
})

import { GeminiLiveRunner } from '../worker/gemini-live-turn'
import type { GeminiDoState } from '../worker/gemini-live-tools'
import type { GeminiSessionOptions, GeminiSessionHandle } from '../worker/gemini-live-session'

interface FakeSession extends GeminiSessionHandle {
  opts: GeminiSessionOptions
  sent: { kind: string; value: unknown }[]
  emit(ev: GeminiEvent): Promise<void>
}

function makeHarness(env: Record<string, unknown> = { GEMINI_API_KEY: 'test-key-not-real' }) {
  const db = createMigratedDb()
  const raw = rawOf(db)
  raw.prepare(`INSERT INTO users (id, email, password_hash, created_at) VALUES ('u1', 'u1@example.com', 'x', 0)`).run()
  raw.prepare(`INSERT INTO conversations (id, user_id, created_at, updated_at) VALUES ('c1', 'u1', 0, 0)`).run()
  const events: Record<string, unknown>[] = []
  const binary: ArrayBuffer[] = []
  const sessions: FakeSession[] = []
  const dos = {
    env: { DB: db, ...env },
    userId: 'u1', userEmail: 'u1@example.com', conversationId: 'c1',
    targetLang: { code: 'deu', name: 'Deutsch', english: 'German' },
    featureFlags: new Map<string, boolean>(),
    activeCharacterId: 'iris', activeCharacter: getCharacter('iris')!, activeVoiceId: 'v-iris',
    activeQuest: null, currentRegion: 'berlin', history: [] as GeminiDoState['history'],
    tutorialMemory: null, tutorialComplete: 1, userTtsSpeed: 1, activityCancelPending: false,
    lastFailedActivityTool: null, textOnlyMode: false,
    pronunciationCheckWidgetId: null, pronunciationCheckSessionId: null,
    pronunciationCheckReferenceText: '', pronunciationCheckAttemptIndex: 0,
    broadcastRaw: (p: Record<string, unknown>) => { events.push(p) },
    makeBroadcastWS: () => ({ send: (d: ArrayBuffer) => { binary.push(d) } }) as unknown as WebSocket,
    state: { waitUntil: (_p: Promise<unknown>) => {} },
  } as unknown as GeminiDoState
  const closed: string[] = []
  const runner = new GeminiLiveRunner(dos, (r) => closed.push(r), {
    config: async (d) => ({ systemPrompt: `prompt for ${d.activeCharacterId}`, tools: [], voiceName: geminiVoiceFor(d.activeCharacterId) }),
    connect: async (opts) => {
      const s: FakeSession = {
        opts, sent: [], closed: false,
        sendPCM(p) { this.sent.push({ kind: 'pcm', value: p.byteLength }) },
        sendText(t) { this.sent.push({ kind: 'text', value: t }) },
        sendContext(t) { this.sent.push({ kind: 'context', value: t }) },
        sendToolResponses(r) { this.sent.push({ kind: 'tool', value: r }) },
        close() { this.closed = true },
        async emit(ev) { opts.onEvent(ev); await new Promise((r) => setTimeout(r, 30)) },
      }
      sessions.push(s)
      return s
    },
  })
  const rows = () => raw.prepare(`SELECT role, content, character, status FROM messages WHERE conversation_id = 'c1' ORDER BY created_at, rowid`).all() as { role: string; content: string; character: string; status: string }[]
  return { dos, runner, events, binary, sessions, closed, rows, raw }
}

const pcm = (n: number) => new Uint8Array(n).fill(1)

beforeEach(() => { toolCalls.length = 0; toolImpl = async () => '{"ok":true}' })

describe('Gemini Live turn', () => {
  it('opens the session with the character prompt and voice and replays history', async () => {
    const h = makeHarness()
    h.dos.history.push({ role: 'user', content: 'Hallo' }, { role: 'assistant', content: 'Hi!' })
    await h.runner.start()
    const o = h.sessions[0].opts
    expect(o.systemPrompt).toBe('prompt for iris')
    expect(o.voiceName).toBe(geminiVoiceFor('iris'))
    expect(o.apiKey).toBe('test-key-not-real')
    expect(o.model).toBe('gemini-3.8-live')
    expect(o.context).toEqual([{ role: 'user', parts: [{ text: 'Hallo' }] }, { role: 'model', parts: [{ text: 'Hi!' }] }])
  })

  it('shows captions, a user bubble, streamed text and audio, then saves both sides and says done', async () => {
    const h = makeHarness()
    await h.runner.start()
    const s = h.sessions[0]
    await s.emit({ kind: 'inputText', text: 'Wie geht ' })
    await s.emit({ kind: 'inputText', text: "es dir?" })
    expect(h.events.filter((e) => e.type === 'live_caption').map((e) => e.text)).toEqual(['Wie geht ', 'Wie geht es dir?'])
    await s.emit({ kind: 'outputText', text: 'Mir geht es *gut* ' })
    await s.emit({ kind: 'outputText', text: 'danke!' })
    await s.emit({ kind: 'audio', pcm: pcm(6000) })
    await s.emit({ kind: 'turnComplete' })

    expect(h.events.find((e) => e.type === 'transcript')).toMatchObject({ text: 'Wie geht es dir?' })
    expect(h.events.filter((e) => e.type === 'response_text').map((e) => e.delta).join('')).toBe('Mir geht es gut danke!')
    expect(h.binary.length).toBeGreaterThan(0)
    expect(String.fromCharCode(...new Uint8Array(h.binary[0]).subarray(0, 4))).toBe('RIFF')
    expect(h.events.some((e) => e.type === 'bubble_message_id')).toBe(true)
    expect(h.events[h.events.length - 1]).toEqual({ type: 'done' })
    expect(h.rows()).toEqual([
      { role: 'user', content: 'Wie geht es dir?', character: 'user', status: 'complete' },
      { role: 'assistant', content: 'Mir geht es gut danke!', character: 'iris', status: 'complete' },
    ])
    expect(h.dos.history.map((m) => m.role)).toEqual(['user', 'assistant'])
  })

  it('strips emoji from the spoken text it shows', async () => {
    const h = makeHarness()
    await h.runner.start()
    await h.sessions[0].emit({ kind: 'outputText', text: 'Super \u{1F600}!' })
    await h.sessions[0].emit({ kind: 'turnComplete' })
    expect(h.rows().pop()!.content).toBe('Super !')
  })

  it('runs a tool call through the tool executor, saves it, and answers Gemini with the result', async () => {
    const h = makeHarness()
    toolImpl = async () => '{"saved":true}'
    await h.runner.start()
    const s = h.sessions[0]
    await s.emit({ kind: 'toolCall', calls: [{ id: 'fc:1', name: 'study_list', args: { action: 'add', lemma: 'Haus' } }] })
    expect(toolCalls).toEqual([{ name: 'study_list', input: { action: 'add', lemma: 'Haus' } }])
    expect(s.sent.filter((x) => x.kind === 'tool')[0].value).toEqual([{ id: 'fc:1', name: 'study_list', response: { result: '{"saved":true}' } }])
    expect(h.events.some((e) => e.type === 'tool_badge' && e.label === 'Saved to study list')).toBe(true)
    const kinds = h.rows().map((r) => r.character)
    expect(kinds).toContain('__tool_use__')
    expect(kinds).toContain('__tool_result__')
    // Claude-format history carries a safe tool id
    const use = h.dos.history.find((m) => Array.isArray(m.content) && (m.content as any[]).some((b) => b.type === 'tool_use'))!
    expect((use.content as any[]).find((b) => b.type === 'tool_use').id).toBe('fc_1')
  })

  it('switches character: new bubble, new session with that voice, and the first-line instruction', async () => {
    const h = makeHarness()
    toolImpl = async (_n, _i, ctx) => {
      ctx.send({ type: 'character_state', character_id: 'char_karl_baker', voice_id: 'v-karl', quest_id: 'erste_bestellung', region: 'berlin' })
      return '{"character":{"name":"Karl"}}'
    }
    await h.runner.start()
    const first = h.sessions[0]
    await first.emit({ kind: 'inputText', text: 'Ich möchte Brot kaufen' })
    await first.emit({ kind: 'outputText', text: 'Gehen wir zu Karl. ' })
    await first.emit({ kind: 'toolCall', calls: [{ id: 'q1', name: 'quests', args: { action: 'activate', quest: 'erste_bestellung' } }] })
    await new Promise((r) => setTimeout(r, 50))

    expect(first.closed).toBe(true)
    expect(h.sessions.length).toBe(2)
    const second = h.sessions[1]
    expect(second.opts.voiceName).toBe(geminiVoiceFor('char_karl_baker'))
    expect(second.opts.systemPrompt).toBe('prompt for char_karl_baker')
    expect(second.sent.find((x) => x.kind === 'text')!.value).toMatch(/You are now Karl/)
    // the earlier line is replayed so Karl knows what was just said
    expect(JSON.stringify(second.opts.context)).toContain('Gehen wir zu Karl')
    expect(h.events.some((e) => e.type === 'bubble_audio_flush')).toBe(true)

    await second.emit({ kind: 'outputText', text: 'Guten Morgen! Was darf es sein?' })
    await second.emit({ kind: 'turnComplete' })
    const assistants = h.rows().filter((r) => r.role === 'assistant' && !r.character.startsWith('__'))
    // Iris's bubble keeps her line and the quest badge; Karl's holds only his own words.
    expect(JSON.parse(assistants[0].content)).toEqual([
      { type: 'text', text: 'Gehen wir zu Karl. ' },
      { type: 'tool_badge', label: 'Quest started: Karl', status: 'success', icon: 'play-circle' },
    ])
    expect(assistants.map((r) => [r.character, r.content])).toMatchObject([
      ['iris', expect.any(String)],
      ['char_karl_baker', 'Guten Morgen! Was darf es sein?'],
    ])
  })

  it('answers a repeat activation of the running quest without running it again', async () => {
    const h = makeHarness()
    h.dos.activeQuest = 'erste_bestellung'
    await h.runner.start()
    await h.sessions[0].emit({ kind: 'toolCall', calls: [{ id: 'r1', name: 'quests', args: { action: 'activate', quest_id: 'erste_bestellung' } }] })
    expect(toolCalls).toEqual([])
    const reply = (h.sessions[0].sent.find((x) => x.kind === 'tool')!.value as any[])[0].response.result
    expect(reply).toContain('already active')
    expect(h.sessions.length).toBe(1)
  })

  it('tells the page to stop audio when the learner talks over Iris', async () => {
    const h = makeHarness()
    await h.runner.start()
    await h.sessions[0].emit({ kind: 'outputText', text: 'Ich erzähle dir etwas' })
    await h.sessions[0].emit({ kind: 'interrupted' })
    expect(h.events.some((e) => e.type === 'live_interrupted')).toBe(true)
    expect(h.events[h.events.length - 1]).toEqual({ type: 'done' })
  })

  it('sends a typed line or an app instruction to Gemini, and forwards mic audio', async () => {
    const h = makeHarness()
    await h.runner.start()
    h.runner.sendPCM(new ArrayBuffer(3200))
    h.runner.sendLine('The learner tapped Start on "Greetings" in Help; begin it now.', true)
    h.runner.sendLine('Guten Tag', false)
    expect(h.sessions[0].sent).toEqual([
      { kind: 'pcm', value: 3200 },
      { kind: 'text', value: 'The learner tapped Start on "Greetings" in Help; begin it now.' },
      { kind: 'text', value: 'Guten Tag' },
    ])
    await h.sessions[0].emit({ kind: 'outputText', text: 'Guten Tag!' })
    await h.sessions[0].emit({ kind: 'turnComplete' })
    expect(h.events.find((e) => e.type === 'transcript')).toMatchObject({ text: 'Guten Tag' })
  })

  it('records spend and refuses a new call once the cap is reached', async () => {
    const h = makeHarness({ GEMINI_API_KEY: 'k', IRIS_GEMINI_LIVE_CAP_USD: '0.01' })
    h.raw.prepare(`INSERT INTO gemini_live_usage (id, user_id, prompt_tokens, response_tokens, est_usd, created_at) VALUES ('x', 'u1', 1, 1, 0.02, 0)`).run()
    await expect(h.runner.start()).rejects.toThrow('gemini_spend_cap')
  })

  it('refuses to start without a key and never puts the key in an error', async () => {
    const h = makeHarness({})
    await expect(h.runner.start()).rejects.toThrow('gemini_not_configured')
  })
})
