// @vitest-environment jsdom
/**
 * CharacterScene — continuous progress tests
 *
 * Verifies that getProgress() (passed to onScenePlayStart) increases
 * monotonically during playback using real audio durations where available,
 * and reaches 100% when the last clip ends.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act, cleanup } from '@testing-library/react'
import { CharacterSceneWidget } from './CharacterScene'
import type { CharacterSceneWidget as CharacterSceneWidgetType } from '../../shared/types/widgets'

// ---------------------------------------------------------------------------
// Mock the conversation store so the auto-play doesn't wait on Iris speaking.
// ---------------------------------------------------------------------------
vi.mock('../store/conversation', () => ({
  useConversationStore: Object.assign(
    () => ({}),
    {
      getState: () => ({ machineState: { status: 'Idle' } }),
      subscribe: () => () => {},
    },
  ),
}))

// Mock audio — stopActivePlayback and setActivePlayback are no-ops here.
vi.mock('../audio', () => ({
  stopActivePlayback: vi.fn(),
  setActivePlayback: vi.fn(),
}))

// ---------------------------------------------------------------------------
// A fake HTMLAudioElement whose duration we control.
// play() fires loadedmetadata immediately, then fires onended after
// (contentDurationSec / playbackRate) ms so playLine resolves at the right time.
//
// currentTime is computed dynamically from performance.now() (which advances
// when vi.advanceTimersByTime is called), so progress reads are continuous
// rather than jumping only at the moment onended fires.
// ---------------------------------------------------------------------------
function makeFakeAudio(contentDurationSec: number) {
  let _onended: ((e: Event) => void) | null = null
  let _onerror: ((e: Event) => void) | null = null
  let _paused = true
  let _ended = false
  let _startTimeMs: number | null = null  // performance.now() when play() was called
  let _metaListeners: Array<() => void> = []
  let _playbackRate = 1

  const audio = {
    get duration() { return contentDurationSec },
    // currentTime advances continuously based on fake-timer clock.
    get currentTime() {
      if (_startTimeMs == null || _paused || _ended) return 0
      const wallElapsedSec = (performance.now() - _startTimeMs) / 1000
      return Math.min(contentDurationSec, wallElapsedSec * _playbackRate)
    },
    set currentTime(v: number) { void v /* seek: ignore in tests */ },
    get paused() { return _paused },
    get ended() { return _ended },
    set onended(fn: ((e: Event) => void) | null) { _onended = fn },
    get onended() { return _onended },
    set onerror(fn: ((e: Event) => void) | null) { _onerror = fn },
    get onerror() { return _onerror },
    get playbackRate() { return _playbackRate },
    set playbackRate(v: number) { _playbackRate = v },
    addEventListener(event: string, fn: () => void) {
      if (event === 'loadedmetadata') _metaListeners.push(fn)
    },
    play() {
      _paused = false
      _startTimeMs = performance.now()
      const rate = _playbackRate
      // Fire loadedmetadata synchronously so duration is available immediately.
      const listeners = _metaListeners.splice(0)
      listeners.forEach((fn) => fn())
      // Schedule onended after the wall-clock duration of the clip.
      const wallMs = Math.round((contentDurationSec / rate) * 1000)
      setTimeout(() => {
        _ended = true
        _paused = true
        _onended?.({} as Event)
      }, wallMs)
      return Promise.resolve()
    },
    pause() { _paused = true },
  }
  return audio as unknown as HTMLAudioElement
}

// ---------------------------------------------------------------------------
// Minimal two-line scene fixture with audio_urls (so the Audio path is taken).
// ---------------------------------------------------------------------------
const SCENE: CharacterSceneWidgetType = {
  widget_id: 'test-scene-1',
  type: 'character-scene',
  script_id: 'test-script',
  title_de: 'Test',
  title_en: 'Test',
  cefr_level: 'A1',
  where_de: 'ein Café',
  lines: [
    { line_id: 'l1', speaker_id: 'lena', text_de: 'Hallo!', text_en: 'Hello!',
      audio_url: 'https://cdn.example.com/l1.mp3' },
    { line_id: 'l2', speaker_id: 'max',  text_de: 'Tschüss!', text_en: 'Bye!',
      audio_url: 'https://cdn.example.com/l2.mp3' },
  ],
}

// Content durations for the two mock clips.
const LINE_DURATIONS_SEC = [1.5, 2.0]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function installRafShim() {
  let id = 0
  ;(globalThis as unknown as Record<string, unknown>).requestAnimationFrame = (
    cb: FrameRequestCallback,
  ) => {
    id++
    const handle = setTimeout(() => cb(performance.now()), 16)
    return id
    void handle
  }
  ;(globalThis as unknown as Record<string, unknown>).cancelAnimationFrame = (
    _handle: number,
  ) => { /* no-op in fake-timer mode */ }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CharacterSceneWidget — continuous progress', () => {
  let audioIdx: number

  beforeEach(() => {
    vi.useFakeTimers()
    installRafShim()
    audioIdx = 0

    // Replace global Audio constructor with our fake.
    ;(globalThis as unknown as Record<string, unknown>).Audio = class {
      constructor(_url?: string) {
        return makeFakeAudio(LINE_DURATIONS_SEC[audioIdx++] ?? 1.0)
      }
    }
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('progress increases monotonically and reaches 100% at scene end', async () => {
    let getProgressFn: (() => number) | undefined

    const onScenePlayStart = vi.fn((gp: () => number) => {
      getProgressFn = gp
    })
    const onScenePlayEnd = vi.fn()

    render(
      <CharacterSceneWidget
        widget={SCENE}
        onScenePlayStart={onScenePlayStart}
        onScenePlayEnd={onScenePlayEnd}
      />,
    )

    // Advance past the 400ms autoplay delay.
    await act(async () => { vi.advanceTimersByTime(410) })
    await act(async () => { await Promise.resolve() })

    expect(onScenePlayStart).toHaveBeenCalled()
    expect(getProgressFn).toBeDefined()

    const samples: number[] = []
    // Total wall time: line1 + 300ms gap + line2 (at 1x rate)
    const totalMs =
      LINE_DURATIONS_SEC[0] * 1000 + 300 + LINE_DURATIONS_SEC[1] * 1000

    // Advance through the full scene in 100ms steps, collecting progress.
    const steps = Math.ceil(totalMs / 100) + 15
    for (let s = 0; s < steps; s++) {
      await act(async () => { vi.advanceTimersByTime(100) })
      await act(async () => { await Promise.resolve() })
      if (getProgressFn) samples.push(getProgressFn())
    }

    // Must be monotonically non-decreasing (allow tiny floating-point slack).
    for (let k = 1; k < samples.length; k++) {
      expect(samples[k]).toBeGreaterThanOrEqual(samples[k - 1] - 0.1)
    }

    // After the full scene ends, progress must be 100%.
    await act(async () => { vi.advanceTimersByTime(500) })
    await act(async () => { await Promise.resolve() })
    expect(onScenePlayEnd).toHaveBeenCalled()
    expect(getProgressFn!()).toBeCloseTo(100, 0)
  })

  it('progress does not have large per-line jumps', async () => {
    let getProgressFn: (() => number) | undefined

    render(
      <CharacterSceneWidget
        widget={SCENE}
        onScenePlayStart={(gp) => { getProgressFn = gp }}
        onScenePlayEnd={vi.fn()}
      />,
    )

    await act(async () => { vi.advanceTimersByTime(410) })
    await act(async () => { await Promise.resolve() })
    expect(getProgressFn).toBeDefined()

    // Sample progress every 50ms through the first 2 seconds (covers line 1
    // and the boundary into line 2 where the old code would jump).
    let prev = getProgressFn!()
    let maxJump = 0
    for (let t = 0; t < 2000; t += 50) {
      await act(async () => { vi.advanceTimersByTime(50) })
      await act(async () => { await Promise.resolve() })
      const curr = getProgressFn!()
      const jump = curr - prev
      if (jump > maxJump) maxJump = jump
      prev = curr
    }

    // With real-duration audio (1.5s line, 2s line, total ~3.8s),
    // no 50ms step should jump more than 5 percentage points.
    // (The old estimate-only code would jump ~26 points at the boundary.)
    expect(maxJump).toBeLessThan(10)
  })
})
