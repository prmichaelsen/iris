/* @scry.entry
id: code.iris-live-webrtc-turn-guard~03f40a41
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "topic:billing", "billing", "weblab:iris-live-webrtc", "speculative-turn", "cut-off", "barge-in"]
summary: >
  Rules for a cancelled iris-live-webrtc reply (unit 1). LiveTurnGuard
  tracks one custom-LLM turn: ElevenLabs cancelling the SSE stream
  aborts its signal (and so the Claude call); the first text sent to
  ElevenLabs, or the first tool run, commits it. Cancelled before commit
  = speculative: no bubble, no history rows, no debit. Cancelled after
  commit = cut off: the reply is kept, then trimmed to the spoken part
  when the page relays ElevenLabs' correction (cutReplyContent).
  Also: speculative reply, speculative_turn, cancel-safe, abort Claude,
  dropSpeculativeTurn, shouldDebitTurn, cutReplyContent, cut_off column,
  agent_response_correction, barge-in billing.
rationale: >
  ElevenLabs sends speculative custom-LLM requests and cancels them; the
  spike ran each to completion, saving and billing replies nobody heard.
  Keeping the rules here keeps them testable outside the Durable Object.
applies: >
  changing how Iris handles cancelled custom-LLM requests, billing
  iris-live-webrtc turns, applying an ElevenLabs response correction
seeded_questions:
  - "What happens when ElevenLabs cancels a speculative Iris reply?"
  - "Is a speculative live webrtc turn billed?"
  - "iris speculative reply abort history debit"
  - "How is a cut-off Iris reply saved?"
implements: ["design.iris-live-webrtc~dd89c0cf"]
@scry.entry.end */

import type { ContentBlock } from '../shared/types/widgets'
import { alignSpokenPrefix, applyCut, cutPieces } from '../shared/live-cutoff'

export class LiveTurnGuard {
  private readonly ctrl = new AbortController()
  private _committed = false

  /** Aborted when ElevenLabs drops the custom-LLM stream. */
  get signal(): AbortSignal { return this.ctrl.signal }
  get aborted(): boolean { return this.ctrl.signal.aborted }
  get committed(): boolean { return this._committed }
  /** Cancelled before anything was sent or run: drop the whole turn. */
  get speculative(): boolean { return this.aborted && !this._committed }

  cancel(): void {
    if (!this.ctrl.signal.aborted) this.ctrl.abort(new Error('custom-llm stream cancelled'))
  }

  /** From here on a cancel is a cut-off, not a speculative reply. */
  commit(): void {
    if (!this.aborted) this._committed = true
  }
}

/** Debit rule for a turn. Control-arm turns (no guard) are unchanged. */
export function shouldDebitTurn(opts: { skipBilling?: boolean; guard?: LiveTurnGuard }): boolean {
  if (opts.skipBilling) return false
  return !(opts.guard?.speculative ?? false)
}

/** Remove the rows a speculative turn wrote (user message + streaming reply). */
export async function dropSpeculativeTurn(
  db: D1Database, ids: { userMsgId: string | null; assistantMsgId: string },
): Promise<void> {
  const stmts = [ids.userMsgId, ids.assistantMsgId]
    .filter((id): id is string => !!id)
    .map((id) => db.prepare('DELETE FROM messages WHERE id = ?').bind(id))
  if (stmts.length) await db.batch(stmts)
}

/** Text pieces of a saved reply, in display order. */
export function replyTextPieces(content: string | ContentBlock[]): string[] {
  if (typeof content === 'string') return [content]
  return content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text)
}

/**
 * True when ElevenLabs' original response lines up with the saved reply,
 * i.e. the correction is about this reply and not an older one.
 */
export function correctionMatchesReply(content: string | ContentBlock[], original: string): boolean {
  return alignSpokenPrefix(replyTextPieces(content).join(''), original) !== null
}

export interface CutReply {
  /** Content to save: text trimmed to the spoken part, other blocks kept. */
  content: string | ContentBlock[]
  /** The spoken text as one string (what Claude sees, before CUT_OFF_NOTE). */
  spoken: string
}

/** The last finished iris-live-webrtc reply, kept until it is corrected or replaced. */
export interface LiveReplyRef {
  msgId: string
  content: string | ContentBlock[]
}

export type CorrectionPlan =
  | { action: 'ignore'; reason: 'no_live_reply' | 'mismatch' }
  | { action: 'defer' }
  | {
      action: 'apply'
      msgId: string
      content: string | ContentBlock[]
      spoken: string
      /** False when the corrected text did not line up and was saved as-is. */
      aligned: boolean
      /** Nothing was spoken and no badge or widget remains. */
      empty: boolean
    }

/**
 * What to do with an ElevenLabs correction relayed by the page. Without a
 * live-webrtc reply (the control arm, or a correction for a reply this DO
 * never made) it is ignored. While a live turn is still running and the
 * correction is not about the last finished reply, it waits for that turn.
 */
export function planCorrection(
  last: LiveReplyRef | null, turnActive: boolean, original: string, corrected: string,
): CorrectionPlan {
  if (last && correctionMatchesReply(last.content, original)) {
    const cut = cutReplyContent(last.content, corrected)
    const content = cut ? cut.content : corrected.trim()
    const spoken = cut ? cut.spoken : corrected.trim()
    const hasBlocks = typeof content !== 'string' && content.some((b) => b.type !== 'text')
    return {
      action: 'apply', msgId: last.msgId, content, spoken,
      aligned: cut !== null, empty: !spoken.trim() && !hasBlocks,
    }
  }
  if (turnActive) return { action: 'defer' }
  return { action: 'ignore', reason: last ? 'mismatch' : 'no_live_reply' }
}

/**
 * Trim a saved reply to the part ElevenLabs reports as spoken. Badges and
 * widgets stay (the learner already saw them; Claude history ignores
 * them). Null when the corrected text does not line up with the reply.
 */
export function cutReplyContent(content: string | ContentBlock[], corrected: string): CutReply | null {
  const pieces = replyTextPieces(content)
  const cut = cutPieces(pieces, corrected)
  if (!cut) return null
  const kept = applyCut(pieces, cut)
  const spoken = kept.filter((t) => t.trim()).join('\n\n')
  if (typeof content === 'string') return { content: kept[0] ?? '', spoken }
  let p = 0
  const blocks: ContentBlock[] = []
  for (const b of content) {
    if (b.type !== 'text') { blocks.push(b); continue }
    const t = kept[p++]
    if (t.trim()) blocks.push({ ...b, text: t })
  }
  return { content: blocks, spoken }
}
