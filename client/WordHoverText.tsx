import { useState, useRef, useEffect, useLayoutEffect, useCallback, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { InlineSpinner } from './InlineSpinner'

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

// Global Escape key listener — set up once per module load.
// Uses capture so it fires even when a child called stopPropagation.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && _activeClose) _activeClose()
  }, true)
}

interface WordDefinition {
  lemma: string
  article: string | null
  gloss: string
  cefr_level: string | null
  example_de: string | null
  example_en: string | null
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

function WordToken({ word, lang }: { word: string; lang: string }) {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [def, setDef] = useState<WordDefinition | null>(null)
  const [loading, setLoading] = useState(false)
  const spanRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const hoverTimerRef = useRef<number | null>(null)
  const leaveTimerRef = useRef<number | null>(null)
  // Holds the release function returned by claimPopover; called when this popover closes.
  const releaseClaim = useRef<(() => void) | null>(null)

  // Stable close function. All timers, state, and claim release live here.
  // Registered in the global singleton so any OTHER popover opening calls it.
  const closePopover = useCallback(() => {
    if (hoverTimerRef.current) { window.clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null }
    if (leaveTimerRef.current) { window.clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
    setOpen(false)
    setPinned(false)
    releaseClaim.current?.()
    releaseClaim.current = null
  }, []) // empty deps: setOpen/setPinned are stable; refs are mutable but stable references

  const pos = usePopoverPosition(open, spanRef, popoverRef, closePopover, [def, loading])

  // Unmount cleanup: release singleton claim if still held.
  useEffect(() => () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current)
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current)
    releaseClaim.current?.()
  }, [])

  const openPopover = (pin = false) => {
    // Register with singleton (closes any other open popover).
    releaseClaim.current?.()
    releaseClaim.current = claimPopover(closePopover)
    setOpen(true)
    if (pin) setPinned(true)
    if (!def && !loading) {
      setLoading(true)
      lookupWord(word, lang)
        .then((d) => setDef(d))
        .catch(() => setDef({ lemma: word, article: null, gloss: 'lookup failed', cefr_level: null, example_de: null, example_en: null, error: 'lookup_failed' }))
        .finally(() => setLoading(false))
    }
  }

  // Desktop: hover opens after 150ms, closes after 200ms grace period.
  const beginHover = () => {
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
    if (open || hoverTimerRef.current) return
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null
      openPopover(false) // hover → not pinned
    }, 150)
  }

  const endHover = () => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = null
    }
    if (pinned) return // pinned: stay open on mouse leave
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      closePopover()
    }, 200)
  }

  // Click/tap: opens+pins if closed, pins if open-but-not-pinned, closes if pinned.
  // Also handles touch (no hover on mobile → tap toggles directly).
  const handleClick = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault()
    if (!open) {
      openPopover(true)
    } else if (!pinned) {
      setPinned(true)
    } else {
      closePopover()
    }
  }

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
      onMouseEnter={beginHover}
      onMouseLeave={endHover}
      onClick={handleClick}
      role="button"
      tabIndex={0}
    >
      {word}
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
          onMouseEnter={() => {
            // Cancel leave timer when pointer moves into the popover itself.
            if (leaveTimerRef.current) { window.clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
          }}
          onMouseLeave={endHover}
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
              </div>
              <div className="word-popover-gloss">{def.gloss}</div>
              {def.example_de && (
                <div className="word-popover-example">
                  <div className="example-de">{def.example_de}</div>
                  {def.example_en && <div className="example-en">{def.example_en}</div>}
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
