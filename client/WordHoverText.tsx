import { useState, useRef, useEffect, useLayoutEffect, useCallback, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { InlineSpinner } from './InlineSpinner'
import { playBlob, stopActivePlayback, unlockAudioPlayback, type PlaybackHandle } from './audio'

/**
 * Module-level word TTS cache.
 * Persists for the app session so the same word is never fetched twice.
 * Keyed by the display word (lemma with article, e.g. "die Tüte", "fahren").
 */
export const wordTtsCache = new Map<string, Blob>()

/**
 * Wraps a block of text so each word can be hovered/tapped to show
 * a translation popover. Words are tokenized client-side; punctuation
 * is preserved verbatim. Only applies to assistant (Iris/character) messages.
 *
 * Behavior:
 *   - Hover on desktop (150ms delay open, 200ms grace close), tap on mobile
 *   - Click/tap pins the popover (stays open on mouse leave)
 *   - Single popover visible at a time, app-wide (global singleton)
 *   - Escape key and outside click close the active popover
 *   - Client-side cache for repeated lookups in the same session
 *   - Graceful loading / error states
 */

// ---- Global singleton: at most one word popover open at a time ----
// Both WordToken (here) and EnglishWordToken (TranslateSwap.tsx) use this
// so hovering across German words and English-mapped words never stacks.

let _activeClose: (() => void) | null = null

/**
 * Register the close callback for a newly opened popover.
 * Automatically closes any previously open popover first.
 * Returns a cleanup function; call it when the popover closes.
 */
export function claimPopover(onClose: () => void): () => void {
  // Close previous (if different from the new one)
  if (_activeClose && _activeClose !== onClose) _activeClose()
  _activeClose = onClose
  return () => {
    if (_activeClose === onClose) _activeClose = null
  }
}

/** For test isolation: reset singleton state between test cases. */
export function resetPopoverSingleton(): void {
  _activeClose = null
}

// ---- Word study callback singleton ----
// Registered by App.tsx so the popover can open the full-screen study view
// without creating a hard import cycle (App imports WordHoverText, not vice versa).

let _openWordStudy: ((def: WordDefinition) => void) | null = null

/**
 * Register the callback that opens the word study view.
 * Called once from App.tsx on mount.
 */
export function registerWordStudyCallback(cb: (def: WordDefinition) => void): void {
  _openWordStudy = cb
}

/** For test isolation. */
export function resetWordStudyCallback(): void {
  _openWordStudy = null
}

// Global Escape key listener — set up once per module load.
// Uses capture so it fires even when a child called stopPropagation.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && _activeClose) _activeClose()
  }, true)
}

// ---- Shared hover + click + pin trigger hook ----

/**
 * Shared hover + click + pin trigger logic for word popovers.
 * Both WordToken (German) and EnglishWordToken (TranslateSwap.tsx English)
 * MUST use this hook so their open/close trigger behavior is guaranteed
 * identical and cannot diverge.
 *
 * Desktop:
 *   - Mouse enter → 150 ms delay → open (unpinned)
 *   - Mouse leave → 200 ms grace → close (unless pinned; grace cancelled if
 *     pointer enters the popover itself — via popoverProps.onMouseEnter)
 *   - Click → open+pin if closed; pin if open+unpinned; close if pinned
 *
 * Touch:
 *   - Tap (click event) → open+pin if closed; close if pinned
 *
 * Usage:
 *   const trigger = useWordPopoverTrigger(open, openPopover, closePopover)
 *   // In closePopover (registered with singleton):
 *   //   trigger.cancelTimers()
 *   //   trigger.setPinned(false)
 *   <span {...trigger.spanProps}>
 *     {open && <span {...trigger.popoverProps}>…</span>}
 *   </span>
 *
 * Returns:
 *   pinned         Whether the popover is currently pinned.
 *   setPinned      Call setPinned(false) from your external-close handler.
 *   cancelTimers   Call cancelTimers() from your external-close handler.
 *   spanProps      Spread onto the trigger <span> (onMouseEnter/Leave/Click).
 *   popoverProps   Spread onto the floating popover so the leave timer is
 *                  cancelled when the pointer moves into the popover.
 */
export function useWordPopoverTrigger(
  isOpen: boolean,
  onOpen: (pin: boolean) => void,
  onClose: () => void,
) {
  const [pinned, setPinned] = useState(false)
  const hoverTimerRef = useRef<number | null>(null)
  const leaveTimerRef = useRef<number | null>(null)

  // Mirror latest values in a ref so the event handlers below always read
  // current state without needing to be re-created on every render.
  // Synchronous assignment in render body is safe: by the time any async
  // timer callback fires, the commit has completed and the ref is current.
  const stateRef = useRef({ isOpen, pinned, onOpen, onClose })
  stateRef.current = { isOpen, pinned, onOpen, onClose }

  // Stable: only touches refs, no captured state.
  const cancelTimers = useCallback(() => {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    if (leaveTimerRef.current != null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }, [])

  useEffect(() => () => cancelTimers(), [cancelTimers])

  // Event handlers read exclusively from stateRef.current — no stale closures.
  // Recreated on each render (intentional; cheaper than useCallback chains for DOM events).

  const beginHover = () => {
    const s = stateRef.current
    if (leaveTimerRef.current != null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
    if (s.isOpen || hoverTimerRef.current != null) return
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      stateRef.current.onOpen(false)
    }, 150)
  }

  const endHover = () => {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    if (stateRef.current.pinned) return
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      stateRef.current.onClose()
    }, 200)
  }

  const cancelLeaveTimer = () => {
    if (leaveTimerRef.current != null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }

  const handleClick = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault()
    const s = stateRef.current
    if (!s.isOpen) {
      // Apply pin before calling onOpen so the popover opens already pinned.
      setPinned(true)
      s.onOpen(true)
    } else if (!s.pinned) {
      setPinned(true)
    } else {
      s.onClose()
    }
  }

  return {
    pinned,
    setPinned,
    cancelTimers,
    spanProps: {
      onMouseEnter: beginHover,
      onMouseLeave: endHover,
      onClick: handleClick as (e: React.MouseEvent) => void,
    },
    popoverProps: {
      onMouseEnter: cancelLeaveTimer,
      onMouseLeave: endHover,
    },
  }
}

export interface WordDefinition {
  lemma: string
  article: string | null
  gloss: string
  cefr_level: string | null
  example_de: string | null
  example_en: string | null
  example_de_2?: string | null
  example_en_2?: string | null
  dialect_note?: string | null
  source?: string
  error?: string
}

const cache = new Map<string, WordDefinition>()

async function lookupWord(word: string, lang: string): Promise<WordDefinition> {
  const key = `${word.toLowerCase()}::${lang}`
  const hit = cache.get(key)
  if (hit) return hit
  const res = await fetch(`/api/word?q=${encodeURIComponent(word)}&lang=${lang}`, {
    credentials: 'include',
  })
  const data = (await res.json()) as WordDefinition
  cache.set(key, data)
  return data
}

type Token =
  | { kind: 'word'; text: string }
  | { kind: 'space'; text: string }
  | { kind: 'punct'; text: string }

function tokenize(text: string): Token[] {
  // Split preserving whitespace, then classify each piece.
  // Leading/trailing punctuation is split off so the word itself is clean.
  const tokens: Token[] = []
  // Match: runs of whitespace, runs of word-chars (incl. German umlauts),
  // or single punctuation chars.
  const re = /(\s+)|([A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*)|([^A-Za-zÄÖÜäöüß\s]+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match[1]) tokens.push({ kind: 'space', text: match[1] })
    else if (match[2]) tokens.push({ kind: 'word', text: match[2] })
    else if (match[3]) tokens.push({ kind: 'punct', text: match[3] })
  }
  return tokens
}

export function WordHoverText({ text, lang }: { text: string; lang: string }) {
  const tokens = tokenize(text)

  // Bug 7 fix: prefetch all word definitions in the background so the first
  // tap on any word shows the definition instantly rather than showing
  // "Looking up..." for a noticeable moment. Fires 150ms after render to
  // avoid blocking the initial paint.
  useEffect(() => {
    const timer = setTimeout(() => {
      const unique = new Set<string>()
      for (const t of tokens) {
        if (t.kind === 'word') unique.add(t.text.toLowerCase())
      }
      for (const word of unique) {
        const key = `${word}::${lang}`
        if (!cache.has(key)) {
          lookupWord(word, lang).catch(() => {/* prefetch; ignore errors */})
        }
      }
    }, 150)
    return () => clearTimeout(timer)
  }, [text, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {tokens.map((t, i) => {
        if (t.kind === 'word') return <WordToken key={i} word={t.text} lang={lang} />
        return <span key={i}>{t.text}</span>
      })}
    </>
  )
}

export const VIEWPORT_MARGIN = 8
export const BUBBLE_GAP = 6
export const ARROW_HALF_WIDTH = 6
export const ARROW_EDGE_PADDING = 12

export type PopoverPos = {
  left: number
  top: number
  arrowLeft: number
  placement: 'above' | 'below'
}

/**
 * Shared hook: computes and tracks the position of a floating popover anchored
 * to a span. Handles scroll, resize, and viewport clamping. Returns `null` when
 * the popover is closed or not yet positioned.
 *
 * @param open         Whether the popover is currently visible.
 * @param anchorRef    Ref to the anchor element (the word span).
 * @param contentRef   Ref to the popover element.
 * @param onOffScreen  Called when the anchor scrolls fully off-screen.
 * @param extraDeps    Additional deps that force a position recompute (e.g. loading state).
 */
export function usePopoverPosition(
  open: boolean,
  anchorRef: RefObject<Element | null>,
  contentRef: RefObject<Element | null>,
  onOffScreen: () => void,
  extraDeps: unknown[] = [],
): PopoverPos | null {
  const [pos, setPos] = useState<PopoverPos | null>(null)

  // Store onOffScreen in a ref so changing it doesn't retrigger the layout effect.
  const onOffScreenRef = useRef(onOffScreen)
  useEffect(() => { onOffScreenRef.current = onOffScreen })

  useLayoutEffect(() => {
    if (!open) return

    let rafId: number | null = null
    const recompute = () => {
      rafId = null
      const anchor = anchorRef.current
      const bubble = contentRef.current
      if (!anchor || !bubble) return

      const aRect = anchor.getBoundingClientRect()
      const bRect = bubble.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const vh = document.documentElement.clientHeight

      if (aRect.bottom < 0 || aRect.top > vh) {
        onOffScreenRef.current()
        return
      }

      const wordCenterX = aRect.left + aRect.width / 2
      const desiredLeft = wordCenterX - bRect.width / 2
      const left = Math.max(VIEWPORT_MARGIN, Math.min(desiredLeft, vw - bRect.width - VIEWPORT_MARGIN))

      const spaceAbove = aRect.top
      const spaceBelow = vh - aRect.bottom
      const needed = bRect.height + BUBBLE_GAP + VIEWPORT_MARGIN
      const placement: 'above' | 'below' =
        spaceAbove >= needed || spaceAbove >= spaceBelow ? 'above' : 'below'
      const top =
        placement === 'above'
          ? aRect.top - bRect.height - BUBBLE_GAP
          : aRect.bottom + BUBBLE_GAP

      const arrowLeft =
        Math.max(ARROW_EDGE_PADDING, Math.min(wordCenterX - left, bRect.width - ARROW_EDGE_PADDING)) -
        ARROW_HALF_WIDTH

      setPos({ left, top, arrowLeft, placement })
    }

    const schedule = () => {
      if (rafId != null) return
      rafId = window.requestAnimationFrame(recompute)
    }

    recompute()

    window.addEventListener('scroll', schedule, { passive: true, capture: true })
    window.addEventListener('resize', schedule)
    const vv = window.visualViewport
    vv?.addEventListener('scroll', schedule)
    vv?.addEventListener('resize', schedule)

    let ro: ResizeObserver | null = null
    if (contentRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule)
      ro.observe(contentRef.current)
    }

    return () => {
      if (rafId != null) window.cancelAnimationFrame(rafId)
      window.removeEventListener('scroll', schedule, { capture: true } as any)
      window.removeEventListener('resize', schedule)
      vv?.removeEventListener('scroll', schedule)
      vv?.removeEventListener('resize', schedule)
      ro?.disconnect()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ...extraDeps])

  return pos
}

/**
 * WordToken — a single tappable word span with popover.
 *
 * Exported so non-tokenizing callers (e.g. flashcard headwords) can wrap
 * a full display string in one tap target while looking up a different key.
 *
 * Props:
 *   word    — the lookup key passed to /api/word (should be the base lemma)
 *   lang    — language code, e.g. 'de'
 *   display — optional display text; defaults to `word`
 */
export function WordToken({ word, lang, display }: { word: string; lang: string; display?: string }) {
  const [open, setOpen] = useState(false)
  const [def, setDef] = useState<WordDefinition | null>(null)
  const [loading, setLoading] = useState(false)
  const [wordPlaying, setWordPlaying] = useState(false)
  const wordPlaybackRef = useRef<PlaybackHandle | null>(null)
  const spanRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const releaseClaim = useRef<(() => void) | null>(null)
  // Ref to trigger controls; wired synchronously after useWordPopoverTrigger call.
  // Allows closePopover (empty-dep useCallback) to call trigger.cancelTimers and
  // trigger.setPinned without capturing them as reactive deps.
  const triggerCtlRef = useRef<{ cancelTimers: () => void; setPinned: (v: boolean) => void }>({
    cancelTimers: () => {},
    setPinned: () => {},
  })

  // Stable close: registered in global singleton. Reads from refs only → empty deps safe.
  const closePopover = useCallback(() => {
    triggerCtlRef.current.cancelTimers()
    triggerCtlRef.current.setPinned(false)
    setOpen(false)
    releaseClaim.current?.()
    releaseClaim.current = null
  }, [])

  // Open: not stable (closes over def/loading/word/lang). Stored in stateRef inside
  // useWordPopoverTrigger so it's always current when called from a timer.
  const openPopover = (_pin: boolean) => {
    // pin is already set by the hook's handleClick before calling onOpen.
    releaseClaim.current?.()
    releaseClaim.current = claimPopover(closePopover)
    setOpen(true)
    if (!def && !loading) {
      setLoading(true)
      lookupWord(word, lang)
        .then((d) => setDef(d))
        .catch(() => setDef({ lemma: word, article: null, gloss: 'lookup failed', cefr_level: null, example_de: null, example_en: null, example_de_2: null, example_en_2: null, error: 'lookup_failed' }))
        .finally(() => setLoading(false))
    }
  }

  const trigger = useWordPopoverTrigger(open, openPopover, closePopover)
  // Synchronous wire: cancelTimers (empty-dep useCallback) and setPinned (stable useState
  // setter) are both stable refs — this assignment is safe in the render body.
  triggerCtlRef.current = { cancelTimers: trigger.cancelTimers, setPinned: trigger.setPinned }

  const pos = usePopoverPosition(open, spanRef, popoverRef, closePopover, [def, loading])

  // Unmount cleanup: release singleton claim if still held.
  useEffect(() => () => {
    releaseClaim.current?.()
  }, [])

  // Outside click closes a pinned popover.
  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (spanRef.current?.contains(target)) return
      if (popoverRef.current?.contains(target)) return
      closePopover()
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [open, closePopover])

  return (
    <span
      ref={spanRef}
      className="word-token"
      {...trigger.spanProps}
      role="button"
      tabIndex={0}
    >
      {display ?? word}
      {open && createPortal(
        <span
          ref={popoverRef}
          className={`word-popover word-popover-${pos?.placement ?? 'above'}`}
          style={{
            position: 'fixed',
            left: pos?.left ?? -9999,
            top: pos?.top ?? -9999,
            ['--arrow-left' as any]: `${pos?.arrowLeft ?? 0}px`,
          }}
          {...trigger.popoverProps}
        >
          {loading && (
            <span className="word-popover-loading">
              <InlineSpinner size={12} />
              <span>Looking up…</span>
            </span>
          )}
          {!loading && def && (
            <>
              <div className="word-popover-header">
                <span className="word-popover-lemma">
                  {def.article ? `${def.article} ` : ''}
                  <strong>{def.lemma}</strong>
                </span>
                {def.cefr_level && (
                  <span className={`word-popover-cefr cefr-${def.cefr_level.toLowerCase()}`}>
                    {def.cefr_level}
                  </span>
                )}
                {/* Word pronunciation play button */}
                <button
                  type="button"
                  className="word-play word-play-popover"
                  aria-label={wordPlaying ? `Pause ${def.lemma}` : `Play ${def.lemma}`}
                  onClick={async (e) => {
                    e.stopPropagation()
                    await unlockAudioPlayback()
                    if (wordPlaying && wordPlaybackRef.current) {
                      if (wordPlaybackRef.current.playing) {
                        wordPlaybackRef.current.pause()
                      } else {
                        wordPlaybackRef.current.resume()
                      }
                      return
                    }
                    const displayWord = `${def.article ? def.article + ' ' : ''}${def.lemma}`
                    let blob = wordTtsCache.get(displayWord)
                    if (!blob) {
                      try {
                        const r = await fetch(`/api/tts?word=${encodeURIComponent(displayWord)}`)
                        if (r.ok) {
                          blob = await r.blob()
                          wordTtsCache.set(displayWord, blob)
                        }
                      } catch { return }
                    }
                    if (!blob) return
                    stopActivePlayback()
                    try {
                      const handle = await playBlob(blob)
                      wordPlaybackRef.current = handle
                      setWordPlaying(true)
                      handle.done.then(() => {
                        if (wordPlaybackRef.current === handle) {
                          wordPlaybackRef.current = null
                          setWordPlaying(false)
                        }
                      })
                    } catch { /* ignore */ }
                  }}
                >
                  {wordPlaying ? (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
                    </svg>
                  ) : (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <polygon points="5,3 19,12 5,21"/>
                    </svg>
                  )}
                </button>
              </div>
              {def.dialect_note && (
                <div className="word-popover-dialect-note">{def.dialect_note}</div>
              )}
              <div className="word-popover-gloss">{def.gloss}</div>
              {def.example_de && (
                <div className="word-popover-example">
                  <div className="example-de">{def.example_de}</div>
                  {def.example_en && <div className="example-en">{def.example_en}</div>}
                </div>
              )}
              {!def.error && (
                <div className="word-popover-footer">
                  <button
                    type="button"
                    className="word-popover-learn-more"
                    onClick={() => { _openWordStudy?.(def); _activeClose?.() }}
                    tabIndex={0}
                  >
                    Learn more
                  </button>
                  <button
                    type="button"
                    className="word-popover-add-icon"
                    aria-label={`Study ${def.lemma}`}
                    onClick={() => { _openWordStudy?.(def); _activeClose?.() }}
                    tabIndex={0}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                      aria-hidden="true">
                      <path d="M12 5v14M5 12h14"/>
                    </svg>
                  </button>
                </div>
              )}
            </>
          )}
        </span>,
        document.body,
      )}
    </span>
  )
}
