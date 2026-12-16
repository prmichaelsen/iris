/* @scry.entry
id: code.iris-cut-dash~d5e0d400
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "topic:barge-in", "barge-in", "weblab:iris-live-webrtc", "cut-off", "em-dash", "client"]
summary: >
  Draws the cut-off marker on an Iris reply the learner cut off in live
  mode: a solid em dash right after the last spoken word, in the text
  color, aria-hidden, with a visually hidden " (cut off)" for screen
  readers. applyCutDash trims the last non-empty text segment with
  cutDashParts (shared/live-cutoff.ts) and says where to draw the dash.
  The dash comes from TurnRecord.cutOff (messages.cut_off), never from
  the stored text. Also: cut-off marker, cut off dash, interrupted reply
  marker, barge-in marker, U+2014, CutDash, applyCutDash, cutOff,
  live_reply_cut, em-dash.html mock.
rationale: >
  Keeps the cut-off rendering rule in one place so the live bubble and
  the reloaded bubble draw the same dash, and the stored reply (replay,
  copy, Claude history) never contains it.
applies: >
  changing how a cut-off Iris reply looks, rendering TurnRecord.cutOff,
  debugging a missing or misplaced cut-off dash
seeded_questions:
  - "How does Iris show that a reply was cut off?"
  - "cut-off em dash rendering"
  - "Where is the cut-off dash drawn in the bubble?"
implements: ["design.iris-cutoff-em-dash-mock~e3b6ff0d"]
@scry.entry.end */

import type { TurnSegment } from '../shared/iris-types'
import { CUT_DASH, cutDashParts } from '../shared/live-cutoff'

/** The cut-off dash: visible dash for sighted readers, words for screen readers. */
export function CutDash({ gap }: { gap: string }) {
  return (
    <>
      {gap}
      <span className="cut-dash" aria-hidden="true">{CUT_DASH}</span>
      <span className="sr-only"> (cut off)</span>
    </>
  )
}

/**
 * Segments with the last non-empty text segment trimmed for the dash,
 * the index of that segment, and the gap before the dash. `at` is -1
 * when there is no spoken text to put the dash after.
 */
export function applyCutDash(segments: TurnSegment[]): {
  segments: TurnSegment[]
  at: number
  gap: string
} {
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i]
    if (seg.type !== 'text') continue
    const { text, gap } = cutDashParts(seg.text)
    if (!text.trim()) continue
    const out = segments.slice(0, i + 1)
    out[i] = { ...seg, text }
    // Text after the cut point is empty by construction; drop it so the
    // dash is the last thing in the bubble's text.
    for (let j = i + 1; j < segments.length; j++) {
      const rest = segments[j]
      if (rest.type !== 'text') out.push(rest)
    }
    return { segments: out, at: i, gap }
  }
  return { segments, at: -1, gap: '' }
}
