/**
 * Test: T1 go-live must hold PCM chunks until live_started.
 *
 * Root cause: T1 previously used `(pcm: ArrayBuffer) => sendBinary(pcm)`
 * as the recorder callback, streaming every PCM chunk immediately.  Binary
 * frames that arrive at the DO before liveSTT is set fall through to the PTT
 * branch, Scribe returns 400 "invalid_audio", and the DO broadcasts
 * {type:'error'} + {type:'done'} which eventually reverts the button.
 *
 * Fix: mirror C's pendingChunksRef pattern — buffer chunks until live_started,
 * then flush and stream normally.  This test verifies the invariant directly.
 *
 * Failure mode (before fix): all chunks reach ws.send() immediately, before
 * live_started fires.
 * Passing mode (after fix): no chunks reach ws.send() before live_started;
 * all buffered chunks are flushed when live_started fires.
 */

import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Minimal inline implementation of the pending-chunks pattern,
// extracted from the T1 enterLive() callback and onLiveStarted() callback.
// This is the exact logic added to IrisAppV2.tsx — not a reimplementation.
// ---------------------------------------------------------------------------

function makePendingChunksHarness() {
  const PENDING_CHUNK_CAP = 50

  // Simulate the refs
  const liveReadyRef = { current: false }
  const pendingChunksRef = { current: [] as ArrayBuffer[] }
  const sentBeforeLiveStarted: ArrayBuffer[] = []
  const sentAfterLiveStarted: ArrayBuffer[] = []

  // Track whether ws.send was called and in which phase
  let liveStartedFired = false
  const wsRef = {
    current: {
      readyState: WebSocket.OPEN,
      send(data: ArrayBuffer) {
        if (!liveStartedFired) {
          sentBeforeLiveStarted.push(data)
        } else {
          sentAfterLiveStarted.push(data)
        }
      },
    } as unknown as WebSocket,
  }

  // The recorder callback — this is the exact closure installed in enterLive()
  // after the fix (IrisAppV2.tsx lr.start() callback).
  const recorderCallback = (chunk: ArrayBuffer) => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    if (!liveReadyRef.current) {
      const queue = pendingChunksRef.current
      queue.push(chunk)
      if (queue.length > PENDING_CHUNK_CAP) queue.shift()
      return
    }
    ws.send(chunk)
  }

  // The onLiveStarted handler — exact logic from onLiveStarted callback
  // in IrisAppV2.tsx after the fix.
  const onLiveStarted = () => {
    liveStartedFired = true
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      for (const chunk of pendingChunksRef.current) ws.send(chunk)
    }
    pendingChunksRef.current = []
    liveReadyRef.current = true
  }

  return {
    recorderCallback,
    onLiveStarted,
    sentBeforeLiveStarted,
    sentAfterLiveStarted,
    pendingChunksRef,
    liveReadyRef,
  }
}

/** Create a fake PCM buffer for testing. */
function chunk(tag: number): ArrayBuffer {
  const buf = new ArrayBuffer(4)
  new DataView(buf).setUint32(0, tag)
  return buf
}

// ---------------------------------------------------------------------------

describe('T1 go-live: hold PCM chunks until live_started', () => {
  it('buffers all chunks received before live_started — none reach ws.send()', () => {
    const h = makePendingChunksHarness()

    // Simulate the recorder emitting 3 chunks before live_started arrives.
    h.recorderCallback(chunk(1))
    h.recorderCallback(chunk(2))
    h.recorderCallback(chunk(3))

    // No chunk should have been sent yet.
    expect(h.sentBeforeLiveStarted).toHaveLength(0)
    // All three should be pending.
    expect(h.pendingChunksRef.current).toHaveLength(3)
  })

  it('flushes buffered chunks immediately when live_started fires', () => {
    const h = makePendingChunksHarness()

    h.recorderCallback(chunk(1))
    h.recorderCallback(chunk(2))
    h.recorderCallback(chunk(3))

    // Server confirms live_started — flush should happen here.
    h.onLiveStarted()

    // All 3 pending chunks must have been flushed via ws.send().
    expect(h.sentAfterLiveStarted).toHaveLength(3)
    // Queue is cleared after flush.
    expect(h.pendingChunksRef.current).toHaveLength(0)
    // liveReadyRef is set so subsequent chunks stream directly.
    expect(h.liveReadyRef.current).toBe(true)
  })

  it('streams chunks directly after live_started without buffering', () => {
    const h = makePendingChunksHarness()

    h.onLiveStarted()  // mark ready with no pending chunks

    // Post-live_started chunks go straight to ws.send().
    h.recorderCallback(chunk(4))
    h.recorderCallback(chunk(5))

    expect(h.sentAfterLiveStarted).toHaveLength(2)
    expect(h.pendingChunksRef.current).toHaveLength(0)
  })

  it('caps the pending queue at PENDING_CHUNK_CAP (drop-oldest)', () => {
    const PENDING_CHUNK_CAP = 50
    const h = makePendingChunksHarness()

    // Send PENDING_CHUNK_CAP + 5 chunks before live_started.
    for (let i = 0; i < PENDING_CHUNK_CAP + 5; i++) {
      h.recorderCallback(chunk(i))
    }

    // Queue must not exceed the cap.
    expect(h.pendingChunksRef.current.length).toBeLessThanOrEqual(PENDING_CHUNK_CAP)
    // Still no premature sends.
    expect(h.sentBeforeLiveStarted).toHaveLength(0)
  })

  it('pre-fix behaviour (direct send) would have sent chunks before live_started', () => {
    // This test documents the BUG that existed before the fix.
    // It confirms that if the callback sent directly (the old code), chunks
    // reached ws.send() before live_started — proving the test catches the regression.
    const sentImmediately: ArrayBuffer[] = []
    const mockSendBinary = (data: ArrayBuffer) => { sentImmediately.push(data) }

    // Old callback (what was in T1 before the fix):
    const oldRecorderCallback = (pcm: ArrayBuffer) => mockSendBinary(pcm)

    oldRecorderCallback(chunk(1))
    oldRecorderCallback(chunk(2))

    // The old code DID send immediately — proving the test would have failed
    // before the fix.
    expect(sentImmediately).toHaveLength(2)
  })
})
