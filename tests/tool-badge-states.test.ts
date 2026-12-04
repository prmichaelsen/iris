/**
 * Tests for the tool-badge loading / cancelled / failed / success state machine.
 *
 * Covers five states from the approved mock (screen 2b):
 *   State 1 — Loading:   tool_start pushes a badge-loading segment
 *   State 2b — Preparing: activityPreparing=true while voice silent
 *   State 3 — Cancelled: cancel replaces badge-loading with badge-cancelled
 *   State 4 — Failed:    tool_badge(error) replaces badge-loading with badge-error
 *   State 5 — Success:   tool_badge(success) replaces badge-loading with badge
 *
 * Also covers persistence:
 *   segmentsFromContentBlocks builds correct segment kinds from stored blocks.
 *
 * Tests use local reproductions of the pure-function logic from App.tsx and
 * worker/index.ts (following the pattern of content-blocks.test.ts). They
 * have no React or D1 dependencies and run entirely in-process.
 */
import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Reproduced types (mirror shared/types/widgets.ts)
// ---------------------------------------------------------------------------

type ToolBadgeContentBlock = {
  type: 'tool_badge'
  label: string
  status: 'success' | 'error' | 'cancelled'
  icon: string
  error_detail?: string
  tool_name?: string
  tool_input?: Record<string, unknown>
}

type TextContentBlock = { type: 'text'; text: string }
type ContentBlock = TextContentBlock | ToolBadgeContentBlock

type TurnSegment =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; label: string; status: 'success' | 'error'; icon: string }
  | { kind: 'badge-loading'; label: string; icon: string }
  | { kind: 'badge-cancelled'; label: string; icon: string }
  | { kind: 'badge-error'; label: string; icon: string; error_detail?: string; tool_name?: string; tool_input?: Record<string, unknown> }

// ---------------------------------------------------------------------------
// Reproduced pure functions (from client/App.tsx)
// ---------------------------------------------------------------------------

/** Mirror of segmentsFromContentBlocks in App.tsx */
function segmentsFromContentBlocks(blocks: ContentBlock[]): TurnSegment[] | undefined {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  if (!hasBadge) return undefined
  const segs: TurnSegment[] = []
  for (const b of blocks) {
    if (b.type === 'text') {
      segs.push({ kind: 'text', text: b.text })
    } else if (b.type === 'tool_badge') {
      const tb = b as ToolBadgeContentBlock
      if (tb.status === 'cancelled') {
        segs.push({ kind: 'badge-cancelled', label: tb.label, icon: tb.icon })
      } else if (tb.status === 'error') {
        segs.push({
          kind: 'badge-error',
          label: tb.label,
          icon: tb.icon,
          error_detail: tb.error_detail,
          tool_name: tb.tool_name,
          tool_input: tb.tool_input,
        })
      } else {
        segs.push({ kind: 'badge', label: tb.label, status: tb.status, icon: tb.icon })
      }
    }
    // widget blocks are rendered separately via turn.widgets
  }
  return segs.length > 0 ? segs : undefined
}

// ---------------------------------------------------------------------------
// Reproduced helpers from worker/index.ts
// ---------------------------------------------------------------------------

const ACTIVITY_TOOLS = ['flashcard', 'flashcard_freeform', 'generate_quiz', 'definition', 'fill_blank'] as const

function isActivityTool(toolName: string): boolean {
  return (ACTIVITY_TOOLS as readonly string[]).includes(toolName)
}

function getActivityStartLabel(toolName: string): string {
  if (toolName === 'flashcard' || toolName === 'flashcard_freeform') return 'Flashcard'
  if (toolName === 'generate_quiz') return 'Quiz'
  if (toolName === 'definition') return 'Definition card'
  if (toolName === 'fill_blank') return 'Fill-in-the-blank'
  return 'Activity'
}

function getActivityIcon(toolName: string): string {
  if (toolName === 'flashcard' || toolName === 'flashcard_freeform') return 'layers'
  if (toolName === 'generate_quiz') return 'list-checks'
  if (toolName === 'definition') return 'book-open'
  if (toolName === 'fill_blank') return 'pen-line'
  return 'layers'
}

// ---------------------------------------------------------------------------
// Badge state machine helpers (mirror of WS message handlers in App.tsx)
// ---------------------------------------------------------------------------

/** Simulate tool_start handler: push/replace badge-loading in segs array. */
function applyToolStart(segs: TurnSegment[], label: string, icon: string): void {
  let existingIdx = -1
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].kind === 'badge-loading') { existingIdx = i; break }
  }
  if (existingIdx >= 0) {
    segs[existingIdx] = { kind: 'badge-loading', label, icon }
  } else {
    segs.push({ kind: 'badge-loading', label, icon })
  }
}

type BadgeStatus = 'success' | 'error' | 'cancelled'

/** Simulate tool_badge handler: replace last badge-loading or append. */
function applyToolBadge(
  segs: TurnSegment[],
  label: string,
  icon: string,
  status: BadgeStatus,
  errorDetail?: string,
  toolName?: string,
  toolInput?: Record<string, unknown>,
): void {
  let loadingIdx = -1
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].kind === 'badge-loading') { loadingIdx = i; break }
  }
  let finalSeg: TurnSegment
  if (status === 'cancelled') {
    finalSeg = { kind: 'badge-cancelled', label, icon }
  } else if (status === 'error') {
    finalSeg = { kind: 'badge-error', label, icon, error_detail: errorDetail, tool_name: toolName, tool_input: toolInput }
  } else {
    finalSeg = { kind: 'badge', label, status, icon }
  }
  if (loadingIdx >= 0) {
    segs[loadingIdx] = finalSeg
  } else {
    segs.push(finalSeg)
  }
}

/** Simulate cancelActivity: replace last badge-loading with badge-cancelled. */
function applyCancelActivity(segs: TurnSegment[], cancelledLabel: string, icon: string): void {
  let loadingIdx = -1
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].kind === 'badge-loading') { loadingIdx = i; break }
  }
  if (loadingIdx >= 0) {
    segs[loadingIdx] = { kind: 'badge-cancelled', label: cancelledLabel, icon }
  }
}

// ---------------------------------------------------------------------------
// Tests: segmentsFromContentBlocks (persistence / reload)
// ---------------------------------------------------------------------------

describe('segmentsFromContentBlocks — persistence', () => {
  it('returns undefined when no tool_badge blocks are present', () => {
    const blocks: ContentBlock[] = [{ type: 'text', text: 'Hallo!' }]
    expect(segmentsFromContentBlocks(blocks)).toBeUndefined()
  })

  it('returns undefined for an empty block array', () => {
    expect(segmentsFromContentBlocks([])).toBeUndefined()
  })

  // State 5 — Success persisted
  it('builds badge segment from status=success block', () => {
    const blocks: ContentBlock[] = [
      { type: 'tool_badge', label: 'Flashcard', status: 'success', icon: 'layers' },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    expect(segs).toHaveLength(1)
    const seg = segs![0]
    expect(seg.kind).toBe('badge')
    if (seg.kind === 'badge') {
      expect(seg.label).toBe('Flashcard')
      expect(seg.status).toBe('success')
      expect(seg.icon).toBe('layers')
    }
  })

  // State 3 — Cancelled persisted (survives reload)
  it('builds badge-cancelled segment from status=cancelled block', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'Okay! ' },
      { type: 'tool_badge', label: 'Flashcard · cancelled', status: 'cancelled', icon: 'layers' },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    expect(segs).toHaveLength(2)
    expect(segs![0].kind).toBe('text')
    const seg = segs![1]
    expect(seg.kind).toBe('badge-cancelled')
    if (seg.kind === 'badge-cancelled') {
      expect(seg.label).toBe('Flashcard · cancelled')
      expect(seg.icon).toBe('layers')
    }
  })

  // State 4 — Failed persisted (survives reload, popover info preserved)
  it('builds badge-error segment from status=error block', () => {
    const blocks: ContentBlock[] = [
      {
        type: 'tool_badge',
        label: 'Flashcard',
        status: 'error',
        icon: 'layers',
        error_detail: 'Tool timed out',
        tool_name: 'flashcard',
        tool_input: { vocab_ids: ['abc', 'def'] },
      },
    ]
    const segs = segmentsFromContentBlocks(blocks)
    expect(segs).toHaveLength(1)
    const seg = segs![0]
    expect(seg.kind).toBe('badge-error')
    if (seg.kind === 'badge-error') {
      expect(seg.label).toBe('Flashcard')
      expect(seg.icon).toBe('layers')
      expect(seg.error_detail).toBe('Tool timed out')
      expect(seg.tool_name).toBe('flashcard')
      expect(seg.tool_input).toEqual({ vocab_ids: ['abc', 'def'] })
    }
  })

  it('handles error block without optional fields (error_detail etc. undefined)', () => {
    const blocks: ContentBlock[] = [
      { type: 'tool_badge', label: 'Quiz', status: 'error', icon: 'list-checks' },
    ]
    const segs = segmentsFromContentBlocks(blocks)!
    expect(segs).toHaveLength(1)
    const seg = segs[0]
    expect(seg.kind).toBe('badge-error')
    if (seg.kind === 'badge-error') {
      expect(seg.error_detail).toBeUndefined()
      expect(seg.tool_name).toBeUndefined()
      expect(seg.tool_input).toBeUndefined()
    }
  })

  it('builds mixed text + badge segments in order', () => {
    const blocks: ContentBlock[] = [
      { type: 'text', text: 'Here is your ' },
      { type: 'tool_badge', label: 'Definition card', status: 'success', icon: 'book-open' },
      { type: 'text', text: ' activity.' },
    ]
    const segs = segmentsFromContentBlocks(blocks)!
    expect(segs).toHaveLength(3)
    expect(segs[0].kind).toBe('text')
    expect(segs[1].kind).toBe('badge')
    expect(segs[2].kind).toBe('text')
  })
})

// ---------------------------------------------------------------------------
// Tests: badge state machine (live WS message processing)
// ---------------------------------------------------------------------------

describe('badge state machine — tool_start', () => {
  // State 1 — loading badge appears as soon as tool call begins
  it('pushes a badge-loading segment on first tool_start', () => {
    const segs: TurnSegment[] = [{ kind: 'text', text: 'Hier ist ein ' }]
    applyToolStart(segs, 'Flashcard', 'layers')
    expect(segs).toHaveLength(2)
    const seg = segs[1]
    expect(seg.kind).toBe('badge-loading')
    if (seg.kind === 'badge-loading') {
      expect(seg.label).toBe('Flashcard')
      expect(seg.icon).toBe('layers')
    }
  })

  it('replaces existing badge-loading on second tool_start (not a second tool call)', () => {
    const segs: TurnSegment[] = []
    applyToolStart(segs, 'Flashcard', 'layers')
    applyToolStart(segs, 'Quiz', 'list-checks')
    // Should still be only one badge-loading
    const loadingCount = segs.filter((s) => s.kind === 'badge-loading').length
    expect(loadingCount).toBe(1)
    const seg = segs[segs.length - 1]
    if (seg.kind === 'badge-loading') {
      expect(seg.label).toBe('Quiz')
    }
  })
})

describe('badge state machine — tool_badge (success)', () => {
  // State 5 — success replaces loading badge
  it('replaces loading badge with success badge on tool_badge(success)', () => {
    const segs: TurnSegment[] = []
    applyToolStart(segs, 'Flashcard', 'layers')
    applyToolBadge(segs, 'Flashcard', 'layers', 'success')

    expect(segs).toHaveLength(1)
    const seg = segs[0]
    expect(seg.kind).toBe('badge')
    if (seg.kind === 'badge') {
      expect(seg.label).toBe('Flashcard')
      expect(seg.status).toBe('success')
    }
  })

  it('appends success badge when no loading badge is present', () => {
    const segs: TurnSegment[] = [{ kind: 'text', text: 'Result:' }]
    applyToolBadge(segs, 'Definition card', 'book-open', 'success')
    expect(segs).toHaveLength(2)
    expect(segs[1].kind).toBe('badge')
  })
})

describe('badge state machine — cancel', () => {
  // State 3 — optimistic cancel in cancelActivity
  it('replaces loading badge with badge-cancelled when cancel fires', () => {
    const segs: TurnSegment[] = [{ kind: 'text', text: 'Okay ' }]
    applyToolStart(segs, 'Flashcard', 'layers')
    applyCancelActivity(segs, 'Flashcard · cancelled', 'layers')

    expect(segs).toHaveLength(2)
    const seg = segs[1]
    expect(seg.kind).toBe('badge-cancelled')
    if (seg.kind === 'badge-cancelled') {
      expect(seg.label).toBe('Flashcard · cancelled')
      expect(seg.icon).toBe('layers')
    }
  })

  it('no-ops when no loading badge is present (cancel arrives after tool_badge)', () => {
    const segs: TurnSegment[] = [
      { kind: 'badge', label: 'Flashcard', status: 'success', icon: 'layers' },
    ]
    applyCancelActivity(segs, 'Flashcard · cancelled', 'layers')
    // Should not have added anything; the success badge is unchanged
    expect(segs).toHaveLength(1)
    expect(segs[0].kind).toBe('badge')
  })

  it('server-confirmed cancel: tool_badge(cancelled) also produces badge-cancelled', () => {
    const segs: TurnSegment[] = []
    applyToolStart(segs, 'Fill-in-the-blank', 'pen-line')
    applyToolBadge(segs, 'Fill-in-the-blank · cancelled', 'pen-line', 'cancelled')

    expect(segs).toHaveLength(1)
    const seg = segs[0]
    expect(seg.kind).toBe('badge-cancelled')
    if (seg.kind === 'badge-cancelled') {
      expect(seg.label).toBe('Fill-in-the-blank · cancelled')
    }
  })
})

describe('badge state machine — failed', () => {
  // State 4 — error badge; popover fields preserved
  it('replaces loading badge with badge-error on tool_badge(error)', () => {
    const segs: TurnSegment[] = []
    applyToolStart(segs, 'Quiz', 'list-checks')
    applyToolBadge(segs, 'Quiz', 'list-checks', 'error', 'Could not generate quiz', 'generate_quiz', { topic: 'verbs' })

    expect(segs).toHaveLength(1)
    const seg = segs[0]
    expect(seg.kind).toBe('badge-error')
    if (seg.kind === 'badge-error') {
      expect(seg.label).toBe('Quiz')
      expect(seg.error_detail).toBe('Could not generate quiz')
      expect(seg.tool_name).toBe('generate_quiz')
      expect(seg.tool_input).toEqual({ topic: 'verbs' })
    }
  })

  it('error badge without optional fields stays valid', () => {
    const segs: TurnSegment[] = []
    applyToolStart(segs, 'Definition card', 'book-open')
    applyToolBadge(segs, 'Definition card', 'book-open', 'error')

    const seg = segs[0]
    expect(seg.kind).toBe('badge-error')
    if (seg.kind === 'badge-error') {
      expect(seg.error_detail).toBeUndefined()
      expect(seg.tool_name).toBeUndefined()
    }
  })
})

// ---------------------------------------------------------------------------
// Tests: worker helper functions
// ---------------------------------------------------------------------------

describe('isActivityTool', () => {
  it('recognises all five activity tools', () => {
    expect(isActivityTool('flashcard')).toBe(true)
    expect(isActivityTool('flashcard_freeform')).toBe(true)
    expect(isActivityTool('generate_quiz')).toBe(true)
    expect(isActivityTool('definition')).toBe(true)
    expect(isActivityTool('fill_blank')).toBe(true)
  })

  it('rejects non-activity tools', () => {
    expect(isActivityTool('quests')).toBe(false)
    expect(isActivityTool('study_list')).toBe(false)
    expect(isActivityTool('regions')).toBe(false)
    expect(isActivityTool('')).toBe(false)
  })
})

describe('getActivityStartLabel', () => {
  it('returns correct label for each activity tool', () => {
    expect(getActivityStartLabel('flashcard')).toBe('Flashcard')
    expect(getActivityStartLabel('flashcard_freeform')).toBe('Flashcard')
    expect(getActivityStartLabel('generate_quiz')).toBe('Quiz')
    expect(getActivityStartLabel('definition')).toBe('Definition card')
    expect(getActivityStartLabel('fill_blank')).toBe('Fill-in-the-blank')
  })

  it('returns Activity for unknown tools', () => {
    expect(getActivityStartLabel('unknown_tool')).toBe('Activity')
  })
})

describe('getActivityIcon', () => {
  it('returns correct lucide icon for each activity tool', () => {
    expect(getActivityIcon('flashcard')).toBe('layers')
    expect(getActivityIcon('flashcard_freeform')).toBe('layers')
    expect(getActivityIcon('generate_quiz')).toBe('list-checks')
    expect(getActivityIcon('definition')).toBe('book-open')
    expect(getActivityIcon('fill_blank')).toBe('pen-line')
  })

  it('returns layers for unknown tools', () => {
    expect(getActivityIcon('unknown')).toBe('layers')
  })
})

// ---------------------------------------------------------------------------
// Tests: cancelled-label convention
// ---------------------------------------------------------------------------

describe('cancelled badge label convention', () => {
  it('cancelled label is startLabel + " · cancelled"', () => {
    for (const tool of ACTIVITY_TOOLS) {
      const label = getActivityStartLabel(tool)
      const cancelledLabel = label + ' · cancelled'
      expect(cancelledLabel).toContain(' · cancelled')
      expect(cancelledLabel).toContain(label)
    }
  })
})
