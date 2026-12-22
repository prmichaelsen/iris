/* @scry.entry
id: code.iris-call-ended-notice~05289073
kind: code
status: active
weight: 0.5
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "weblab:iris-live-webrtc", "call-ended", "quest-notice", "client"]
summary: >
  The "Call ended" chat notice after an iris-live-webrtc call (Q5), styled
  as the Quest complete notice; polls the call summary until settled.
  Also: CallEndedNotice, call ended badge, call time, billed time.
rationale: Originator answer to Q5, 2026-12-16.
applies: changing the Call ended notice, debugging a notice stuck on adding up the time
seeded_questions:
  - "Where is the iris Call ended notice rendered?"
  - "call ended notice stuck adding up the time"
depends_on: ["code.iris-live-call-summary~68d32f85"]
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */
/**
 * CallEndedNotice — iris-live-webrtc Q5 (design.iris-live-webrtc~dd89c0cf):
 * after a live call, an inline notice in the Quest complete style
 * (quest-notice-inline + quest-notice-inline-complete, no new styles):
 *
 *   Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits
 *
 * The line always shows numbers. At hang-up it shows the client's
 * estimates (live-call-estimate.ts); when ElevenLabs' charge is in
 * (usually ~5-30 s after hang-up) GET /api/live-webrtc/call?id= returns
 * the settled values from live_calls and they replace the estimates in
 * place. Text only, like the quest notice: no icon, no loading chrome.
 */
import { useEffect, useRef, useState } from 'react'
import { callEndedText, fetchCallSummary, type CallSummary } from './live-call-summary'
import { getCallEstimate } from './live-call-estimate'

/** Poll gaps: fast while the end-of-call settle runs, then slower. */
const POLL_MS = [2_000, 5_000, 5_000, 5_000, 5_000, 10_000, 10_000, 15_000, 30_000, 60_000, 120_000]

export function CallEndedNotice({ callId, onAnchor }: {
  callId: string
  /** The learner's last D1 message id at hang-up, to keep the notice in place on reload. */
  onAnchor?: (messageId: string) => void
}) {
  const [summary, setSummary] = useState<CallSummary | null>(null)
  const anchorRef = useRef(onAnchor)
  anchorRef.current = onAnchor

  useEffect(() => {
    const ctrl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    const load = async () => {
      const s = await fetchCallSummary(callId, ctrl.signal)
      if (ctrl.signal.aborted) return
      if (s) setSummary(s)
      if (s?.last_message_id) anchorRef.current?.(s.last_message_id)
      if (s?.settled) return
      if (attempt < POLL_MS.length) timer = setTimeout(load, POLL_MS[attempt++])
      // Out of polls: the estimate stays on screen, no error chrome.
      else console.warn(`[call-ended] call ${callId} not settled after polling; keeping the estimate`)
    }
    load()
    return () => { ctrl.abort(); if (timer) clearTimeout(timer) }
  }, [callId])

  return (
    <div
      className="quest-notice-inline quest-notice-inline-complete"
      data-testid="call-ended-notice"
      data-settled={summary?.settled ? 'true' : 'false'}
    >
      {callEndedText(summary, getCallEstimate(callId))}
    </div>
  )
}
