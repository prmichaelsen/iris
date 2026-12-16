/* @scry.entry
id: code.iris-live-call-summary~68d32f85
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:billing", "billing", "topic:webrtc", "webrtc", "weblab:iris-live-webrtc", "call-ended", "call-breakdown", "client"]
summary: >
  Shared text for the iris-live-webrtc call breakdown (Q5): the "Call
  ended" chat notice (Quest complete style) and the Live call row in
  Billing > Recent activity use the same formatters, so both show the same
  numbers. Billed time = speaking and listening = ElevenLabs' voice
  (active) minutes. Also: callEndedText, callBreakdownText, fmtCallClock,
  fetchCallSummary, live_calls, call time, speaking and listening,
  quiet time, call-ended notice.
rationale: >
  The originator asked for the same breakdown in the chat and in Billing;
  one module keeps the wording and rounding identical in both places.
applies: >
  changing the Call ended notice, changing the Billing live call row,
  renaming call breakdown terms
seeded_questions:
  - "Where is the Call ended notice text built?"
  - "iris call breakdown billed time speaking and listening"
  - "Why do the chat notice and Billing row show the same numbers?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

/** GET /api/live-webrtc/call?id= (worker/live-call-billing.ts callSummary). */
export interface CallSummary {
  settled: boolean
  call_seconds?: number | null
  voice_min?: number | null
  silence_min?: number | null
  iris_speaking_s?: number | null
  call_credits?: number
  replies?: number
  reply_credits?: number
  total_credits?: number
  /** D1 id of the learner's last message when the call ended (anchor). */
  last_message_id?: string | null
}

/** Seconds as m:ss, or h:mm:ss from an hour. */
export function fmtCallClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Shared phrase for the billed part of a call. */
export function billedPhrase(voiceMin: number): string {
  return `${fmtCallClock(voiceMin * 60)} speaking and listening (billed)`
}

/**
 * The chat notice, one line like "Quest complete: ...":
 *   Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits
 * Before ElevenLabs' charge is in, the times are not known yet.
 */
export function callEndedText(s: CallSummary | null): string {
  if (!s || !s.settled) return 'Call ended · adding up the time'
  if (s.call_seconds == null) return 'Call ended'
  const credits = s.total_credits ?? 0
  return [
    'Call ended',
    `${fmtCallClock(s.call_seconds)} call`,
    billedPhrase(s.voice_min ?? 0),
    `${credits.toLocaleString()} ${credits === 1 ? 'credit' : 'credits'}`,
  ].join(' · ')
}

/**
 * The Billing row's breakdown line (same numbers as the notice, plus quiet
 * time, which is the rest of the call's charge):
 *   4:51 call · 2:51 speaking and listening (billed) · 2:00 quiet at 1/20 rate
 */
export function callBreakdownText(c: { call_seconds: number; voice_min: number; silence_min: number }): string {
  const parts = [`${fmtCallClock(c.call_seconds)} call`, billedPhrase(c.voice_min)]
  if (c.silence_min > 0) parts.push(`${fmtCallClock(c.silence_min * 60)} quiet at 1/20 rate`)
  return parts.join(' · ')
}

/** Fetch one call's summary; null on any failure. */
export async function fetchCallSummary(callId: string, signal?: AbortSignal): Promise<CallSummary | null> {
  try {
    const r = await fetch(`/api/live-webrtc/call?id=${encodeURIComponent(callId)}`, {
      credentials: 'same-origin', signal,
    })
    if (!r.ok) return null
    return await r.json() as CallSummary
  } catch {
    return null
  }
}
