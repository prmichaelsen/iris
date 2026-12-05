import { describe, it, expect } from 'vitest'
import { ChunkReorderBuffer } from '../client/chunk-reorder-buffer'

// Tests for the TTS chunk reorder buffer that fixes out-of-order audio
// scheduling at speaker switches (bug 2026-12-05).
//
// Root cause: StreamingPlayer.pushAsync decoded all chunks concurrently.
// _scheduleBuffer was called in decode-completion order, not arrival order.
// If chunk N+1 decoded faster than chunk N, it was scheduled first on the
// AudioContext timeline, causing reordering and gaps.
//
// Fix: ChunkReorderBuffer assigns a sequence number on arrival (before
// decode) and only releases items to the caller in arrival order, holding
// later completions until their predecessor is deposited.

describe('ChunkReorderBuffer', () => {
  it('drains in arrival order when decodes complete in order', () => {
    const buf = new ChunkReorderBuffer<string>()
    const s0 = buf.alloc()
    const s1 = buf.alloc()
    const s2 = buf.alloc()

    expect(buf.deposit(s0, 'A')).toEqual([{ seq: 0, item: 'A' }])
    expect(buf.deposit(s1, 'B')).toEqual([{ seq: 1, item: 'B' }])
    expect(buf.deposit(s2, 'C')).toEqual([{ seq: 2, item: 'C' }])
  })

  it('holds seq 1 until seq 0 is deposited (out-of-order pair)', () => {
    const buf = new ChunkReorderBuffer<string>()
    const s0 = buf.alloc()
    const s1 = buf.alloc()

    // seq 1 arrives first
    expect(buf.deposit(s1, 'B')).toEqual([])
    // seq 0 unblocks both
    expect(buf.deposit(s0, 'A')).toEqual([
      { seq: 0, item: 'A' },
      { seq: 1, item: 'B' },
    ])
  })

  it('releases all in order when last seq arrives first', () => {
    const buf = new ChunkReorderBuffer<string>()
    const s0 = buf.alloc()
    const s1 = buf.alloc()
    const s2 = buf.alloc()

    expect(buf.deposit(s2, 'C')).toEqual([])
    expect(buf.deposit(s1, 'B')).toEqual([])
    expect(buf.deposit(s0, 'A')).toEqual([
      { seq: 0, item: 'A' },
      { seq: 1, item: 'B' },
      { seq: 2, item: 'C' },
    ])
  })

  it('handles null items (failed decodes) in order', () => {
    const buf = new ChunkReorderBuffer<string | null>()
    const s0 = buf.alloc()
    const s1 = buf.alloc()
    const s2 = buf.alloc()

    // seq 1 fails (null), seq 2 succeeds, seq 0 unblocks all
    expect(buf.deposit(s1, null)).toEqual([])
    expect(buf.deposit(s2, 'C')).toEqual([])
    expect(buf.deposit(s0, 'A')).toEqual([
      { seq: 0, item: 'A' },
      { seq: 1, item: null },
      { seq: 2, item: 'C' },
    ])
  })

  it('reset clears all state so alloc restarts at 0', () => {
    const buf = new ChunkReorderBuffer<string>()
    buf.alloc()
    buf.alloc()
    buf.deposit(0, 'A')

    buf.reset()

    const newSeq = buf.alloc()
    expect(newSeq).toBe(0)
    expect(buf.deposit(newSeq, 'X')).toEqual([{ seq: 0, item: 'X' }])
  })

  // Case 1 from bug report: Iris→Karl speaker switch.
  // Iris chunks get seq 0,1,2; Karl's first chunk gets seq 3.
  // iris1 ('Mensch, bestell ma') decodes SLOW; iris2 and karl0 decode fast.
  // Without the fix, _scheduleBuffer order: iris0, iris2, karl0, iris1.
  // With the fix: iris0 immediately, then iris1+iris2+karl0 unblock together.
  it('Case 1: middle chunk decodes last — still schedules in arrival order', () => {
    const buf = new ChunkReorderBuffer<string>()

    const iris0 = buf.alloc()  // seq 0 — 'Na, du schon wieder'
    const iris1 = buf.alloc()  // seq 1 — 'Mensch, bestell ma' (slow decode)
    const iris2 = buf.alloc()  // seq 2 — 'wat willste?'
    const karl0 = buf.alloc()  // seq 3 — Karl's first chunk (fast decode)

    // iris0 decodes immediately — drains right away (seq 0 = nextDrain)
    expect(buf.deposit(iris0, 'iris0')).toEqual([{ seq: 0, item: 'iris0' }])
    // iris2 and karl0 decode next — blocked on iris1 (seq 1)
    expect(buf.deposit(iris2, 'iris2')).toEqual([])
    expect(buf.deposit(karl0, 'karl0')).toEqual([])
    // iris1 finally unblocks iris2 and karl0 — all three drain in order
    expect(buf.deposit(iris1, 'iris1')).toEqual([
      { seq: 1, item: 'iris1' },
      { seq: 2, item: 'iris2' },
      { seq: 3, item: 'karl0' },
    ])
  })

  // Case 2 from bug report: Karl→Iris speaker switch at quest end.
  // Multiple Iris chunks decode out of order producing overlapping start times.
  // karl_last=seq 0, then iris0..iris3 = seq 1..4.
  // iris1..iris3 decode before iris0, leaving a hole at seq 1.
  it('Case 2: multiple out-of-order chunks at switch — no overlapping start times', () => {
    const buf = new ChunkReorderBuffer<string>()

    const karl_last = buf.alloc()  // seq 0 — last Karl chunk
    const iris0 = buf.alloc()      // seq 1 — 'Super' (slow decode)
    const iris1 = buf.alloc()      // seq 2 — 'diesmal viel besser'
    const iris2 = buf.alloc()      // seq 3 — 'Fuenf von zehn'
    const iris3 = buf.alloc()      // seq 4 — 'und Karl mag dich'

    // karl_last (seq 0) drains immediately
    expect(buf.deposit(karl_last, 'karl_last')).toEqual([{ seq: 0, item: 'karl_last' }])
    // iris1..iris3 decode fast but are blocked on iris0 (seq 1)
    expect(buf.deposit(iris3, 'iris3')).toEqual([])
    expect(buf.deposit(iris2, 'iris2')).toEqual([])
    expect(buf.deposit(iris1, 'iris1')).toEqual([])
    // iris0 (seq 1) finally arrives — unblocks iris1..iris3 in order
    expect(buf.deposit(iris0, 'iris0')).toEqual([
      { seq: 1, item: 'iris0' },
      { seq: 2, item: 'iris1' },
      { seq: 3, item: 'iris2' },
      { seq: 4, item: 'iris3' },
    ])
  })

  it('pendingCount reflects in-flight slots', () => {
    const buf = new ChunkReorderBuffer<number>()
    const s0 = buf.alloc()
    buf.alloc()
    buf.alloc()

    // 3 allocated, 0 drained → 3 pending slots
    // s1 and s2 deposited but s0 not yet — both are in slots
    buf.deposit(1, 10)
    buf.deposit(2, 20)
    expect(buf.pendingCount).toBe(2)

    buf.deposit(s0, 0)  // drains all three
    expect(buf.pendingCount).toBe(0)
  })
})
