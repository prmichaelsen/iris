/* @scry.entry
id: code.iris-live-call-estimate~f3130ec7
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:billing", "billing", "topic:webrtc", "webrtc", "weblab:iris-live-webrtc", "call-ended", "estimate", "call-timer", "client"]
summary: >
  Client-side running tally for an iris-live-webrtc call: wall-clock call
  time (drives the in-call timer), quiet time (pauses over 10 s, which
  ElevenLabs bills at 1/20 rate) and the estimated credits, so the "Call
  ended" notice shows full numbers at hang-up and swaps in the settled
  values later. Display only; billing stays the settled ElevenLabs
  charge. Also: createCallTracker, CallEstimate, estimateFromWall,
  call estimate, running call timer, quiet gap, silence estimate,
  instant call-ended numbers, no adding up the time.
rationale: >
  Originator, 2026-12-22 voice: keep a running total during the call,
  show estimates at hang-up and replace them with the real values, no
  loading chrome.
applies: >
  changing the in-call timer, changing the call-ended estimate, tuning
  the quiet-gap rule or the credit rates
seeded_questions:
  - "How are the call-ended estimates computed?"
  - "Where does the running call timer come from?"
  - "Why does the call-ended notice show numbers before ElevenLabs settles?"
@scry.entry.end */

/** ElevenLabs Agents rates x 2.5 markup x 100 credits/USD (worker/live-call-billing.ts). */
export const ACTIVE_CREDITS_PER_MIN = 20
export const SILENCE_CREDITS_PER_MIN = 1
/** A pause longer than this is billed as quiet time, all of it. */
export const QUIET_GAP_S = 10

/** What the notice shows before ElevenLabs settles; display only. */
export interface CallEstimate {
  callSeconds: number
  voiceMin: number
  silenceMin: number
  /** Credits for Iris's replies (Claude), from the balance drop during the call. */
  replyCredits: number
  totalCredits: number
}

export function buildEstimate(callSeconds: number, silenceSeconds: number, replyCredits: number): CallEstimate {
  const call = Math.max(0, callSeconds)
  const quiet = Math.min(Math.max(0, silenceSeconds), call)
  const voiceMin = (call - quiet) / 60
  const silenceMin = quiet / 60
  const reply = Math.max(0, Math.round(replyCredits))
  return {
    callSeconds: call,
    voiceMin,
    silenceMin,
    replyCredits: reply,
    totalCredits: Math.round(voiceMin * ACTIVE_CREDITS_PER_MIN + silenceMin * SILENCE_CREDITS_PER_MIN) + reply,
  }
}

/** No activity record (page reloaded before settle): treat the whole call as talking time. */
export function estimateFromWall(wallSeconds: number, replyCredits: number): CallEstimate {
  return buildEstimate(wallSeconds, 0, replyCredits)
}

export interface CallTracker {
  /** Elapsed wall-clock seconds since the call connected. */
  elapsedSeconds(): number
  /** Someone is talking (Iris mode change, voice activity, a transcript). */
  activity(): void
  /** Iris started or stopped speaking: continuous activity while true. */
  speaking(on: boolean): void
  /** Close the tally and return the estimate. */
  finish(replyCredits: number): CallEstimate
}

/** Running tally, started when the call connects. `now` is injectable for tests. */
export function createCallTracker(now: () => number = Date.now): CallTracker {
  const t0 = now()
  let lastEnd = t0
  let isSpeaking = false
  let quietMs = 0
  const closeGap = (t: number) => {
    const gap = t - lastEnd
    if (gap > QUIET_GAP_S * 1000) quietMs += gap
  }
  return {
    elapsedSeconds: () => Math.max(0, (now() - t0) / 1000),
    activity() {
      const t = now()
      if (!isSpeaking) closeGap(t)
      lastEnd = t
    },
    speaking(on) {
      const t = now()
      if (!isSpeaking) closeGap(t)
      isSpeaking = on
      lastEnd = t
    },
    finish(replyCredits) {
      const t = now()
      if (!isSpeaking) closeGap(t)
      return buildEstimate((t - t0) / 1000, quietMs / 1000, replyCredits)
    },
  }
}

/** Estimates by call id, from hang-up until the notice has settled values. */
const estimates = new Map<string, CallEstimate>()
export const setCallEstimate = (callId: string, e: CallEstimate): void => { estimates.set(callId, e) }
export const getCallEstimate = (callId: string): CallEstimate | undefined => estimates.get(callId)
