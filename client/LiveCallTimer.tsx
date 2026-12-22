/* @scry.entry
id: code.iris-live-call-timer~ce3df8e9
kind: code
status: active
weight: 0.5
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "weblab:iris-live-webrtc", "call-timer", "client"]
summary: >
  The running call timer on the live call screen (iris-live-webrtc): the
  call's wall-clock time counting up, m:ss, read from the call tracker.
  Also: LiveCallTimer, call timer, running call time, in-call clock.
rationale: Originator, 2026-12-22: a running call timer during the call.
applies: changing the in-call timer
seeded_questions:
  - "Where is the live call timer rendered?"
@scry.entry.end */
import { useEffect, useState } from 'react'
import { fmtCallClock } from './live-call-summary'
import type { CallTracker } from './live-call-estimate'

/** Wall-clock call time, counting up once a second. Text only. */
export function LiveCallTimer({ tracker }: { tracker: CallTracker }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [tracker])
  return <span data-testid="live-call-timer">{fmtCallClock(tracker.elapsedSeconds())}</span>
}
