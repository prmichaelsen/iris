// @vitest-environment jsdom
/**
 * CharacterScene — onLineRevealed callback tests
 *
 * Verifies that onLineRevealed fires after each line is revealed during
 * scene playback. This callback is the mechanism by which IrisAppV2 keeps
 * the transcript scrolled to the bottom while a scene plays (Virtuoso's
 * followOutput only fires on new list items; in-place item growth needs
 * the explicit callback).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act, cleanup } from '@testing-library/react'
import { CharacterSceneWidget } from './CharacterScene'
import type { CharacterSceneWidget as CharacterSceneWidgetType } from '../../shared/types/widgets'

// ---------------------------------------------------------------------------
// Mock the conversation store so the auto-play doesn't wait on Iris speaking.
// CharacterScene reads machineState.status on mount and subscribes if
// Speaking/Thinking. We want it to start immediately (Idle path).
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

// ---------------------------------------------------------------------------
// Minimal two-line scene fixture (no audio_url → falls back to speechSynthesis)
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
    { line_id: 'l1', speaker_id: 'lena', text_de: 'Hallo!', text_en: 'Hello!' },
    { line_id: 'l2', speaker_id: 'max', text_de: 'Tschüss!', text_en: 'Bye!' },
  ],
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Install rAF shim backed by fake timers. */
function installRafShim() {
  let id = 0
  ;(globalThis as unknown as Record<string, unknown>).requestAnimationFrame = (cb: FrameRequestCallback) => {
    id++
    setTimeout(() => cb(performance.now()), 16)
    return id
  }
  ;(globalThis as unknown as Record<string, unknown>).cancelAnimationFrame = (handle: number) => {
    clearTimeout(handle as unknown as ReturnType<typeof setTimeout>)
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CharacterSceneWidget — onLineRevealed', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    installRafShim()

    // jsdom doesn't ship SpeechSynthesisUtterance — stub it.
    const FakeUtterance = class {
      lang = ''
      rate = 1
      text = ''
      onend: ((e: SpeechSynthesisEvent) => void) | null = null
      onerror: ((e: SpeechSynthesisErrorEvent) => void) | null = null
      constructor(text: string) { this.text = text }
    }
    ;(globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance = FakeUtterance

    // Mock speechSynthesis to fire onend immediately so playLine resolves fast.
    // Without this, the fallback setTimeout (lineDur * 1.5 ≈ 2s) blocks the loop.
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak: (u: SpeechSynthesisUtterance) => {
          // Simulate utterance ending after a short tick.
          setTimeout(() => { u.onend?.({} as SpeechSynthesisEvent) }, 5)
        },
        cancel: vi.fn(),
      },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('calls onLineRevealed when the first line is revealed', async () => {
    const onLineRevealed = vi.fn()

    render(
      <CharacterSceneWidget
        widget={SCENE}
        onLineRevealed={onLineRevealed}
      />,
    )

    // The useEffect auto-play defers 400ms. Advance past it.
    await act(async () => { vi.advanceTimersByTime(410) })
    // Allow microtasks (the async playFrom loop) to process.
    await act(async () => { await Promise.resolve() })
    // Advance past the speechSynthesis onend setTimeout (5ms).
    await act(async () => { vi.advanceTimersByTime(10) })
    await act(async () => { await Promise.resolve() })

    // At least one line should have been revealed and the callback fired.
    expect(onLineRevealed).toHaveBeenCalled()
  })

  it('calls onLineRevealed for each line revealed in a 2-line scene', async () => {
    const onLineRevealed = vi.fn()

    render(
      <CharacterSceneWidget
        widget={SCENE}
        onLineRevealed={onLineRevealed}
      />,
    )

    // Drive through the full 2-line scene:
    // 400ms autoplay delay + per-line: setShownCount → 5ms onend + 300ms pause.
    // Advance in several rounds, flushing promises between each, to let the
    // async playFrom loop make progress.
    for (let round = 0; round < 10; round++) {
      await act(async () => { vi.advanceTimersByTime(100) })
      await act(async () => { await Promise.resolve() })
    }

    // Both lines revealed → callback should have fired twice.
    expect(onLineRevealed.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('does not call onLineRevealed when no prop is provided', async () => {
    // Should not throw when prop is absent.
    render(<CharacterSceneWidget widget={SCENE} />)

    await act(async () => { vi.advanceTimersByTime(410) })
    await act(async () => { await Promise.resolve() })
    await act(async () => { vi.advanceTimersByTime(10) })
    await act(async () => { await Promise.resolve() })

    // No assertion needed — just verify no throw occurred.
    expect(true).toBe(true)
  })
})
