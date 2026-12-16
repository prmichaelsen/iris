/**
 * TranslateSwap — per-paragraph EN/DE toggle for iris assistant turns.
 *
 * TranslateSwapBlock wraps any German text block. When the user taps the
 * circular refresh-cw icon it fetches /api/translate-swap (D1-cached), swaps
 * the display to English, and makes each word tappable. Tapping a word opens
 * a popover with the German equivalent, base form, article, alternates, and
 * grammar hint.
 *
 * Text with multiple paragraphs (separated by \n\n) renders each paragraph
 * with its own independent toggle so the user can translate one paragraph at
 * a time.
 *
 * Uses the shared `usePopoverPosition` hook from WordHoverText for edge-aware
 * floating-popover geometry.
 */
import { useState, useRef, useEffect, useCallback } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { WordHoverText, usePopoverPosition, claimPopover, useWordPopoverTrigger } from './WordHoverText'
import { InlineSpinner } from './InlineSpinner'

// ---- Shared types (mirror of worker/index.ts — not imported from worker) ----

export interface WordMapEntry {
  english_word: string
  german_word: string
  german_form: string
  german_article: string | null
  alternates: string[]
  not_in_sentence: boolean
  not_in_sentence_reason: string | null
  hint: string | null
}

export interface TranslateSwapResult {
  english: string
  word_map: WordMapEntry[] | null // null = Phase 1 only; Phase 2 word map pending
}

// ---- Session-scoped memory cache ----
// D1 is the persistent cache; this avoids redundant fetches in one session.
const swapSessionCache = new Map<string, TranslateSwapResult>()

// ---- Public component ----

interface TranslateSwapBlockProps {
  text: string
  lang: string
  messageId?: string
  blockIndex: number
  /** Drawn right after the last word (e.g. the cut-off dash), before the swap button. */
  trailing?: ReactNode
}

/**
 * Wraps a text block from an assistant turn with an EN/DE toggle.
 *
 * Falls back to plain `<WordHoverText>` when:
 *   - `messageId` is not yet known (partial/streaming turn)
 *   - `lang` is not 'de' (translate-swap is currently German-only)
 */
// Normalize ISO-639-2 (deu) to ISO-639-1 (de) for translate-swap.
// The iris languages list uses 3-letter codes; translate-swap only supports German.
function isGermanLang(lang: string): boolean {
  return lang === 'de' || lang === 'deu'
}

export function TranslateSwapBlock({ text, lang, messageId, blockIndex, trailing }: TranslateSwapBlockProps) {
  if (!messageId || !isGermanLang(lang)) {
    return <><WordHoverText text={text} lang={lang} />{trailing}</>
  }
  // Split by paragraph breaks so each paragraph gets its own swap icon.
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  if (paras.length > 1) {
    return (
      <>
        {paras.map((para, i) => (
          <div key={i} className="translate-swap-para">
            <TranslateSwapBlockInner
              text={para}
              lang={lang}
              messageId={messageId}
              blockIndex={blockIndex}
              paraIndex={i}
              trailing={i === paras.length - 1 ? trailing : undefined}
            />
          </div>
        ))}
      </>
    )
  }
  return (
    <TranslateSwapBlockInner
      text={text}
      lang={lang}
      messageId={messageId}
      blockIndex={blockIndex}
      paraIndex={0}
      trailing={trailing}
    />
  )
}

function TranslateSwapBlockInner({
  text,
  lang,
  messageId,
  blockIndex,
  paraIndex,
  trailing,
}: {
  text: string
  lang: string
  messageId: string
  blockIndex: number
  paraIndex: number
  trailing?: ReactNode
}) {
  // Cache key: stable per-text, so paragraph splits each get independent cache.
  const cacheKey = `${messageId}:${blockIndex}:${paraIndex}`
  const [mode, setMode] = useState<'original' | 'english'>('original')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [swapData, setSwapData] = useState<TranslateSwapResult | null>(
    () => swapSessionCache.get(cacheKey) ?? null,
  )

  const fetchWordMap = async (normalizedLang: string) => {
    // Fire immediately after Phase 1 to retrieve the word map generated in background.
    // Does not set loading state — word map arrival is a silent upgrade.
    try {
      const res = await fetch(
        `/api/translate-swap/word-map?text=${encodeURIComponent(text)}&message_id=${encodeURIComponent(messageId)}&block_index=${blockIndex}&lang=${encodeURIComponent(normalizedLang)}`,
        { credentials: 'include' },
      )
      if (!res.ok) return // silent — word map is optional enhancement
      const data = (await res.json()) as { word_map: WordMapEntry[] | null }
      if (!data.word_map) return
      setSwapData((prev) => {
        if (!prev) return prev
        const updated = { ...prev, word_map: data.word_map }
        swapSessionCache.set(cacheKey, updated)
        return updated
      })
    } catch {
      // Ignore — word map failure doesn't break the translation
    }
  }

  const fetchTranslation = async () => {
    setLoading(true)
    setError(null)
    try {
      const normalizedLang = lang === 'deu' ? 'de' : lang
      // Pass the text directly — server uses text as content, caches by text
      // hash. This avoids message_id/block_index lookup issues and works for
      // paragraph-level splits where there's no unique block_index.
      const res = await fetch(
        `/api/translate-swap?text=${encodeURIComponent(text)}&message_id=${encodeURIComponent(messageId)}&block_index=${blockIndex}&lang=${encodeURIComponent(normalizedLang)}`,
        { credentials: 'include' },
      )
      if (!res.ok) {
        const j = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(j?.error ?? `HTTP ${res.status}`)
      }
      const data = (await res.json()) as TranslateSwapResult
      swapSessionCache.set(cacheKey, data)
      setSwapData(data)
      setMode('english')
      // If word map is not yet ready (Phase 1 only), fetch it in the background.
      if (!data.word_map) {
        fetchWordMap(normalizedLang)
      }
    } catch (e) {
      const raw = e instanceof Error ? e.message : ''
      // Map known error codes to user-friendly messages.
      let msg = 'Translation failed'
      if (raw.startsWith('translation failed:')) {
        msg = 'Could not translate — tap to retry'
      } else if (raw === '404' || raw === 'message not found') {
        msg = 'Message not found — reload the page and try again'
      } else if (raw === '401' || raw === 'unauthorized') {
        msg = 'Please sign in to translate'
      }
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  const toggle = () => {
    if (mode === 'english') {
      setMode('original')
      return
    }
    if (swapData) {
      setMode('english')
      return
    }
    fetchTranslation()
  }

  const retry = (e: React.MouseEvent) => {
    e.stopPropagation()
    setSwapData(null)
    fetchTranslation()
  }

  return (
    <span className="translate-swap-block">
      {mode === 'original'
        ? <WordHoverText text={text} lang={lang} />
        : swapData
          ? swapData.word_map
            ? <EnglishTokens text={swapData.english} wordMap={swapData.word_map} />
            : <span>{swapData.english}</span>
          : null}
      {trailing}
      {/*
        * Zero-height anchor keeps the button center on the x-height
        * midpoint without stretching the line box. The button is
        * pulled up by half its own height (top: -15px in CSS) to
        * visually center on the anchor point.
        */}
      <span className="translate-swap-btn-anchor">
        <button
          className={`translate-swap-btn${mode === 'english' ? ' active' : ''}`}
          onClick={toggle}
          disabled={loading}
          title={mode === 'english' ? 'Show German' : 'Translate to English'}
          aria-label={loading ? 'Translating…' : mode === 'english' ? 'Switch to German' : 'Translate to English'}
          aria-busy={loading}
        >
          {loading
            ? <InlineSpinner size={17} />
            : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
          }
        </button>
      </span>
      {/* Error state only — loading is indicated by the spinner in the button alone. */}
      {error && (
        <span className="translate-swap-status translate-swap-status-error">
          <span>{error}</span>
          <button className="translate-swap-retry" onClick={retry} aria-label="Retry translation">
            Retry
          </button>
        </span>
      )}
    </span>
  )
}

// ---- English text tokenizer ----

type Token =
  | { kind: 'word'; text: string }
  | { kind: 'space'; text: string }
  | { kind: 'punct'; text: string }

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  // Words: runs of letters including apostrophes (don't, I'm) and hyphens.
  const re = /(\s+)|([A-Za-z']+(?:-[A-Za-z']+)*)|([^A-Za-z'\s]+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match[1]) tokens.push({ kind: 'space', text: match[1] })
    else if (match[2]) tokens.push({ kind: 'word', text: match[2] })
    else if (match[3]) tokens.push({ kind: 'punct', text: match[3] })
  }
  return tokens
}

function EnglishTokens({ text, wordMap }: { text: string; wordMap: WordMapEntry[] }) {
  const byKey = new Map(wordMap.map((e) => [e.english_word.toLowerCase(), e]))
  const tokens = tokenize(text)

  return (
    <>
      {tokens.map((t, i) => {
        if (t.kind !== 'word') return <span key={i}>{t.text}</span>
        const entry = byKey.get(t.text.toLowerCase())
        if (!entry || entry.not_in_sentence) return <span key={i}>{t.text}</span>
        return <EnglishWordToken key={i} word={t.text} entry={entry} />
      })}
    </>
  )
}

// ---- Tappable English word with German-mapping popover ----
//
// Uses useWordPopoverTrigger from WordHoverText.tsx — the same hook as WordToken —
// so hover/click/pin behavior is guaranteed identical for German and English cards.

function EnglishWordToken({ word, entry }: { word: string; entry: WordMapEntry }) {
  const [open, setOpen] = useState(false)
  const spanRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const releaseClaim = useRef<(() => void) | null>(null)
  // Ref to trigger controls; wired synchronously after useWordPopoverTrigger call.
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

  const openPopover = (_pin: boolean) => {
    // pin is already set by the hook's handleClick before calling onOpen.
    releaseClaim.current?.()
    releaseClaim.current = claimPopover(closePopover)
    setOpen(true)
  }

  const trigger = useWordPopoverTrigger(open, openPopover, closePopover)
  // Synchronous wire: both are stable (useCallback + useState setter).
  triggerCtlRef.current = { cancelTimers: trigger.cancelTimers, setPinned: trigger.setPinned }

  const pos = usePopoverPosition(open, spanRef, popoverRef, closePopover)

  // Unmount cleanup.
  useEffect(() => () => { releaseClaim.current?.() }, [])

  // Outside click closes a pinned popover.
  useEffect(() => {
    if (!open) return
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target as Node
      if (spanRef.current?.contains(target)) return
      if (popoverRef.current?.contains(target)) return
      closePopover()
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [open, closePopover])

  const headline = entry.german_article
    ? `${entry.german_article} ${entry.german_form}`
    : entry.german_form
  const usedDiffers = entry.german_word !== entry.german_form

  return (
    <span
      ref={spanRef}
      className="english-word-token"
      {...trigger.spanProps}
      role="button"
      tabIndex={0}
      aria-expanded={open}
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
          {...trigger.popoverProps}
        >
          <div className="word-popover-header">
            <span className="word-popover-lemma">
              <strong>{headline}</strong>
            </span>
          </div>
          {usedDiffers && (
            <div className="word-popover-gloss">
              in sentence: <em>{entry.german_word}</em>
            </div>
          )}
          {entry.alternates.length > 0 && (
            <div className="word-popover-gloss">
              also: {entry.alternates.join(', ')}
            </div>
          )}
          {entry.hint && (
            <div className="word-popover-example">
              <div className="example-en">{entry.hint}</div>
            </div>
          )}
        </span>,
        document.body,
      )}
    </span>
  )
}
