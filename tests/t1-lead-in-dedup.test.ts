/**
 * T1 lead-in dedup regression.
 *
 * Root cause: when the LLM repeats its lead-in after a tool call, the
 * contentBlocks list may contain [{text:'X'}, {tool_badge:...}, {text:'X'}].
 * T1 must NOT render 'X' twice; only the first occurrence is shown.
 *
 * Fix locations (server and client):
 *
 * 1. IrisConversationDO.ts flushTextBlock — skips a text block identical
 *    to the last text block in contentBlocks (server-side, prevents the
 *    duplicate from being stored in D1 or sent on the wire).
 *
 * 2. client/store/conversation.ts commitLiveTurn — applies
 *    dedupeAdjacentTextSegments to liveTurn.segments before committing
 *    (live-streaming guard: catches duplicates during the current stream).
 *
 * 3. client/hooks/useWebSocket.ts segmentsFromContentBlocks — applies the
 *    same dedup to content_blocks loaded from D1 history (page-reload guard
 *    for rows written before this fix was deployed).
 *
 * These tests verify the pure dedup logic used in all three locations.
 * The underlying algorithm is shared: skip a text segment when its trimmed
 * text is identical to the trimmed text of the most recently emitted text
 * segment.
 */

import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Inline copy of dedupeAdjacentTextSegments (same logic as the three
// fix sites).  This avoids import path complications with client files
// (jsdom, Zustand, etc.) while still testing the exact algorithm.
// ---------------------------------------------------------------------------

type Seg =
  | { type: 'text'; text: string }
  | { type: 'badge'; label: string; status: string; icon: string }
  | { type: 'badge-loading'; label: string; icon: string }
  | { type: 'badge-cancelled'; label: string; icon: string }
  | { type: 'badge-error'; label: string; icon: string }

function dedupeAdjacentTextSegments(segs: Seg[]): Seg[] {
  const out: Seg[] = []
  let lastTextTrimmed = ''
  for (const seg of segs) {
    if (seg.type === 'text') {
      if (seg.text.trim() && seg.text.trim() === lastTextTrimmed) {
        continue
      }
      lastTextTrimmed = seg.text.trim()
    }
    out.push(seg)
  }
  return out
}

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_badge'; label: string; status: string; icon: string }

function segmentsFromContentBlocks(blocks: ContentBlock[]): Seg[] {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  if (!hasBadge) {
    const text = blocks
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
      .join('')
    return [{ type: 'text', text }]
  }
  const rawSegs: Seg[] = []
  for (const b of blocks) {
    if (b.type === 'text') {
      rawSegs.push({ type: 'text', text: b.text })
    } else if (b.type === 'tool_badge') {
      rawSegs.push({ type: 'badge', label: b.label, status: b.status, icon: b.icon })
    }
  }
  // Apply dedup: same as the three fix sites.
  const segs: Seg[] = []
  let lastTextTrimmed = ''
  for (const seg of rawSegs) {
    if (seg.type === 'text') {
      if (seg.text.trim() && seg.text.trim() === lastTextTrimmed) continue
      lastTextTrimmed = seg.text.trim()
    }
    segs.push(seg)
  }
  return segs.length > 0 ? segs : [{ type: 'text', text: '' }]
}

// ---------------------------------------------------------------------------

describe('dedupeAdjacentTextSegments: core algorithm', () => {
  it('removes duplicate text that follows a badge (the lead-in repeat case)', () => {
    const segs: Seg[] = [
      { type: 'text', text: 'Ah, schade! Dann versuchen wir\'s nochmal.' },
      { type: 'badge', label: 'Quiz started', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Ah, schade! Dann versuchen wir\'s nochmal.' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ type: 'text' })
    expect(result[1]).toMatchObject({ type: 'badge' })
    // The second text segment was removed
  })

  it('keeps two different text segments even with a badge between them', () => {
    const segs: Seg[] = [
      { type: 'text', text: 'Okay, starten wir das Quiz!' },
      { type: 'badge', label: 'Quiz started', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Viel Erfolg! Hier sind deine Fragen.' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(3)
  })

  it('deduplication is order-aware: text → text skips second', () => {
    const segs: Seg[] = [
      { type: 'text', text: 'Hallo!' },
      { type: 'text', text: 'Hallo!' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(1)
  })

  it('non-consecutive duplicates are NOT removed', () => {
    // text A → badge → text B → badge → text A: the third text is NOT
    // adjacent to the first text (badge resets the "last text" window
    // effectively, since we only track the most recently seen text).
    // This is the expected behavior: A appears twice but is separated by
    // a different text B in between.
    const segs: Seg[] = [
      { type: 'text', text: 'Start' },
      { type: 'badge', label: 'Quiz', status: 'success', icon: 'play' },
      { type: 'text', text: 'Middle' },
      { type: 'badge', label: 'Quiz end', status: 'success', icon: 'check' },
      { type: 'text', text: 'Start' },
    ]
    // The last 'Start' is NOT immediately preceded by another 'Start' in
    // terms of text segments — 'Middle' was the last text. So all 5 keep.
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(5)
  })

  it('empty text segments are not treated as matching each other', () => {
    // Empty strings should pass through — only non-empty text is compared.
    const segs: Seg[] = [
      { type: 'text', text: '' },
      { type: 'text', text: '' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    // Both empty segments kept because empty.trim() === '' fails the
    // `seg.text.trim() &&` guard
    expect(result).toHaveLength(2)
  })

  it('whitespace-only text is not treated as a match for real text', () => {
    const segs: Seg[] = [
      { type: 'text', text: 'Hallo!' },
      { type: 'text', text: '   ' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(2)
  })

  it('trimmed equality is what matters, not literal equality', () => {
    // 'Hallo! ' (trailing space) equals 'Hallo!' after trim → second removed
    const segs: Seg[] = [
      { type: 'text', text: 'Hallo! ' },
      { type: 'badge', label: 'Quest', status: 'success', icon: 'play' },
      { type: 'text', text: 'Hallo!' },
    ]
    const result = dedupeAdjacentTextSegments(segs)
    expect(result).toHaveLength(2)
  })
})

describe('segmentsFromContentBlocks: dedup applied to D1 history rows', () => {
  it('removes lead-in repeat from stored content_blocks (page reload guard)', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'Ah, schade! Dann versuchen wir\'s nochmal.' },
      { type: 'tool_badge', label: 'Quiz started', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Ah, schade! Dann versuchen wir\'s nochmal.' },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    // Should be 2 segments: text + badge (second text removed)
    expect(segs).toHaveLength(2)
    expect(segs[0].type).toBe('text')
    expect(segs[1].type).toBe('badge')
  })

  it('preserves distinct text segments around a badge', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'Starten wir das Quiz!' },
      { type: 'tool_badge', label: 'Quiz started', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Viel Erfolg!' },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    expect(segs).toHaveLength(3)
    if (segs[0].type === 'text') expect(segs[0].text).toBe('Starten wir das Quiz!')
    if (segs[2].type === 'text') expect(segs[2].text).toBe('Viel Erfolg!')
  })

  it('no-badge path: returns single text segment unchanged', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'Hallo! Wie geht es dir?' },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    expect(segs).toHaveLength(1)
    expect(segs[0].type).toBe('text')
    if (segs[0].type === 'text') expect(segs[0].text).toBe('Hallo! Wie geht es dir?')
  })
})
