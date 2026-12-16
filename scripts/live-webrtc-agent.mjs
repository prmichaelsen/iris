#!/usr/bin/env node
/* @scry.entry
id: code.iris-live-webrtc-agent-script~454b2a0d
kind: code
status: active
weight: 0.5
tags: ["scope:iris", "iris", "topic:elevenlabs", "elevenlabs", "topic:webrtc", "webrtc", "weblab:iris-live-webrtc", "script", "custom-llm"]
summary: >
  Creates or updates the ElevenLabs ConvAI agent for the iris-live-webrtc
  weblab: custom LLM pointed at askiris.chat's chat-completions endpoint,
  Bearer secret stored as an ElevenLabs workspace secret, Helen voice on
  eleven_v4_turbo with German phonology, quiet-wait turn settings, 2 h
  call cap, custom_llm_extra_body enabled. Idempotent; prints the agent id.
  Also: provision ElevenLabs agent, IRIS_LIVE_AGENT_ID, convai secrets,
  recreate agent on a new ElevenLabs account.
rationale: >
  The agent lives in ElevenLabs, not in the repo; this script is the only
  record of its config and the way to recreate it (e.g. when Iris moves to
  its own ElevenLabs account).
applies: >
  provisioning the iris-live-webrtc agent, moving Iris to a new ElevenLabs
  account, changing the live WebRTC voice or turn settings
seeded_questions:
  - "How do I recreate the Iris live WebRTC ElevenLabs agent?"
  - "iris live webrtc agent config script"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */
//
// Usage:
//   EL_API_KEY=... IRIS_LIVE_LLM_SECRET=... node scripts/live-webrtc-agent.mjs
// Then: wrangler var IRIS_LIVE_AGENT_ID=<printed id> (wrangler.toml [vars]).

const BASE = 'https://api.elevenlabs.io'
const AGENT_NAME = 'iris-live-webrtc'
const SECRET_NAME = 'iris-live-llm-bearer'
// ElevenLabs appends /chat/completions to this URL (verified 2026-12-15:
// a full-path URL produced POST .../chat/completions/chat/completions).
const LLM_URL = 'https://askiris.chat/api/live-webrtc/llm'
const VOICE_ID = 'XB0fDUnXU5powFXDhCwa' // Helen, same as wrangler.toml ELEVENLABS_VOICE_ID

const key = process.env.EL_API_KEY
const llmSecret = process.env.IRIS_LIVE_LLM_SECRET
if (!key || !llmSecret) {
  console.error('EL_API_KEY and IRIS_LIVE_LLM_SECRET are required')
  process.exit(2)
}

async function el(method, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${text.slice(0, 800)}`)
  return text ? JSON.parse(text) : {}
}

async function ensureSecret() {
  const { secrets = [] } = await el('GET', '/v1/convai/secrets')
  const found = secrets.find((s) => s.name === SECRET_NAME)
  if (found) {
    await el('PATCH', `/v1/convai/secrets/${found.secret_id}`, { type: 'update', name: SECRET_NAME, value: llmSecret })
    return found.secret_id
  }
  const created = await el('POST', '/v1/convai/secrets', { type: 'new', name: SECRET_NAME, value: llmSecret })
  return created.secret_id
}

function agentConfig(secretId) {
  return {
    name: AGENT_NAME,
    conversation_config: {
      agent: {
        // Iris speaks when the learner speaks; no canned greeting.
        first_message: '',
        // German phonology for TTS (lesson.elevenlabs-language-code-mixed-text~efdbcd92).
        language: 'de',
        prompt: {
          // The real system prompt, history and tools live in the Worker.
          prompt: 'You are Iris, a German tutor.',
          llm: 'custom-llm',
          custom_llm: { url: LLM_URL, model_id: 'iris', api_key: { secret_id: secretId } },
          // A Claude turn with tools can take several seconds; never cascade
          // to an ElevenLabs model (that would break Iris's persona).
          cascade_timeout_seconds: 15,
          backup_llm_config: { preference: 'disabled' },
        },
      },
      tts: { voice_id: VOICE_ID, model_id: 'eleven_v4_turbo' },
      // Quiet wait: no "are you still there" fillers
      // (lesson.elevenlabs-turn-timeout-disable-silence~4d62a6c3).
      turn: {
        turn_timeout: -1.0,
        silence_end_call_timeout: -1.0,
        mode: 'turn',
        soft_timeout_config: { timeout_seconds: -1.0 },
      },
      // Default cap is 600 s (max_duration_exceeded); 7200 is the maximum.
      conversation: { max_duration_seconds: 7200 },
    },
    platform_settings: {
      overrides: { custom_llm_extra_body: true },
    },
  }
}

const secretId = await ensureSecret()
const { agents = [] } = await el('GET', `/v1/convai/agents?search=${encodeURIComponent(AGENT_NAME)}`)
const existing = agents.find((a) => a.name === AGENT_NAME)
const cfg = agentConfig(secretId)
let agentId
if (existing) {
  agentId = existing.agent_id
  await el('PATCH', `/v1/convai/agents/${agentId}`, cfg)
} else {
  agentId = (await el('POST', '/v1/convai/agents/create', cfg)).agent_id
}
const back = await el('GET', `/v1/convai/agents/${agentId}`)
const p = back.conversation_config?.agent?.prompt ?? {}
console.log(JSON.stringify({
  agent_id: agentId,
  llm: p.llm,
  custom_llm_url: p.custom_llm?.url,
  backup_llm_config: p.backup_llm_config ?? null,
  cascade_timeout_seconds: p.cascade_timeout_seconds,
  language: back.conversation_config?.agent?.language,
  tts_model: back.conversation_config?.tts?.model_id,
  max_duration_seconds: back.conversation_config?.conversation?.max_duration_seconds,
  custom_llm_extra_body: back.platform_settings?.overrides?.custom_llm_extra_body,
}, null, 2))
