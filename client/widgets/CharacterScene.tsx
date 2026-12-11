/**
 * CharacterScene — observation widget for the iris-character-scenes feature.
 *
 * Renders a short scene acted out by Lena, Max, and Sophie. Each line
 * appears in its own bubble using the standard .turn layout: the IRIS
 * speaker-label style (uppercase, letter-spaced, muted), GermanText for
 * word-hover popovers, and the existing translate toggle.
 *
 * Lines reveal and play in order; the speaking bubble gets an accent border.
 * A scene bar above the lines shows the location, a 0.75x slow-toggle, and
 * "Replay all".
 *
 * During playback the app-level footer button switches to a "cancel" pill
 * that fills orange left-to-right with scene progress; the parent component
 * passes `onScenePlayStart` and `onScenePlayEnd` to coordinate this.
 *
 * Graceful start: auto-play defers until the conversation store is no longer
 * in Speaking/Thinking state so Iris's lead-in line finishes before the
 * first character line begins.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import type { CharacterSceneWidget, SceneSpeakerId } from '../../shared/types/widgets'
import { GermanText } from '../GermanText'
import { useConversationStore } from '../store/conversation'

// ---------------------------------------------------------------------------
// Cast colour palette (dot indicator only — bubble bg comes from CSS tokens)
// ---------------------------------------------------------------------------

const CAST_CONFIG: Record<SceneSpeakerId, { name: string; color: string }> = {
  lena:   { name: 'Lena',   color: '#c75d3a' },
  max:    { name: 'Max',    color: '#6a8fa8' },
  sophie: { name: 'Sophie', color: '#7fa86a' },
}

// ---------------------------------------------------------------------------
// SVG icons (inline — no Lucide dependency required at this call site)
// ---------------------------------------------------------------------------

function IconPlay() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="6 3 20 12 6 21 6 3"/>
    </svg>
  )
}

function IconReplay() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
      <path d="M3 3v5h5"/>
    </svg>
  )
}

function IconSlow() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10"/>
      <path d="M12 6v6l4 2"/>
    </svg>
  )
}

function IconTranslate() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
      <path d="M21 3v5h-5"/>
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
      <path d="M8 16H3v5"/>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface CharacterSceneProps {
  widget: CharacterSceneWidget
  /**
   * Called when scene playback starts. The parent (IrisAppV2) uses this to
   * switch the footer button to a cancel pill.
   *
   * Returns a cancel token: calling it stops playback immediately.
   */
  onScenePlayStart?: (
    getProgress: () => number,
    cancel: () => void,
  ) => void
  /** Called when scene playback ends (normally or via cancel). */
  onScenePlayEnd?: () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CharacterSceneWidget({ widget, onScenePlayStart, onScenePlayEnd }: CharacterSceneProps) {
  // Which lines have been revealed (index < shownCount are visible).
  const [shownCount, setShownCount] = useState(0)
  // Index of the currently-speaking line (-1 = none).
  const [speakingIdx, setSpeakingIdx] = useState(-1)
  // Translation state per line (true = showing English).
  const [engLines, setEngLines] = useState<Record<number, boolean>>({})
  // Whether 0.75x slow mode is on.
  const [slow, setSlow] = useState(false)
  // Whether the scene has played through once.
  const [done, setDone] = useState(false)
  // Monotonically increasing run counter — incremented on cancel/replay to
  // stop any in-flight playback loop.
  const runRef = useRef(0)
  // Progress 0–100 for the cancel button fill (readable by parent via getProgress).
  const progressRef = useRef(0)
  // Per-line estimated duration in ms (recalculated when slow changes).
  const lineDur = useCallback(
    (lineText: string) => ((900 + lineText.length * 75) / (slow ? 0.75 : 1)),
    [slow],
  )

  // Expose progress getter for the parent's cancel button animation.
  const getProgress = useCallback(() => progressRef.current, [])

  // ---------------------------------------------------------------------------
  // Audio playback helpers
  // ---------------------------------------------------------------------------

  const playLine = useCallback(
    (lineIndex: number, rate: number): Promise<void> => {
      return new Promise((resolve) => {
        const line = widget.lines[lineIndex]
        if (!line) { resolve(); return }
        const cast = CAST_CONFIG[line.speaker_id]
        if (!cast) { resolve(); return }

        if (line.audio_url) {
          const audio = new Audio(line.audio_url)
          audio.playbackRate = rate
          let resolved = false
          const done = () => { if (!resolved) { resolved = true; resolve() } }
          audio.onended = done
          audio.onerror = done
          setTimeout(done, lineDur(line.text_de) * 1.5)
          audio.play().catch(done)
        } else {
          const fallbackTime = lineDur(line.text_de)
          if ('speechSynthesis' in window) {
            const u = new SpeechSynthesisUtterance(line.text_de)
            u.lang = 'de-DE'
            u.rate = 0.95 * rate
            let resolved = false
            const done = () => { if (!resolved) { resolved = true; resolve() } }
            u.onend = done
            u.onerror = done
            setTimeout(done, fallbackTime * 1.5)
            speechSynthesis.speak(u)
          } else {
            setTimeout(resolve, fallbackTime)
          }
        }
      })
    },
    [widget.lines, lineDur, slow],
  )

  const cancelCurrentAudio = useCallback(() => {
    if ('speechSynthesis' in window) speechSynthesis.cancel()
  }, [])

  // ---------------------------------------------------------------------------
  // Playback loop
  // ---------------------------------------------------------------------------

  const playFrom = useCallback(
    async (startIdx: number, revealLines: boolean) => {
      const thisRun = ++runRef.current
      cancelCurrentAudio()

      const totalLines = widget.lines.length
      const totalDur = widget.lines
        .slice(startIdx)
        .reduce((sum, l) => sum + lineDur(l.text_de) + 300, 0)
      let elapsed = 0

      onScenePlayStart?.(getProgress, () => {
        runRef.current++
      })

      for (let i = startIdx; i < totalLines; i++) {
        if (runRef.current !== thisRun) break

        if (revealLines && shownCount <= i) {
          setShownCount(i + 1)
        }
        setSpeakingIdx(i)
        progressRef.current = Math.min(100, (elapsed / totalDur) * 100)

        const lineDuration = lineDur(widget.lines[i].text_de)
        const rate = slow ? 0.75 : 1.0
        await playLine(i, rate)
        if (runRef.current !== thisRun) break

        elapsed += lineDuration + 300
        progressRef.current = Math.min(100, (elapsed / totalDur) * 100)
        await new Promise<void>((r) => setTimeout(r, 300))
      }

      if (runRef.current === thisRun) {
        progressRef.current = 100
        setSpeakingIdx(-1)
        if (!done) setDone(true)
        onScenePlayEnd?.()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [widget.lines, slow, shownCount, done, lineDur, playLine, cancelCurrentAudio, getProgress, onScenePlayStart, onScenePlayEnd],
  )

  const playSingleLine = useCallback(
    async (idx: number) => {
      const thisRun = ++runRef.current
      cancelCurrentAudio()
      setSpeakingIdx(idx)

      onScenePlayStart?.(getProgress, () => { runRef.current++ })
      progressRef.current = 0

      const rate = slow ? 0.75 : 1.0
      await playLine(idx, rate)

      if (runRef.current === thisRun) {
        progressRef.current = 100
        setSpeakingIdx(-1)
        onScenePlayEnd?.()
      }
    },
    [slow, playLine, cancelCurrentAudio, getProgress, onScenePlayStart, onScenePlayEnd],
  )

  // Auto-play on mount — defers until Iris's lead-in line finishes speaking.
  // If the store is already quiet (Idle/Connecting), starts after 400ms.
  // If Iris is still Speaking/Thinking, subscribes and waits for quiet.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let unsub: (() => void) | null = null

    const start = () => {
      timer = setTimeout(() => playFrom(0, true), 400)
    }

    const status = useConversationStore.getState().machineState.status
    if (status === 'Speaking' || status === 'Thinking') {
      unsub = useConversationStore.subscribe((state) => {
        const s = state.machineState.status
        if (s !== 'Speaking' && s !== 'Thinking') {
          unsub?.()
          unsub = null
          start()
        }
      })
    } else {
      start()
    }

    return () => {
      if (timer !== null) clearTimeout(timer)
      unsub?.()
    }
    // Only run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="cs-widget" data-testid="character-scene-widget">
      {/* Scene bar */}
      <div className="cs-scene-bar">
        <span className="cs-where">Scene · {widget.where_de}</span>
        <button
          className={`cs-chip${slow ? ' on' : ''}`}
          onClick={() => setSlow((s) => !s)}
          aria-pressed={slow}
          aria-label={slow ? 'Speed: 0.75× — tap to restore normal speed' : 'Speed: normal — tap for 0.75× slow'}
        >
          <IconSlow />
          0.75×
        </button>
        <button
          className="cs-chip"
          onClick={() => playFrom(0, false)}
          aria-label="Replay the whole scene"
        >
          <IconReplay />
          Replay all
        </button>
      </div>

      {/* Scene lines: standard .turn layout with IRIS speaker-label and GermanText */}
      {widget.lines.slice(0, shownCount).map((line, i) => {
        const cast = CAST_CONFIG[line.speaker_id] ?? { name: line.speaker_id, color: '#888' }
        const speaking = speakingIdx === i
        const showEn = !!engLines[i]
        return (
          <div
            key={line.line_id}
            className={`turn turn-assistant cs-line${speaking ? ' speaking' : ''}`}
            data-speaker={line.speaker_id}
            data-testid={`scene-line-${i}`}
          >
            {/* Speaker label inherits .turn-speaker (uppercase, letter-spaced, muted)
                to match the IRIS label style. The colour dot stays as is. */}
            <div className="turn-speaker">
              <span
                className="cs-dot"
                style={{ backgroundColor: cast.color }}
                aria-hidden="true"
              />
              {cast.name}
              <button
                className="replay"
                onClick={() => playSingleLine(i)}
                aria-label={`Replay ${cast.name}'s line`}
                data-testid={`scene-line-replay-${i}`}
              >
                <IconPlay />
              </button>
            </div>
            {/* Text: GermanText for word hover/popover; English is plain text. */}
            <div className="text">
              {showEn
                ? <span lang="en">{line.text_en}</span>
                : <GermanText text={line.text_de} />
              }
              <span className="translate-swap-btn-anchor">
                <button
                  className={`translate-swap-btn${showEn ? ' active' : ''}`}
                  onClick={() => setEngLines((prev) => ({ ...prev, [i]: !prev[i] }))}
                  aria-label={showEn ? 'Show in German' : 'Translate to English'}
                  data-testid={`scene-line-translate-${i}`}
                >
                  <IconTranslate />
                </button>
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
