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
  /** "Mute mic": the published track goes silent; the call stays open. */
  setMicMuted(muted: boolean): void
  /** "Mute sound": Iris is silent on this device; the call keeps going. */
  setOutputMuted(muted: boolean): void
}

export interface LiveWebrtcCallbacks {
  onConnect(): void
  /** Session ended (by us, by ElevenLabs, or by error). */
  onEnd(reason: string): void
  /** 'speaking' while Iris talks, 'listening' otherwise. */
  onMode?(mode: string): void
  /** The learner's voice was heard (ElevenLabs' voice-activity score). Feeds the call tally. */
  onVoiceActivity?(): void
  /**
   * The learner cut Iris off: ElevenLabs reports the reply it was given
   * and the part actually spoken. Relayed to the DO (unit 1).
   */
  onCorrection?(original: string, corrected: string): void
  /**
   * A call that connected has ended (hang-up or disconnect), once. The
   * page shows the "Call ended" notice for this live_calls id (Q5).
   */
  onCallEnded?(callId: string): void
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
  const { conversation_token, session_token, call_id } = await res.json() as {
    conversation_token: string; session_token: string; call_id?: string
  }
  // Unit 2 (call-minute billing): the Worker settles the call from
  // ElevenLabs' own charge; tell it which conversation this is, and when
  // it ended. Best effort: a cron sweep settles anything missed.
  let endReported = false
  let connected = false
  const reportEnd = (): void => {
    if (!call_id || endReported) return
    endReported = true
    postCall('/api/live-webrtc/call-end', { call_id })
    if (connected) cb.onCallEnded?.(call_id)
  }
  // Loaded only for T1 users, so the default bundle does not grow.
  const { Conversation } = await import('@elevenlabs/client')
  let ended = false
  const output = createOutputMute()
  const finish = (reason: string): void => {
    if (ended) return
    ended = true
    output.stop()
    reportEnd()
    cb.onEnd(reason)
  }
  const conv = await Conversation.startSession({
    conversationToken: conversation_token,
    connectionType: 'webrtc',
    customLlmExtraBody: { iris_session: session_token },
    // Lets the Worker find this call at ElevenLabs if call-start is lost.
    ...(call_id ? { userId: call_id } : {}),
    onConnect: () => { connected = true; cb.onConnect() },
    onDisconnect: (d: unknown) => {
      const reason = (d as { reason?: string } | undefined)?.reason ?? 'disconnected'
      finish(reason)
    },
    onError: (message: unknown) => {
      console.warn('[live-webrtc] error:', message)
    },
    onModeChange: ({ mode }: { mode: string }) => {
      output.apply()
      cb.onMode?.(mode)
    },
    onVadScore: ({ vadScore }: { vadScore: number }) => { if (vadScore > 0.5) cb.onVoiceActivity?.() },
    onAgentResponseCorrection: (c: { original_agent_response: string; corrected_agent_response: string }) => {
      cb.onCorrection?.(c.original_agent_response, c.corrected_agent_response)
    },
  })
  if (call_id) {
    const conversationId = conv.getId()
    if (conversationId) postCall('/api/live-webrtc/call-start', { call_id, conversation_id: conversationId })
  }
  return {
    setMicMuted(muted: boolean) {
      conv.setMicMuted(muted)
    },
    setOutputMuted(muted: boolean) {
      conv.setVolume({ volume: muted ? 0 : 1 })
      output.set(muted)
    },
    async end() {
      ended = true
      output.stop()
      await conv.endSession().catch(() => { /* already closed */ })
      reportEnd()
    },
  }
}

/**
 * The SDK plays Iris through <audio> elements it appends to <body>. iOS
 * ignores their volume, so mute the elements themselves, including any added
 * or re-attached later.
 */
function createOutputMute() {
  let muted = false
  let observer: MutationObserver | null = null
  const apply = (): void => {
    if (!observer) return
    document.querySelectorAll<HTMLAudioElement>('body > audio').forEach((el) => { el.muted = muted })
  }
  const stop = (): void => {
    observer?.disconnect()
    observer = null
  }
  return {
    apply,
    stop,
    set(next: boolean): void {
      muted = next
      if (!observer) {
        observer = new MutationObserver(apply)
        observer.observe(document.body, { childList: true })
      }
      apply()
      if (!next) stop()
    },
  }
}

/** Fire-and-forget POST that survives the tab closing (keepalive). */
function postCall(path: string, body: Record<string, string>): void {
  fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch((err) => console.warn(`[live-webrtc] ${path} failed:`, err))
}
