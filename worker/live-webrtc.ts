/* @scry.entry
id: code.iris-live-webrtc~ef2749aa
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:webrtc", "webrtc", "topic:elevenlabs", "elevenlabs", "custom-llm", "weblab:iris-live-webrtc"]
summary: >
  Worker side of the iris-live-webrtc spike. GET /api/live-webrtc/session
  (cookie auth, weblab iris-live-webrtc T1, billing preflight) returns an
  ElevenLabs ConvAI conversation token plus a signed per-session token.
  POST /api/live-webrtc/llm/chat/completions is the agent's custom LLM:
  ElevenLabs calls it with an OpenAI chat-completions body, the Bearer
  secret and elevenlabs_extra_body.iris_session; the Worker verifies both
  and forwards the user's last utterance to the user's IrisConversationDO,
  which runs a normal Iris turn (prompt, history, tools, billing) and
  streams the text back as OpenAI SSE. Also: custom LLM endpoint, chat
  completions SSE, conversation token, session token HMAC, ElevenLabs
  WebRTC Iris, live voice spike, openAiSseStream, verifySessionToken.
rationale: >
  Lets ElevenLabs own WebRTC, turn-taking, echo cancellation and TTS while
  Iris's persona and turn engine stay in the Worker.
applies: >
  debugging the iris-live-webrtc weblab, changing the ElevenLabs custom-LLM
  endpoint, adding auth to custom-LLM callbacks, extending live WebRTC voice
seeded_questions:
  - "How does ElevenLabs call Iris's Claude turn?"
  - "iris live webrtc custom llm endpoint"
  - "How is the custom LLM request tied to an Iris user?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

import type { Env } from './tools/shared'
import { getCurrentUser } from './auth'
import { evaluateFeature } from './weblab'
import { AI_CONSENT_VERSION } from '../shared/ai-consent'
import { liveCallPreflight, recordCallSession, callIdFromSessionToken } from './live-call-billing'

export const LIVE_WEBRTC_FEATURE = 'iris-live-webrtc'
export const LIVE_WEBRTC_SESSION_PATH = '/api/live-webrtc/session'
export const LIVE_WEBRTC_LLM_PATH = '/api/live-webrtc/llm/chat/completions'
/** Internal DO path; only reachable through the Worker's stub.fetch. */
export const LIVE_WEBRTC_DO_PATH = '/llm-turn'
/** Session token lifetime; matches the agent's 2 h max call duration. */
const SESSION_TTL_S = 2 * 60 * 60
const EL_BASE = 'https://api.elevenlabs.io'

const enc = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
  )
}

/** Token = b64url({"u":userId,"e":expiry}) + "." + b64url(HMAC-SHA256). */
export async function signSessionToken(
  secret: string, userId: string, nowS = Math.floor(Date.now() / 1000),
): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ u: userId, e: nowS + SESSION_TTL_S })))
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(payload))
  return `${payload}.${b64url(new Uint8Array(sig))}`
}

/** Returns the userId, or null when the token is malformed, forged or expired. */
export async function verifySessionToken(
  secret: string, token: unknown, nowS = Math.floor(Date.now() / 1000),
): Promise<string | null> {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  try {
    const ok = await crypto.subtle.verify(
      'HMAC', await hmacKey(secret), b64urlDecode(parts[1]) as BufferSource, enc.encode(parts[0]),
    )
    if (!ok) return null
    const body = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0]))) as { u?: unknown; e?: unknown }
    if (typeof body.u !== 'string' || !body.u) return null
    if (typeof body.e !== 'number' || body.e < nowS) return null
    return body.u
  } catch {
    return null
  }
}

/** Constant-time string compare for the Bearer secret. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

type ChatMessage = { role?: unknown; content?: unknown }

/** Last user utterance from an OpenAI chat-completions messages array. */
export function lastUserText(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as ChatMessage
    if (m?.role !== 'user') continue
    if (typeof m.content === 'string') return m.content.trim()
    if (Array.isArray(m.content)) {
      return m.content
        .map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string'
          ? (p as { text: string }).text : ''))
        .join('').trim()
    }
    return ''
  }
  return ''
}

/** Last assistant message text from an OpenAI messages array ('' if none). */
export function lastAssistantText(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as ChatMessage
    if (m?.role !== 'assistant') continue
    return typeof m.content === 'string' ? m.content : ''
  }
  return ''
}

export interface SseSink {
  readable: ReadableStream<Uint8Array>
  /** Stream one text delta. Ignored after the caller disconnects (barge-in). */
  write(delta: string): void
  /** Send finish_reason=stop and [DONE], then close. Idempotent. */
  close(): void
}

/**
 * OpenAI chat.completion.chunk SSE stream (the format ElevenLabs consumes).
 * `onCancel` fires once when the reader goes away before we close the
 * stream: ElevenLabs cancelled the request (speculative turn or barge-in).
 */
export function openAiSseStream(model = 'iris', onCancel?: () => void): SseSink {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const id = `chatcmpl-${crypto.randomUUID()}`
  const created = Math.floor(Date.now() / 1000)
  let gone = false
  let closed = false
  let first = true
  const markGone = (): void => {
    if (gone) return
    gone = true
    if (!closed) onCancel?.()
  }
  writer.closed.catch(markGone)
  const send = (data: string): void => {
    if (gone) return
    writer.write(enc.encode(`data: ${data}\n\n`)).catch(markGone)
  }
  const chunk = (delta: Record<string, unknown>, finish: string | null): string =>
    JSON.stringify({
      id, object: 'chat.completion.chunk', created, model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    })
  return {
    readable,
    write(delta: string) {
      if (closed || !delta) return
      send(chunk(first ? { role: 'assistant', content: delta } : { content: delta }, null))
      first = false
    },
    close() {
      if (closed) return
      closed = true
      send(chunk({}, 'stop'))
      send('[DONE]')
      writer.close().catch(() => { /* caller already gone */ })
    },
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/** GET /api/live-webrtc/session — conversation token + signed session token. */
export async function handleLiveWebrtcSession(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405)
  const session = await getCurrentUser(env.DB, request)
  if (!session) return json({ error: 'unauthorized' }, 401)
  const userId = session.user.id
  const wl = await evaluateFeature(env.DB, LIVE_WEBRTC_FEATURE, { userId, email: session.user.email })
  if (wl.treatment !== 'T1') return json({ error: 'not_enrolled' }, 403)
  // A3 (Apple 5.1.2(i)): no conversation token before the learner accepted
  // the current AI data-sharing disclosure — the WebRTC mic sends audio
  // straight to ElevenLabs, so this endpoint is the server-side gate.
  const consent = await env.DB
    .prepare('SELECT ai_consent_version FROM users WHERE id = ?')
    .bind(userId)
    .first<{ ai_consent_version: number | null }>()
  if ((consent?.ai_consent_version ?? 0) < AI_CONSENT_VERSION) {
    return json({ error: 'consent_required' }, 403)
  }
  if (!env.IRIS_LIVE_AGENT_ID || !env.IRIS_LIVE_LLM_SECRET) {
    return json({ error: 'not_configured' }, 503)
  }
  // Unit 2: credits held for any open call count against the balance.
  const pf = await liveCallPreflight(env.DB, userId)
  if (!pf.ok) return json({ error: 'billing_blocked', balance: pf.balance }, 402)

  const r = await fetch(
    `${EL_BASE}/v1/convai/conversation/token?agent_id=${encodeURIComponent(env.IRIS_LIVE_AGENT_ID)}`,
    // The token must come from the account that owns the agent.
    { headers: { 'xi-api-key': env.IRIS_LIVE_EL_API_KEY ?? env.ELEVENLABS_API_KEY } },
  )
  if (r.status === 429) return json({ error: 'voice_busy' }, 503)
  if (!r.ok) {
    console.error(`[live-webrtc] token mint failed: status=${r.status} body=${(await r.text()).slice(0, 300)}`)
    return json({ error: 'token_failed' }, 502)
  }
  const { token } = await r.json() as { token: string }
  const sessionToken = await signSessionToken(env.IRIS_LIVE_LLM_SECRET, userId)
  // Unit 2: one live_calls row per go-live; the page reports the
  // ElevenLabs conversation and passes call_id as its user_id.
  const callId = callIdFromSessionToken(sessionToken)
  await recordCallSession(env.DB, callId, userId)
  console.log(`[live-webrtc] session minted: user_id=${userId} call_id=${callId}`)
  return json({ conversation_token: token, session_token: sessionToken, call_id: callId })
}

/** POST /api/live-webrtc/llm/chat/completions — the agent's custom LLM. */
export async function handleLiveWebrtcLLM(
  request: Request, env: Env, buildId: string,
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const secret = env.IRIS_LIVE_LLM_SECRET
  if (!secret) return json({ error: 'not_configured' }, 503)
  const auth = request.headers.get('Authorization') ?? ''
  if (!safeEqual(auth, `Bearer ${secret}`)) return json({ error: 'unauthorized' }, 401)

  let body: Record<string, unknown>
  try { body = await request.json() as Record<string, unknown> }
  catch { return json({ error: 'bad_json' }, 400) }
  const extra = (body.elevenlabs_extra_body ?? {}) as Record<string, unknown>
  const userId = await verifySessionToken(secret, extra.iris_session)
  if (!userId) return json({ error: 'bad_session' }, 401)

  const text = lastUserText(body.messages)
  // ElevenLabs' own view of the last Iris reply: after a barge-in it holds
  // the spoken part only (unit 1 reliability check, design.iris-live-webrtc).
  const prevReply = lastAssistantText(body.messages)
  console.log(`[live-webrtc] llm turn: user_id=${userId} text_len=${text.length} n_messages=${Array.isArray(body.messages) ? body.messages.length : 0} prev_reply_len=${prevReply.length} prev_reply_tail=${JSON.stringify(prevReply.slice(-40))}`)
  if (!text) {
    // Nothing to answer (e.g. an empty first turn): end the stream cleanly
    // so the agent does not wait on us.
    const sse = openAiSseStream()
    sse.close()
    return new Response(sse.readable, { headers: { 'Content-Type': 'text/event-stream' } })
  }

  const stub = env.IRIS_CONVERSATION.get(env.IRIS_CONVERSATION.idFromName(userId))
  const headers = new Headers({ 'Content-Type': 'application/json', 'X-Iris-Live-User': userId })
  if (buildId) headers.set('X-Iris-Build-Id', buildId)
  return stub.fetch(new Request(`https://iris-do${LIVE_WEBRTC_DO_PATH}`, {
    // session: the token's signature tail, one per go-live (ElevenLabs conversation).
    method: 'POST', headers, body: JSON.stringify({ text, prev_reply: prevReply, session: callIdFromSessionToken(String(extra.iris_session)) }),
  }))
}
