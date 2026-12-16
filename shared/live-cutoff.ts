/* @scry.entry
id: code.iris-live-cutoff~b1715233
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "topic:barge-in", "barge-in", "weblab:iris-live-webrtc", "cut-off", "shared"]
summary: >
  Shared (worker + client) helpers that line up ElevenLabs' corrected
  agent response (the part Iris actually spoke before the learner cut
  her off) with the reply text Iris saved and displayed. The spoken text
  is a subsequence of the saved text once whitespace is ignored, because
  the saved text also holds pieces ElevenLabs never received (bracketed
  tags, widget JSON, paragraph breaks). Returns where to cut each text
  piece; null when the texts do not line up, so callers can fall back.
  Also: onAgentResponseCorrection, agent_response_correction,
  corrected_agent_response, spoken part, cut-off reply, truncate reply,
  CUT_OFF_NOTE, alignSpokenPrefix, cutPieces.
rationale: >
  Both the Durable Object (D1 row + Claude history) and the page (the
  visible bubble) must cut a cut-off reply at the same place; one
  function keeps them in agreement.
applies: >
  handling an ElevenLabs agent_response_correction, truncating an
  interrupted Iris reply, changing what Claude is told about a cut-off reply
seeded_questions:
  - "How does Iris keep only the spoken part of a cut-off reply?"
  - "align corrected agent response with saved reply text"
  - "What does the cut-off note in Claude history say?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

/**
 * Appended to a cut-off reply in Claude's history (never shown to the
 * learner) so the next turn knows the rest of the reply was not heard.
 */
export const CUT_OFF_NOTE =
  '[Cut off: the learner interrupted here. They did not hear the rest of this reply.]'

/** Longest run of saved-only characters skipped between two spoken ones. */
const MAX_SKIP = 400

const isSpace = (c: string): boolean => /\s/.test(c)

/** Trailing ellipsis / dash some transcripts add at the cut point. */
function trimCutPunctuation(s: string): string {
  return s.replace(/[\s.…–—-]+$/u, '')
}

/**
 * Index in `full` just past the last character of `spoken`, matching
 * non-whitespace characters case-insensitively as a subsequence.
 * Returns 0 for an empty spoken text and null when it does not line up.
 */
export function alignSpokenPrefix(full: string, spoken: string): number | null {
  const want = trimCutPunctuation(spoken)
  let i = 0
  let end = 0
  for (const ch of want) {
    if (isSpace(ch)) continue
    const c = ch.toLowerCase()
    let skipped = 0
    while (i < full.length && full[i].toLowerCase() !== c) {
      if (!isSpace(full[i])) skipped++
      if (skipped > MAX_SKIP) return null
      i++
    }
    if (i >= full.length) return null
    i++
    end = i
  }
  // Keep a trailing word fragment's punctuation (e.g. "Kino." when the
  // transcript dropped the full stop) but never run into the next word.
  while (end < full.length && /[.,!?;:…"'“”„)]/u.test(full[end])) end++
  return end
}

export interface CutPoint {
  /** Index of the text piece the cut falls in. */
  piece: number
  /** Characters of that piece to keep. */
  offset: number
}

/**
 * Where to cut a reply made of several text pieces (text blocks between
 * badges or widgets). Pieces are aligned as one text. Null when the
 * spoken text does not line up with the pieces.
 */
export function cutPieces(pieces: string[], spoken: string): CutPoint | null {
  const full = pieces.join('')
  const at = alignSpokenPrefix(full, spoken)
  if (at === null) return null
  if (pieces.length === 0) return { piece: 0, offset: 0 }
  let rest = at
  for (let p = 0; p < pieces.length; p++) {
    if (rest <= pieces[p].length) {
      // A cut exactly at a piece end belongs to that piece, not the next.
      return { piece: p, offset: rest }
    }
    rest -= pieces[p].length
  }
  const last = pieces.length - 1
  return { piece: last, offset: pieces[last].length }
}

/**
 * Apply a cut to text pieces: pieces before the cut are kept whole, the
 * cut piece is trimmed, later pieces become empty.
 */
export function applyCut(pieces: string[], cut: CutPoint): string[] {
  return pieces.map((t, p) => {
    if (p < cut.piece) return t
    if (p === cut.piece) return t.slice(0, cut.offset).trimEnd()
    return ''
  })
}

/** The cut-off marker drawn after a cut-off reply's last spoken word. */
export const CUT_DASH = '—'

/**
 * Text and gap for drawing the cut-off dash after a cut-off reply
 * (approved mock: agent/design/mocks/iris-cutoff-marker/em-dash.html).
 * Trailing spaces and , ; : - – — are trimmed so it never reads ",—";
 * a cut inside a word keeps the fragment; after . ! ? or a quote mark
 * the dash follows a space. The dash itself is never stored in content.
 */
export function cutDashParts(text: string): { text: string; gap: string } {
  const t = text.replace(/[\s,;:\-–—]+$/u, '')
  return { text: t, gap: /[.!?“”"]$/u.test(t) ? ' ' : '' }
}
