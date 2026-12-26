/**
 * useScenePlayback — preload + one-schedule + CSS fill for transcript-native
 * character scenes (iris-character-scenes weblab, Addendum 2026-12-12).
 *
 * Usage:
 *   const { startScene, cancelScene, replayScene, speakingLineId,
 *           isSlowMode, toggleSlow, isLoading } = useScenePlayback({
 *     cancelBtnRef, onPlayStart, onPlayEnd,
 *   })
 *
 * onPlayStart(totalMs, cancel) — parent sets --cs-total-ms and adds
 *   .cs-cancel--filling to the cancel pill.
 * onPlayEnd() — parent removes the class / resets the button.
 *
 * Design (Addendum A/B/C):
 *   A. Preload: create Audio elements for every line, listen for loadedmetadata,
 *      wait for all with 5 s timeout. Fallback: 900 + text_de.length * 75 ms.
 *   B. One schedule: once all durations known, compute offset[i] from startT
 *      using setTimeout. No rAF loop. Slow-mode toggle re-schedules from cur pos.
 *   C. CSS fill: parent sets --cs-total-ms and adds .cs-cancel--filling once.
 *      CSS engine runs the animation; JS never touches it again.
 */

import { useState, useRef, useCallback } from 'react'
import { stopActivePlayback, setActivePlayback } from '../audio'
import { voiceElement } from '../voice-output'

export interface SceneLineData {
  line_id: string
  speaker_id: 'lena' | 'max' | 'sophie'
  text_de: string
  text_en: string
  audio_url?: string
  clip_duration_ms?: number
}

interface UseScenePlaybackOpts {
  /** Called when scene playback starts: totalMs → parent animates the cancel pill. */
  onPlayStart: (totalMs: number, cancel: () => void) => void
  /** Called when scene playback ends (all lines done or cancelled). */
  onPlayEnd: () => void
}

const GAP_MS = 300  // between line clips

function textFallbackMs(textDe: string): number {
  return 900 + textDe.length * 75
}

export function useScenePlayback({ onPlayStart, onPlayEnd }: UseScenePlaybackOpts) {
  const [speakingLineId, setSpeakingLineId] = useState<string | null>(null)
  const [isSlowMode, setIsSlowMode] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  // Incremented on each start/cancel to invalidate stale async closures.
  const runRef = useRef(0)
  // Cached durations: line_id → duration_ms (from preload or fallback)
  const durationsRef = useRef<Map<string, number>>(new Map())
  // Cached audio URLs for replay (avoid re-preloading)
  const linesRef = useRef<SceneLineData[]>([])
  // Schedule handles for cancel
  const scheduleHandlesRef = useRef<number[]>([])

  const clearSchedule = useCallback(() => {
    for (const h of scheduleHandlesRef.current) clearTimeout(h)
    scheduleHandlesRef.current = []
  }, [])

  // ---- Preload ----

  async function preloadDurations(lines: SceneLineData[], run: number): Promise<Map<string, number>> {
    const durations = new Map<string, number>()

    // Use server-provided clip_duration_ms when available (Q-B)
    const linesNeedingPreload = lines.filter((l) => {
      if (l.clip_duration_ms !== undefined) {
        durations.set(l.line_id, l.clip_duration_ms)
        return false
      }
      return !!l.audio_url
    })
    // Fallback for lines without audio_url
    for (const l of lines) {
      if (!l.audio_url) {
        durations.set(l.line_id, textFallbackMs(l.text_de))
      }
    }

    if (linesNeedingPreload.length === 0) return durations

    // Preload remaining lines
    const preloadPromises = linesNeedingPreload.map((l) =>
      new Promise<void>((resolve) => {
        if (runRef.current !== run) { resolve(); return }
        const audio = voiceElement(l.audio_url!)
        audio.preload = 'metadata'
        const timeout = setTimeout(() => {
          durations.set(l.line_id, textFallbackMs(l.text_de))
          resolve()
        }, 5000)
        audio.addEventListener('loadedmetadata', () => {
          clearTimeout(timeout)
          const durationMs = Math.round(audio.duration * 1000)
          durations.set(l.line_id, durationMs > 0 ? durationMs : textFallbackMs(l.text_de))
          resolve()
        }, { once: true })
        audio.addEventListener('error', () => {
          clearTimeout(timeout)
          durations.set(l.line_id, textFallbackMs(l.text_de))
          resolve()
        }, { once: true })
        audio.load()
      }),
    )

    await Promise.all(preloadPromises)
    return durations
  }

  // ---- Start scene ----

  const startScene = useCallback(async (lines: SceneLineData[], slow = false) => {
    runRef.current++
    const run = runRef.current
    clearSchedule()
    stopActivePlayback()
    setSpeakingLineId(null)
    setIsSlowMode(slow)
    linesRef.current = lines
    setIsLoading(true)

    // Preload all durations
    const durations = await preloadDurations(lines, run)
    if (runRef.current !== run) return  // cancelled during preload

    durationsRef.current = durations
    setIsLoading(false)

    // Compute schedule
    const rate = slow ? 0.75 : 1.0
    const dur = lines.map((l) => (durations.get(l.line_id) ?? textFallbackMs(l.text_de)) / rate)
    const offsets = lines.map((_, i) => {
      let off = 0
      for (let j = 0; j < i; j++) off += dur[j] + GAP_MS
      return off
    })
    const totalMs = offsets[offsets.length - 1] + dur[dur.length - 1] || 1

    // Tell the parent to start the CSS fill
    onPlayStart(totalMs, () => {
      runRef.current++
      clearSchedule()
      stopActivePlayback()
      setSpeakingLineId(null)
      // Remaining lines become visible as text
      onPlayEnd()
    })

    const startT = performance.now()
    const handles: number[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const delay = offsets[i] - (performance.now() - startT)
      const h = setTimeout(() => {
        if (runRef.current !== run) return
        setSpeakingLineId(line.line_id)
        if (line.audio_url) {
          const audio = voiceElement(line.audio_url)
          if (slow) audio.playbackRate = 0.75
          const handle = {
            playing: true,
            stop: () => { audio.pause(); audio.currentTime = 0 },
            pause: () => { audio.pause() },
            resume: () => { audio.play().catch(() => {}) },
            done: new Promise<void>((res) => {
              audio.addEventListener('ended', () => res(), { once: true })
              audio.addEventListener('error', () => res(), { once: true })
            }),
          }
          setActivePlayback(handle)
          audio.play().catch(() => {})
        }
      }, Math.max(0, delay)) as unknown as number
      handles.push(h)
    }

    // End of scene
    const endDelay = totalMs - (performance.now() - startT)
    const endH = setTimeout(() => {
      if (runRef.current !== run) return
      setSpeakingLineId(null)
      onPlayEnd()
    }, Math.max(0, endDelay)) as unknown as number
    handles.push(endH)

    scheduleHandlesRef.current = handles
  }, [clearSchedule, onPlayStart, onPlayEnd])

  // ---- Cancel ----

  const cancelScene = useCallback(() => {
    runRef.current++
    clearSchedule()
    stopActivePlayback()
    setSpeakingLineId(null)
    onPlayEnd()
  }, [clearSchedule, onPlayEnd])

  // ---- Replay ----

  const replayScene = useCallback((slow?: boolean) => {
    const lines = linesRef.current
    if (!lines.length) return
    startScene(lines, slow ?? isSlowMode)
  }, [startScene, isSlowMode])

  // ---- Toggle slow ----

  const toggleSlow = useCallback(() => {
    const newSlow = !isSlowMode
    setIsSlowMode(newSlow)
    if (speakingLineId) {
      // Re-schedule from current line
      const lines = linesRef.current
      const idx = lines.findIndex((l) => l.line_id === speakingLineId)
      if (idx >= 0) {
        startScene(lines.slice(idx), newSlow)
      }
    }
  }, [isSlowMode, speakingLineId, startScene])

  return {
    startScene,
    cancelScene,
    replayScene,
    toggleSlow,
    speakingLineId,
    isSlowMode,
    isLoading,
  }
}
