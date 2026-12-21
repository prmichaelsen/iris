/* @scry.entry
id: code.iris-gemini-live-helpers~ca904216
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:gemini-live", "gemini-live", "weblab:iris-gemini-live", "worker"]
summary: >
  Pure helpers for the iris-gemini-live weblab: the weblab check, the Gemini Live setup message (tutor prompt, per-character prebuilt voices, Claude-format tools converted to Gemini function declarations), PCM-to-WAV wrapping so the existing page player can decode Gemini audio, server message parsing, history replay turns and the paid-tier spend estimate. Also: gemini live setup, BidiGenerateContent, setupComplete, toGeminiSchema, geminiVoiceFor, pcmToWav, PcmBatcher, estimateUsageUsd, isGeminiLiveEnabled, iris-gemini-live, gemini-3.8-live, Aoede Charon Kore Zephyr
rationale: >
  Keeps everything about the Gemini wire format testable without a socket, so the Durable Object only branches and relays.
applies: >
  changing the Gemini setup message, adding a character voice, debugging Gemini audio playback, changing tool schema conversion, estimating Gemini spend
seeded_questions:
  - "How is an Iris tool turned into a Gemini function declaration?"
  - "Which Gemini voice does each Iris character use?"
  - "How does Gemini audio reach the page player?"
  - "iris gemini live setup message"
  - "gemini usage price estimate"
@scry.entry.end */

import type Anthropic from '@anthropic-ai/sdk'
import { evaluateFeature } from './weblab'

export const GEMINI_LIVE_FEATURE = 'iris-gemini-live'
/**
 * True when this learner's live mode runs on Gemini Live (weblab
 * iris-gemini-live, treatment T1). A failed evaluation is control.
 */
export async function isGeminiLiveEnabled(db: D1Database, userId: string, email?: string | null): Promise<boolean> {
  const wl = await evaluateFeature(db, GEMINI_LIVE_FEATURE, { userId, email: email || undefined }).catch(() => null)
  return wl?.treatment === 'T1'
}

/** `sttModel` value recorded for turns that Gemini Live ran end to end. */
export const GEMINI_SOURCE = 'gemini_live'
/** Native-audio Live model verified over BidiGenerateContent (reflect measurement, 2026-12-17). */
export const GEMINI_LIVE_DEFAULT_MODEL = 'gemini-3.8-live'
export const GEMINI_LIVE_WS_URL =
  'https://generativelanguage.googleapis.com/ws/' +
  'google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
/** Gemini Live speaks 24 kHz 16-bit mono PCM. */
export const GEMINI_OUT_RATE = 24000
/** The client sends 16 kHz 16-bit mono PCM (pcm-capture-worklet). */
export const GEMINI_IN_MIME = 'audio/pcm;rate=16000'

/**
 * Gemini prebuilt voices for Iris's four characters, chosen to sit close
 * to the ElevenLabs voices (Iris warm and patient, Karl gruff male, Jule
 * fast and slightly gravelly female, Mila energetic female). Gemini has
 * no voice cloning, so these are approximations by trait.
 */
export const GEMINI_VOICES: Record<string, string> = {
  iris: 'Aoede',
  char_karl_baker: 'Charon',
  char_jule_lighting_tech: 'Kore',
  mila: 'Zephyr',
}
export const GEMINI_DEFAULT_VOICE = 'Aoede'

export function geminiVoiceFor(characterId: string): string {
  return GEMINI_VOICES[characterId] ?? GEMINI_DEFAULT_VOICE
}

/** Added to the tutor system prompt for a Gemini turn. */
export const GEMINI_VOICE_NOTE = `

Voice session notes:
- You are speaking aloud in a live call. Speak your replies; do not read out brackets, markers, tool names or JSON.
- Never use emoji or markdown.
- Call a tool the moment the instructions say to, with no spoken words before it when the instructions say so.
- When a tool result says a scene, card or activity "will play automatically", say nothing about how it looks; wait for it to finish, then comment.`

// ---- Tool schemas ----

type Json = Record<string, unknown>

const ALLOWED_SCHEMA_KEYS = new Set([
  'type', 'description', 'properties', 'required', 'items', 'enum', 'format',
  'nullable', 'minimum', 'maximum', 'minItems', 'maxItems',
])

/**
 * Reduce a JSON Schema to the OpenAPI subset Gemini accepts: drops
 * additionalProperties, $schema, default, and similar keys; replaces
 * anyOf/oneOf by their first non-null branch; an array `type` such as
 * ["string","null"] becomes the first non-null type plus nullable.
 */
export function toGeminiSchema(schema: unknown): Json {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return { type: 'string' }
  const src = schema as Json
  const branches = (src.anyOf ?? src.oneOf) as unknown
  if (Array.isArray(branches) && branches.length > 0) {
    const pick = branches.find((b) => (b as Json)?.type !== 'null') ?? branches[0]
    const merged: Json = { ...toGeminiSchema(pick) }
    if (typeof src.description === 'string' && !merged.description) merged.description = src.description
    return merged
  }
  const out: Json = {}
  for (const [k, v] of Object.entries(src)) {
    if (!ALLOWED_SCHEMA_KEYS.has(k)) continue
    if (k === 'type' && Array.isArray(v)) {
      const t = v.find((x) => x !== 'null') ?? 'string'
      out.type = t
      if (v.includes('null')) out.nullable = true
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Json = {}
      for (const [pk, pv] of Object.entries(v as Json)) props[pk] = toGeminiSchema(pv)
      out.properties = props
    } else if (k === 'items') {
      out.items = toGeminiSchema(v)
    } else {
      out[k] = v
    }
  }
  if (!out.type) out.type = out.properties ? 'object' : 'string'
  return out
}

export interface GeminiFunctionDeclaration {
  name: string
  description: string
  parameters?: Json
}

export function toGeminiFunctionDeclarations(tools: Anthropic.Tool[]): GeminiFunctionDeclaration[] {
  return tools.map((t) => {
    const params = toGeminiSchema(t.input_schema)
    const props = (params.properties ?? {}) as Json
    const decl: GeminiFunctionDeclaration = { name: t.name, description: t.description ?? '' }
    // A function with no parameters must omit `parameters` (Gemini refuses an empty object schema).
    if (Object.keys(props).length > 0) decl.parameters = params
    return decl
  })
}

// ---- Setup message ----

export interface GeminiSetupOptions {
  model: string
  systemPrompt: string
  tools: Anthropic.Tool[]
  voiceName: string
}

export function buildSetupMessage(o: GeminiSetupOptions): { setup: Json } {
  const decls = toGeminiFunctionDeclarations(o.tools)
  const setup: Json = {
    model: o.model.startsWith('models/') ? o.model : `models/${o.model}`,
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: o.voiceName } } },
    },
    systemInstruction: { parts: [{ text: o.systemPrompt }] },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
  }
  if (decls.length > 0) setup.tools = [{ functionDeclarations: decls }]
  return { setup }
}

// ---- Audio ----

/** Wrap 16-bit mono PCM in a WAV header so the page's decodeAudioData can play it. */
export function pcmToWav(pcm: Uint8Array, sampleRate = GEMINI_OUT_RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length)
  const v = new DataView(out.buffer)
  const tag = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i) }
  tag(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); tag(8, 'WAVE')
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true)
  v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  tag(36, 'data'); v.setUint32(40, pcm.length, true)
  out.set(pcm, 44)
  return out
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    s += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(s)
}

/** Joins small PCM pieces into WAV-sized chunks so the page decodes fewer, larger files. */
export class PcmBatcher {
  private parts: Uint8Array[] = []
  private size = 0
  private sent = false
  /** @param firstBytes flush threshold for the first chunk of a reply (low latency) @param bytes threshold after that */
  constructor(private readonly emit: (wav: Uint8Array) => void, private readonly firstBytes = 4800, private readonly bytes = 14400) {}

  push(pcm: Uint8Array): void {
    this.parts.push(pcm)
    this.size += pcm.length
    if (this.size >= (this.sent ? this.bytes : this.firstBytes)) this.flush()
  }

  flush(): void {
    if (this.size === 0) return
    const joined = new Uint8Array(this.size)
    let o = 0
    for (const p of this.parts) { joined.set(p, o); o += p.length }
    // 16-bit samples: never split a sample across two files.
    const even = joined.length - (joined.length % 2)
    this.parts = even < joined.length ? [joined.subarray(even)] : []
    this.size = joined.length - even
    this.sent = true
    if (even > 0) this.emit(pcmToWav(joined.subarray(0, even)))
  }

  /** Flush and begin a new reply: the next chunk is small again. */
  reset(): void {
    this.flush()
    this.parts = []
    this.size = 0
    this.sent = false
  }
}

// ---- Server messages ----

export interface GeminiUsage {
  promptTokenCount?: number
  responseTokenCount?: number
  totalTokenCount?: number
  thoughtsTokenCount?: number
  promptTokensDetails?: { modality: string; tokenCount?: number }[]
  responseTokensDetails?: { modality: string; tokenCount?: number }[]
}

// Google's paid prices for gemini-3.8-live, US dollars per 1M tokens
// (https://aistudio.google.com/docs/pricing, read 2026-12-17 by reflect-worker).
const PRICE_IN: Record<string, number> = { TEXT: 0.75, AUDIO: 3.0, IMAGE: 1.0, VIDEO: 1.0 }
const PRICE_OUT: Record<string, number> = { TEXT: 4.5, AUDIO: 12.0 }

/**
 * Paid-tier dollars for one usageMetadata block, high reading: tokens the
 * block does not attribute to a modality are priced as audio. Thinking
 * tokens are priced as text output. Mirrors reflect's measured price().
 */
export function estimateUsageUsd(u: GeminiUsage): number {
  const pd = u.promptTokensDetails ?? []
  const rd = u.responseTokensDetails ?? []
  const pSum = pd.reduce((a, d) => a + (d.tokenCount ?? 0), 0)
  const rSum = rd.reduce((a, d) => a + (d.tokenCount ?? 0), 0)
  const pRest = Math.max(0, (u.promptTokenCount ?? 0) - pSum)
  const rRest = Math.max(0, (u.responseTokenCount ?? 0) - rSum)
  const known =
    pd.reduce((a, d) => a + (d.tokenCount ?? 0) * (PRICE_IN[d.modality] ?? 3.0), 0) +
    rd.reduce((a, d) => a + (d.tokenCount ?? 0) * (PRICE_OUT[d.modality] ?? 12.0), 0) +
    (u.thoughtsTokenCount ?? 0) * PRICE_OUT.TEXT
  return (known + pRest * PRICE_IN.AUDIO + rRest * PRICE_OUT.AUDIO) / 1e6
}

export interface GeminiFunctionCall { id: string; name: string; args: Record<string, unknown> }

export type GeminiEvent =
  | { kind: 'setupComplete' }
  | { kind: 'audio'; pcm: Uint8Array }
  | { kind: 'inputText'; text: string }
  | { kind: 'outputText'; text: string }
  | { kind: 'turnComplete' }
  | { kind: 'interrupted' }
  | { kind: 'toolCall'; calls: GeminiFunctionCall[] }
  | { kind: 'toolCancel'; ids: string[] }
  | { kind: 'goAway'; timeLeft: string }
  | { kind: 'usage'; usage: GeminiUsage }

/** One server message can carry several events; they come back in the order Gemini sent them. */
export function parseServerMessage(raw: unknown): GeminiEvent[] {
  const m = raw as Json
  if (!m || typeof m !== 'object') return []
  const out: GeminiEvent[] = []
  if (m.setupComplete !== undefined) out.push({ kind: 'setupComplete' })
  const sc = m.serverContent as Json | undefined
  if (sc) {
    const parts = ((sc.modelTurn as Json | undefined)?.parts ?? []) as Json[]
    for (const p of parts) {
      const inline = p.inlineData as { data?: string; mimeType?: string } | undefined
      if (inline?.data && (inline.mimeType ?? '').startsWith('audio/')) {
        out.push({ kind: 'audio', pcm: base64ToBytes(inline.data) })
      }
    }
    const it = (sc.inputTranscription as { text?: string } | undefined)?.text
    if (it) out.push({ kind: 'inputText', text: it })
    const ot = (sc.outputTranscription as { text?: string } | undefined)?.text
    if (ot) out.push({ kind: 'outputText', text: ot })
    if (sc.interrupted) out.push({ kind: 'interrupted' })
    if (sc.turnComplete) out.push({ kind: 'turnComplete' })
  }
  const tc = m.toolCall as { functionCalls?: Json[] } | undefined
  if (tc?.functionCalls?.length) {
    out.push({
      kind: 'toolCall',
      calls: tc.functionCalls.map((f, i) => ({
        id: typeof f.id === 'string' ? f.id : `call-${Date.now()}-${i}`,
        name: String(f.name ?? ''),
        args: (f.args && typeof f.args === 'object' ? f.args : {}) as Record<string, unknown>,
      })),
    })
  }
  const cancel = m.toolCallCancellation as { ids?: string[] } | undefined
  if (cancel?.ids?.length) out.push({ kind: 'toolCancel', ids: cancel.ids })
  const ga = m.goAway as { timeLeft?: string } | undefined
  if (ga) out.push({ kind: 'goAway', timeLeft: ga.timeLeft ?? '' })
  const u = m.usageMetadata as GeminiUsage | undefined
  if (u) out.push({ kind: 'usage', usage: u })
  return out
}

// ---- Context replay ----

export interface GeminiTurn { role: 'user' | 'model'; parts: { text: string }[] }

/** Plain text of an Anthropic history entry; tool blocks and widgets are left out. */
function entryText(content: Anthropic.MessageParam['content']): string {
  if (typeof content === 'string') return content
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
}

/**
 * The last `max` text turns of the Claude-format history as Gemini turns,
 * for replay when a session opens or the character switches. Consecutive
 * turns by the same role are merged, and the list starts with a user turn.
 */
export function historyToGeminiTurns(history: Anthropic.MessageParam[], max = 20): GeminiTurn[] {
  const turns: GeminiTurn[] = []
  for (const h of history) {
    const text = entryText(h.content).trim()
    if (!text) continue
    const role = h.role === 'assistant' ? 'model' : 'user'
    const last = turns[turns.length - 1]
    if (last && last.role === role) last.parts[0].text += `\n${text}`
    else turns.push({ role, parts: [{ text }] })
  }
  const tail = turns.slice(-max)
  while (tail.length > 0 && tail[0].role !== 'user') tail.shift()
  return tail
}
