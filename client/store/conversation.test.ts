/**
 * Regression tests for the Zustand conversation store.
 *
 * Tests:
 *  T1  commitTurn dedup: same user text from same role is not appended twice
 *  T2  commitTurn dedup: short (≤2 char) user text is NOT deduped
 *  T3  commitTurn dedup: same role but DIFFERENT text is always appended
 *  T4  commitTurn dedup: same text from DIFFERENT roles is always appended
 *  T5  loadHistory clears liveTurn: stale liveTurn is wiped on reconnect
 *  T6  loadHistory replaces turns array
 *
 * Root causes these cover:
 *   Duplicate user bubble (2026-12-11): `commitTurn` had no dedup guard.
 *     Race: loadHistory puts user turn into turns[], then `transcript` message
 *     fires and commitTurn appends the same turn again → two YOU bubbles.
 *
 *   Reply-shatter on reconnect (2026-12-11): `loadHistory` cleared turns[]
 *     but NOT liveTurn. After reconnect, the stale liveTurn from the previous
 *     connection was still present; new streaming chunks appended to it,
 *     concatenating text from two separate replies into one bubble.
 */

import { describe, test, expect, beforeEach } from 'vitest'
import { useConversationStore } from './conversation'
import type { TurnRecord } from '../../shared/iris-types'

// ---- Helpers ----

function makeTurn(role: 'user' | 'assistant', text: string): TurnRecord {
  return {
    id: Math.random().toString(36).slice(2),
    role,
    speakerName: role === 'user' ? 'You' : 'Iris',
    characterId: role === 'user' ? '' : 'iris',
    segments: [{ type: 'text', text }],
    widgets: [],
    status: 'complete',
    createdAt: new Date().toISOString(),
  }
}

function makeLiveTurn(text: string): TurnRecord {
  return {
    id: '',
    role: 'assistant',
    speakerName: 'Iris',
    characterId: 'iris',
    segments: [{ type: 'text', text }],
    widgets: [],
    status: 'streaming',
    createdAt: new Date().toISOString(),
  }
}

/** Reset store state before each test. */
function resetStore(): void {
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

// ---- T1: commitTurn dedup — same role, same non-trivial text ----
//
// Regression for the duplicate user bubble bug (2026-12-11).
// loadHistory puts the user turn into turns[]. The DO then broadcasts
// `transcript` → commitTurn fires with the same text. Without the guard,
// turns[] gets the same user turn twice → two YOU bubbles.

describe('T1: commitTurn dedup — same role same text', () => {
  beforeEach(resetStore)

  test('second commitTurn with identical user text is discarded', () => {
    const { commitTurn } = useConversationStore.getState()
    const turn = makeTurn('user', 'Was macht Lena heute?')
    commitTurn(turn)
    expect(useConversationStore.getState().turns).toHaveLength(1)

    // Fire again with the exact same text (simulates the transcript race).
    commitTurn(makeTurn('user', 'Was macht Lena heute?'))
    expect(useConversationStore.getState().turns).toHaveLength(1)
  })

  test('dedup also clears liveTurn (not just prevents append)', () => {
    const store = useConversationStore.getState()
    // Set a live turn to prove it gets cleared even when the new turn is deduped.
    useConversationStore.setState({ liveTurn: makeLiveTurn('partial…') })
    const turn = makeTurn('user', 'Was macht Lena heute?')
    store.commitTurn(turn)
    store.commitTurn(makeTurn('user', 'Was macht Lena heute?'))
    expect(useConversationStore.getState().liveTurn).toBeNull()
  })
})

// ---- T2: commitTurn dedup — short text is NOT deduped ----
//
// The guard only fires for non-trivial text (> 2 chars). Short tokens like
// "Ja", "OK", or "?" are always appended even if repeated, because they
// are common enough to send twice intentionally.

describe('T2: commitTurn dedup — short text bypasses guard', () => {
  beforeEach(resetStore)

  test('two-character user text is not deduped', () => {
    const { commitTurn } = useConversationStore.getState()
    commitTurn(makeTurn('user', 'Ja'))
    commitTurn(makeTurn('user', 'Ja'))
    // Both are ≤2 chars; guard does not fire; both are kept.
    expect(useConversationStore.getState().turns).toHaveLength(2)
  })
})

// ---- T3: commitTurn dedup — different text is never deduped ----

describe('T3: commitTurn dedup — different text is always appended', () => {
  beforeEach(resetStore)

  test('two turns with different user text both appear', () => {
    const { commitTurn } = useConversationStore.getState()
    commitTurn(makeTurn('user', 'Was macht Lena heute?'))
    commitTurn(makeTurn('user', 'Und was macht Jonas?'))
    expect(useConversationStore.getState().turns).toHaveLength(2)
  })
})

// ---- T4: commitTurn dedup — same text, different roles, is always appended ----

describe('T4: commitTurn dedup — different roles bypass guard', () => {
  beforeEach(resetStore)

  test('user then assistant with same text both appear', () => {
    const { commitTurn } = useConversationStore.getState()
    commitTurn(makeTurn('user', 'Hallo Iris'))
    commitTurn(makeTurn('assistant', 'Hallo Iris'))
    // Different roles: both appended even though text matches.
    expect(useConversationStore.getState().turns).toHaveLength(2)
  })
})

// ---- T5: loadHistory clears liveTurn ----
//
// Regression for reply-shatter on reconnect (2026-12-11).
// When the WS reconnects, loadHistory is called. The old liveTurn must be
// cleared: without it, the stale partial text persists and new streaming
// chunks from the new connection append to it, merging two distinct replies.

describe('T5: loadHistory clears liveTurn', () => {
  beforeEach(resetStore)

  test('stale liveTurn is null after loadHistory', () => {
    // Simulate: mid-stream WS disconnect — liveTurn has partial text.
    useConversationStore.setState({
      liveTurn: makeLiveTurn('Es gibt zum Beispiel Ju'),
    })
    expect(useConversationStore.getState().liveTurn).not.toBeNull()

    // Reconnect fires: loadHistory replaces turns from D1.
    const { loadHistory } = useConversationStore.getState()
    loadHistory([makeTurn('user', 'Was gibt es?')])

    expect(useConversationStore.getState().liveTurn).toBeNull()
  })
})

// ---- T6: loadHistory replaces turns array ----

describe('T6: loadHistory replaces turns', () => {
  beforeEach(resetStore)

  test('turns are fully replaced by loadHistory', () => {
    const { commitTurn, loadHistory } = useConversationStore.getState()
    commitTurn(makeTurn('user', 'Old message'))
    expect(useConversationStore.getState().turns).toHaveLength(1)

    const newHistory = [
      makeTurn('user', 'New message A'),
      makeTurn('assistant', 'New reply B'),
    ]
    loadHistory(newHistory)
    const { turns } = useConversationStore.getState()
    expect(turns).toHaveLength(2)
    expect(turns[0].segments[0]).toMatchObject({ type: 'text', text: 'New message A' })
    expect(turns[1].segments[0]).toMatchObject({ type: 'text', text: 'New reply B' })
  })
})
