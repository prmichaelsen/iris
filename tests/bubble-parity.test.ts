/**
 * Bubble parity regression: streamed quest-start turn vs same turn
 * loaded from history must produce identical Turn structure.
 *
 * Bug reproduced 2026-12-03: when Iris calls quests:activate with no
 * spoken text, the streaming character_state flush checked only
 * `partialRef.current.trim()` — missing that badges were pending in
 * `partialSegmentsRef`. The badges leaked into Karl's bubble live, but
 * showed correctly under Iris's bubble on reload (since D1 stored them
 * correctly). Fix: check `partialSegmentsRef.current.length > 0` as an
 * additional flush trigger.
 *
 * These tests cover:
 * 1. Streaming flush logic (character_state handler)
 * 2. History parsing (segmentsFromContentBlocks)
 * 3. Parity: both paths produce identical Turn.segments for a quest-start
 *    turn where Iris spoke no text before switching to Karl.
 * 4. Bug regression: the OLD flush logic (text-only check) would have
 *    silently dropped the Iris badges entirely.
 */

import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Shared types (mirror client/App.tsx)
// ---------------------------------------------------------------------------

type TurnSegment =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; label: string; status: 'success' | 'error'; icon: string }

interface TurnShape {
  text: string
  segments: TurnSegment[] | undefined
}

// ---------------------------------------------------------------------------
// History path: segmentsFromContentBlocks
// (same function as in worker/index.ts and used in App.tsx history handler)
// ---------------------------------------------------------------------------

type ContentBlock = {
  type: string
  text?: string
  label?: string
  status?: string
  icon?: string
}

function segmentsFromContentBlocks(blocks: ContentBlock[]): TurnSegment[] | undefined {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  if (!hasBadge) return undefined
  const segs: TurnSegment[] = []
  for (const b of blocks) {
    if (b.type === 'text' && typeof b.text === 'string') {
      segs.push({ kind: 'text', text: b.text })
    } else if (b.type === 'tool_badge') {
      segs.push({
        kind: 'badge',
        label: b.label ?? '',
        status: (b.status ?? 'success') as 'success' | 'error',
        icon: b.icon ?? '',
      })
    }
  }
  return segs.length > 0 ? segs : undefined
}

function extractTextFromBlocks(blocks: ContentBlock[]): string {
  const text = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('')
  return text
}

function historyTurn(blocks: ContentBlock[]): TurnShape {
  return {
    text: extractTextFromBlocks(blocks),
    segments: segmentsFromContentBlocks(blocks),
  }
}

// ---------------------------------------------------------------------------
// Streaming path: simulates App.tsx character_state handler
//
// App.tsx state before character_state fires:
//   partialRef.current       = accumulated response text (may be empty)
//   partialSegmentsRef.current = accumulated TurnSegments (badges so far)
//
// FIXED flush logic (what ships):
//   const hasPendingContent =
//     partialRef.current.trim() !== '' || partialSegmentsRef.current.length > 0
//
// BROKEN flush logic (what produced the bug):
//   const hasPendingContent = partialRef.current.trim() !== ''
// ---------------------------------------------------------------------------

function simulateCharacterStateFlush_FIXED(
  partialText: string,
  partialSegments: TurnSegment[]
): TurnShape | null {
  const hasPendingContent = partialText.trim() !== '' || partialSegments.length > 0
  if (!hasPendingContent) return null
  const hasBadges = partialSegments.some((s) => s.kind === 'badge')
  return {
    text: partialText,
    segments: hasBadges ? [...partialSegments] : undefined,
  }
}

function simulateCharacterStateFlush_BROKEN(
  partialText: string,
  partialSegments: TurnSegment[]
): TurnShape | null {
  // Old code: checked only text, ignored pending segments
  const hasPendingContent = partialText.trim() !== ''
  if (!hasPendingContent) return null
  const hasBadges = partialSegments.some((s) => s.kind === 'badge')
  return {
    text: partialText,
    segments: hasBadges ? [...partialSegments] : undefined,
  }
}

// ---------------------------------------------------------------------------
// Fixtures: quest-start scenario
// Iris calls quests:activate and quests:start, then speaks nothing.
// character_state fires → Karl takes over.
// ---------------------------------------------------------------------------

const QUEST_START_BADGES: TurnSegment[] = [
  { kind: 'badge', label: 'Quest started: Karl der Bäcker', status: 'success', icon: 'play-circle' },
]

const QUEST_START_D1_BLOCKS: ContentBlock[] = [
  { type: 'tool_badge', label: 'Quest started: Karl der Bäcker', status: 'success', icon: 'play-circle' },
]

// Mixed scenario: Iris speaks, then badge, then Karl takes over
const MIXED_D1_BLOCKS: ContentBlock[] = [
  { type: 'text', text: 'Okay, ich hole Karl.' },
  { type: 'tool_badge', label: 'Quest started: Karl der Bäcker', status: 'success', icon: 'play-circle' },
]

const MIXED_PARTIAL_TEXT = 'Okay, ich hole Karl.'
const MIXED_PARTIAL_SEGS: TurnSegment[] = [
  { kind: 'text', text: 'Okay, ich hole Karl.' },
  { kind: 'badge', label: 'Quest started: Karl der Bäcker', status: 'success', icon: 'play-circle' },
]

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('segmentsFromContentBlocks: history parsing', () => {
  it('badge-only blocks: produces a single badge segment, no text', () => {
    const turn = historyTurn(QUEST_START_D1_BLOCKS)
    expect(turn.text).toBe('')
    expect(turn.segments).toBeDefined()
    expect(turn.segments).toHaveLength(1)
    expect(turn.segments![0]).toEqual({
      kind: 'badge',
      label: 'Quest started: Karl der Bäcker',
      status: 'success',
      icon: 'play-circle',
    })
  })

  it('mixed text+badge: produces text segment followed by badge segment', () => {
    const turn = historyTurn(MIXED_D1_BLOCKS)
    expect(turn.text).toBe('Okay, ich hole Karl.')
    expect(turn.segments).toHaveLength(2)
    expect(turn.segments![0]).toEqual({ kind: 'text', text: 'Okay, ich hole Karl.' })
    expect(turn.segments![1].kind).toBe('badge')
  })
})

describe('character_state flush: streaming path (FIXED logic)', () => {
  it('badge-only: flushes Iris turn even when partialText is empty', () => {
    const flushed = simulateCharacterStateFlush_FIXED('', QUEST_START_BADGES)
    expect(flushed).not.toBeNull()
    expect(flushed!.text).toBe('')
    expect(flushed!.segments).toHaveLength(1)
    expect(flushed!.segments![0].kind).toBe('badge')
  })

  it('no-op when both partialText and partialSegments are empty', () => {
    const flushed = simulateCharacterStateFlush_FIXED('', [])
    expect(flushed).toBeNull()
  })

  it('mixed text+badge: flushes both text and badge', () => {
    const flushed = simulateCharacterStateFlush_FIXED(MIXED_PARTIAL_TEXT, MIXED_PARTIAL_SEGS)
    expect(flushed).not.toBeNull()
    expect(flushed!.text).toBe('Okay, ich hole Karl.')
    expect(flushed!.segments).toHaveLength(2)
  })
})

describe('character_state flush: streaming path (BROKEN logic — regression guard)', () => {
  it('bug: badge-only → returns null (Iris badges silently dropped)', () => {
    const flushed = simulateCharacterStateFlush_BROKEN('', QUEST_START_BADGES)
    // This should be null — the broken code skips the flush entirely
    expect(flushed).toBeNull()
  })

  it('bug: Karl receives badges as if they were his own', () => {
    // Old code: flushed nothing for Iris, so badges stayed in partialSegments
    // and would be attached to Karl's turn instead.
    // We verify the broken path produces null (the ABSENCE of Iris's flush
    // is the bug — Karl then gets the badges from the stale ref).
    const irisFlushed = simulateCharacterStateFlush_BROKEN('', QUEST_START_BADGES)
    expect(irisFlushed).toBeNull() // Iris flush skipped — badges stay pending

    // Karl's first text arrives; the pending badges would be attached to him.
    // Here we just assert that the broken path fails; the fix passes instead.
    const fixedFlush = simulateCharacterStateFlush_FIXED('', QUEST_START_BADGES)
    expect(fixedFlush).not.toBeNull() // Fixed: Iris gets her badges
  })
})

describe('PARITY: streamed turn equals history-loaded turn', () => {
  it('quest-start badge-only turn: streaming flush === history segments', () => {
    const streamedTurn = simulateCharacterStateFlush_FIXED('', QUEST_START_BADGES)!
    const histTurn = historyTurn(QUEST_START_D1_BLOCKS)

    expect(streamedTurn.text).toBe(histTurn.text)
    expect(streamedTurn.segments).toEqual(histTurn.segments)
  })

  it('mixed text+badge turn: streaming flush === history segments', () => {
    const streamedTurn = simulateCharacterStateFlush_FIXED(MIXED_PARTIAL_TEXT, MIXED_PARTIAL_SEGS)!
    const histTurn = historyTurn(MIXED_D1_BLOCKS)

    expect(streamedTurn.text).toBe(histTurn.text)
    expect(streamedTurn.segments).toEqual(histTurn.segments)
  })

  it('plain text turn (no badges): segments are undefined on both paths', () => {
    const textOnly: TurnSegment[] = [{ kind: 'text', text: 'Hallo, wie geht es dir?' }]
    const plainBlocks: ContentBlock[] = [{ type: 'text', text: 'Hallo, wie geht es dir?' }]

    const streamedTurn = simulateCharacterStateFlush_FIXED('Hallo, wie geht es dir?', textOnly)!
    const histTurn = historyTurn(plainBlocks)

    // Both paths: segments undefined for plain-text turns
    expect(streamedTurn.segments).toBeUndefined()
    expect(histTurn.segments).toBeUndefined()
    expect(streamedTurn.text).toBe(histTurn.text)
  })
})
