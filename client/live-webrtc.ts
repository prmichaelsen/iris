/* @scry.entry
id: code.iris-live-webrtc-client~12211709
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:webrtc", "webrtc", "topic:elevenlabs", "elevenlabs", "weblab:iris-live-webrtc", "client"]
summary: >
  Client side of the iris-live-webrtc spike. When the learner's weblab
  treatment is T1, "go live" opens an ElevenLabs ConvAI session over
  WebRTC (mic, echo cancellation, turn-taking, Iris's voice) instead of
  streaming PCM over the Iris WebSocket. Captions and widgets still
  arrive over the WebSocket because the Durable Object runs each turn.
  Also: startLiveWebrtc, isLiveWebrtcEnabled, conversation token,
  customLlmExtraBody iris_session, @elevenlabs/client, WebRTC go live.
rationale: >
  Keeps the WebRTC transport in one small module so IrisAppV2 only
  branches at enterLive / exitLive, and the default live mode is untouched.
applies: >
  debugging iris-live-webrtc go live, changing the ElevenLabs client
  session options, removing or promoting the WebRTC live spike
seeded_questions:
  - "How does Iris go live over WebRTC?"
  - "iris live webrtc client startSession"
  - "Where is customLlmExtraBody set for Iris?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

import type { FeatureBundle } from './barge-in'

export function isLiveWebrtcEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-live-webrtc']?.treatment === 'T1'
}

export interface LiveWebrtcHandle {
  end(): Promise<void>
}

export interface LiveWebrtcCallbacks {
  onConnect(): void
  /** Session ended (by us, by ElevenLabs, or by error). */
  onEnd(reason: string): void
  /** 'speaking' while Iris talks, 'listening' otherwise. */
  onMode?(mode: string): void
  /**
   * The learner cut Iris off: ElevenLabs reports the reply it was given
   * and the part actually spoken. Relayed to the DO (unit 1).
   */
  onCorrection?(original: string, corrected: string): void
}

/** Session start timeout: token fetch plus WebRTC connect. */
const START_TIMEOUT_MS = 20_000

export async function startLiveWebrtc(cb: LiveWebrtcCallbacks): Promise<LiveWebrtcHandle> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), START_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch('/api/live-webrtc/session', { credentials: 'same-origin', signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error ?? `session_${res.status}`)
  }
  const { conversation_token, session_token } = await res.json() as {
    conversation_token: string; session_token: string
  }
  // Loaded only for T1 users, so the default bundle does not grow.
  const { Conversation } = await import('@elevenlabs/client')
  let ended = false
  const finish = (reason: string): void => {
    if (ended) return
    ended = true
    cb.onEnd(reason)
  }
  const conv = await Conversation.startSession({
    conversationToken: conversation_token,
    connectionType: 'webrtc',
    customLlmExtraBody: { iris_session: session_token },
    onConnect: () => cb.onConnect(),
    onDisconnect: (d: unknown) => {
      const reason = (d as { reason?: string } | undefined)?.reason ?? 'disconnected'
      finish(reason)
    },
    onError: (message: unknown) => {
      console.warn('[live-webrtc] error:', message)
    },
    onModeChange: ({ mode }: { mode: string }) => cb.onMode?.(mode),
    onAgentResponseCorrection: (c: { original_agent_response: string; corrected_agent_response: string }) => {
      cb.onCorrection?.(c.original_agent_response, c.corrected_agent_response)
    },
  })
  return {
    async end() {
      ended = true
      await conv.endSession().catch(() => { /* already closed */ })
    },
  }
}
