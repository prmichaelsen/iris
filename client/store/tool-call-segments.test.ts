/**
 * Tests for T1 tool-call segment handling in the conversation store.
 *
 * Regression coverage for three symptoms reported 2026-12-10:
 *   1. Badge rendered late — badge-loading must appear before tool resolves.
 *   2. Text runs together — pre-tool and post-tool text must be separate
 *      segments; the badge sits between them.
 *   3. Segment order — appendDelta after a badge creates a new text segment,
 *      not appended to the pre-badge text.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { useConversationStore } from './conversation'

// Reset store to baseline before each test so tests are isolated.
function resetStore() {
  useConversationStore.setState({
    turns: [],
    liveTurn: null,
    pendingWidgets: [],
    widgetInjectedCount: 0,
    machineState: { status: 'Connecting' },
    speakerName: 'Iris',
    speakerId: '',
    activeExercise: null,
    atBottom: true,
  })
}

describe('tool-call segment handling', () => {
  beforeEach(resetStore)

  it('addBadgeLoading inserts a badge-loading segment after pre-tool text', () => {
    const s = useConversationStore.getState()
    // Model streams pre-tool text.
    s.appendDelta('Let me start a quiz for you!')
    expect(useConversationStore.getState().liveTurn?.segments).toHaveLength(1)
    expect(useConversationStore.getState().liveTurn?.segments[0].type).toBe('text')

    // Server sends tool_start before TTS ends — badge-loading appears immediately.
    s.addBadgeLoading('Quiz', 'list-checks')
    const segs = useConversationStore.getState().liveTurn?.segments ?? []
    expect(segs).toHaveLength(2)
    expect(segs[1].type).toBe('badge-loading')
    // Pre-tool text is preserved unchanged.
    expect(segs[0]).toEqual({ type: 'text', text: 'Let me start a quiz for you!' })
  })

  it('addBadgeLoading is a no-op when liveTurn is null', () => {
    // No text has streamed yet — liveTurn is null.
    const s = useConversationStore.getState()
    expect(s.liveTurn).toBeNull()
    s.addBadgeLoading('Quiz', 'list-checks')
    // Store unchanged.
    expect(useConversationStore.getState().liveTurn).toBeNull()
  })

  it('resolveBadge replaces the badge-loading with the final badge', () => {
    const s = useConversationStore.getState()
    s.appendDelta('Let me start a quiz!')
    s.addBadgeLoading('Quiz', 'list-checks')
    // Tool completes → badge resolved.
    s.resolveBadge('Quiz started', 'success', 'play-circle')
    const segs = useConversationStore.getState().liveTurn?.segments ?? []
    expect(segs).toHaveLength(2)
    expect(segs[1].type).toBe('badge')
    expect(segs[1]).toMatchObject({ type: 'badge', label: 'Quiz started', status: 'success' })
  })

  it('post-tool text appended via appendDelta starts a NEW segment after the badge', () => {
    const s = useConversationStore.getState()
    // Iteration 1: pre-tool text.
    s.appendDelta('Okay, ')
    s.appendDelta('quiz time!')
    // tool_start → badge-loading.
    s.addBadgeLoading('Quiz', 'list-checks')
    // tool_badge → final badge.
    s.resolveBadge('Quiz started', 'success', 'play-circle')
    // Iteration 2: post-tool text streams.
    s.appendDelta('Here ')
    s.appendDelta("is your first question!")
    const segs = useConversationStore.getState().liveTurn?.segments ?? []
    // Expect exactly three segments: pre-text, badge, post-text.
    expect(segs).toHaveLength(3)
    expect(segs[0]).toEqual({ type: 'text', text: 'Okay, quiz time!' })
    expect(segs[1]).toMatchObject({ type: 'badge', label: 'Quiz started', status: 'success' })
    // Post-tool text is a separate segment — NOT concatenated into the pre-tool segment.
    expect(segs[2]).toEqual({ type: 'text', text: 'Here is your first question!' })
  })

  it('pre-tool and post-tool text are in separate segment entries (not merged)', () => {
    const s = useConversationStore.getState()
    s.appendDelta('Pre-tool text.')
    s.addBadgeLoading('Quiz', 'list-checks')
    s.resolveBadge('Quiz', 'success', 'list-checks')
    s.appendDelta('Post-tool text.')
    const segs = useConversationStore.getState().liveTurn?.segments ?? []
    const textSegs = segs.filter((seg) => seg.type === 'text')
    // Two distinct text segments.
    expect(textSegs).toHaveLength(2)
    // The first text does NOT contain the post-tool content.
    expect(textSegs[0]).toEqual({ type: 'text', text: 'Pre-tool text.' })
    expect(textSegs[1]).toEqual({ type: 'text', text: 'Post-tool text.' })
  })

  it('badge-loading appears before tool resolves (badge-loading while quiz is pending)', () => {
    const s = useConversationStore.getState()
    // Simulate state at the moment tool_start fires (TTS still playing).
    s.appendDelta('Quiz coming up!')
    s.addBadgeLoading('Quiz', 'list-checks')

    // At this point, tool has NOT yet resolved (no resolveBadge called).
    // The badge-loading segment must already be present in the live turn.
    const segs = useConversationStore.getState().liveTurn?.segments ?? []
    const loadingBadge = segs.find((seg) => seg.type === 'badge-loading')
    expect(loadingBadge).toBeDefined()
    expect(loadingBadge).toMatchObject({ type: 'badge-loading', label: 'Quiz' })
    // No final badge yet.
    const finalBadge = segs.find((seg) => seg.type === 'badge')
    expect(finalBadge).toBeUndefined()
  })
})
