/**
 * Full-screen word study view.
 *
 * Triggered when the user taps "Learn more" in the word popover.
 * Rendered via createPortal in App.tsx so it sits above everything.
 *
 * Data sources:
 *   - WordDefinition prop: gloss, CEFR, examples (already fetched by popover)
 *   - GET /api/word-forms: inflection tables (Claude-generated, D1-cached)
 *   - GET/POST/DELETE /api/study-list: study list membership
 *
 * Form-string conventions (matches preview.html):
 *   *word          → irregular highlight (amber .irr)
 *   **word** rest  → bold auxiliary
 *   plain text     → regular form
 *
 * Inflection data: Wiktionary contributors, via kaikki.org (CC BY-SA 4.0).
 * https://kaikki.org/dewiktionary/rawdata.html
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { FullScreenTopBar } from './FullScreenTopBar'
import { GermanText } from './GermanText'
import { wordTtsCache } from './WordHoverText'
import type { WordDefinition } from './WordHoverText'
import type { WordForms, WordFormTab } from '../worker/word-forms'
import { playBlob, stopActivePlayback, unlockAudioPlayback, type PlaybackHandle } from './audio'
import { PlayButton } from './PlayButton'

// ---- Icons ----

function IconPlus() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14"/>
    </svg>
  )
}

function IconCheck() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7"/>
    </svg>
  )
}

function IconCircleCheck() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
      <path d="M22 4L12 14.01l-3-3"/>
    </svg>
  )
}

// ---- Relative time helper ----

function relativeTime(unixSec: number): string {
  const diff = Math.floor((Date.now() / 1000 - unixSec) / 86400)
  if (diff === 0) return 'today'
  if (diff === 1) return 'yesterday'
  if (diff < 7) return `${diff} days ago`
  if (diff < 14) return 'last week'
  return `${Math.floor(diff / 7)} weeks ago`
}

// ---- Form-string rendering ----

/**
 * Convert a raw form string to safe React nodes.
 *   **word** rest  → <b>word</b> rest
 *   *word          → <span class="irr">word</span>
 */
function FormCell({ raw }: { raw: string }) {
  // Split on **…** and *…  tokens
  const parts: React.ReactNode[] = []
  // Replace **bold** first, then *irr
  const processed = raw
    .replace(/\*\*(.+?)\*\*/g, '\x00bold\x01$1\x01')
    .replace(/\*(\S+)/g, '\x00irr\x01$1\x01')

  const tokens = processed.split('\x00')
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.startsWith('bold\x01')) {
      const inner = t.slice(5, t.lastIndexOf('\x01'))
      parts.push(<b key={i}>{inner}</b>)
      const after = t.slice(t.lastIndexOf('\x01') + 1)
      if (after) parts.push(after)
    } else if (t.startsWith('irr\x01')) {
      const inner = t.slice(4, t.lastIndexOf('\x01'))
      parts.push(<span key={i} className="word-study-irr">{inner}</span>)
      const after = t.slice(t.lastIndexOf('\x01') + 1)
      if (after) parts.push(after)
    } else {
      parts.push(t)
    }
  }
  return <>{parts}</>
}

/** Returns true if any form in the tab has an irregular (*) marker */
function tabHasHighlights(tab: WordFormTab): boolean {
  return tab.rows.some((r) => /(^|\s)\*[^*]/.test(r.form))
}

// ---- Main component ----

// ---- Word progress data ----

export interface WordProgress {
  seen_count: number
  used_count: number
  mastery_pct: number | null
  chapter_name: string | null
  chapter_gloss: string | null
  last_seen_at: number | null
  is_due: boolean
}

export interface WordStudyViewProps {
  def: WordDefinition
  onClose: () => void
  /** Language code (default: 'deu') — used to fetch word progress */
  language?: string
}

export function WordStudyView({ def, onClose, language = 'deu' }: WordStudyViewProps) {
  const overlayRef = useRef<HTMLDivElement>(null)

  // Inflection data
  const [forms, setForms] = useState<WordForms | null | 'loading'>('loading')

  // Study-list state
  const [onStudyList, setOnStudyList] = useState<boolean>(false)
  const [studyBusy, setStudyBusy] = useState(false)
  const [alertShown, setAlertShown] = useState(false)
  const alertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Active tab index
  const [activeTabIdx, setActiveTabIdx] = useState(0)

  // Word pronunciation playback
  const [wordPlaying, setWordPlaying] = useState(false)
  const wordPlaybackRef = useRef<PlaybackHandle | null>(null)

  // Word progress data
  const [wordProgress, setWordProgress] = useState<WordProgress | null | 'loading'>('loading')

  // ---- Fetch forms ----
  useEffect(() => {
    setForms('loading')
    setActiveTabIdx(0)
    const url = `/api/word-forms?q=${encodeURIComponent(def.lemma)}&lang=de`
    fetch(url, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WordForms | null) => setForms(data))
      .catch(() => setForms(null))
  }, [def.lemma])

  // ---- Fetch study-list membership ----
  useEffect(() => {
    fetch('/api/study-list', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { words?: { lemma: string }[] } | null) => {
        if (!data?.words) return
        const lemmaLower = def.lemma.trim().toLowerCase().replace(/[.,!?;:"'()\[\]]/g, '')
        setOnStudyList(data.words.some((w) => w.lemma === lemmaLower))
      })
      .catch(() => {/* ignore */})
  }, [def.lemma])

  // ---- Fetch word progress ----
  useEffect(() => {
    setWordProgress('loading')
    fetch(
      `/api/word-progress?lemma=${encodeURIComponent(def.lemma)}&language=${encodeURIComponent(language)}`,
      { credentials: 'same-origin' },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: WordProgress | null) => setWordProgress(data))
      .catch(() => setWordProgress(null))
  }, [def.lemma, language])

  // ---- Focus trap ----
  useEffect(() => {
    const el = overlayRef.current
    if (!el) return
    const getFocusable = (): HTMLElement[] =>
      Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    getFocusable()[0]?.focus()
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) return
      const first = focusable[0]; const last = focusable[focusable.length - 1]
      if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last.focus() } }
      else { if (document.activeElement === last) { e.preventDefault(); first.focus() } }
    }
    el.addEventListener('keydown', onTab)
    return () => el.removeEventListener('keydown', onTab)
  }, [])

  // ---- Body scroll lock ----
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // ---- Escape key ----
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
  }, [onClose])

  // ---- Study list toggle ----
  const handleStudyToggle = useCallback(async () => {
    if (studyBusy) return
    setStudyBusy(true)
    try {
      if (onStudyList) {
        // Remove
        const r = await fetch('/api/study-list', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lemma: def.lemma }),
        })
        if (r.ok) {
          setOnStudyList(false)
          setAlertShown(false)
          if (alertTimerRef.current) clearTimeout(alertTimerRef.current)
        }
      } else {
        // Add
        const r = await fetch('/api/study-list', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lemma: def.lemma, gloss: def.gloss }),
        })
        if (r.ok) {
          setOnStudyList(true)
          setAlertShown(true)
          if (alertTimerRef.current) clearTimeout(alertTimerRef.current)
          alertTimerRef.current = setTimeout(() => setAlertShown(false), 5000)
        }
      }
    } catch { /* ignore */ }
    finally { setStudyBusy(false) }
  }, [studyBusy, onStudyList, def.lemma, def.gloss])

  // Cleanup alert timer
  useEffect(() => () => {
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current)
  }, [])

  // ---- Tab helpers ----
  const tabs = forms !== 'loading' && forms !== null ? forms.tabs : []
  const activeTab = tabs[activeTabIdx] ?? null

  // Guard: if lemma already starts with the article (e.g. "die Tüte"), don't
  // prepend it again to avoid "die die Tüte".
  const lemmaNormalized = def.lemma.trim()
  const articlePrefix = def.article ? def.article.trim().toLowerCase() : null
  const lemmaAlreadyHasArticle =
    articlePrefix !== null &&
    lemmaNormalized.toLowerCase().startsWith(articlePrefix + ' ')
  const displayTitle =
    def.article && !lemmaAlreadyHasArticle
      ? `${def.article} ${lemmaNormalized}`
      : lemmaNormalized

  const overlay = (
    <div
      ref={overlayRef}
      className="quiz-overlay word-study-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <FullScreenTopBar title="Word details" onClose={onClose} closeLabel="Close word study" />

      <div className="quiz-body word-study-body">
        {/* Title row */}
        <div className="word-study-title-row">
          <PlayButton
            playing={wordPlaying}
            label={wordPlaying ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
            onClick={async () => {
              await unlockAudioPlayback()
              if (wordPlaying && wordPlaybackRef.current) {
                if (wordPlaybackRef.current.playing) {
                  wordPlaybackRef.current.pause()
                } else {
                  wordPlaybackRef.current.resume()
                }
                return
              }
              let blob = wordTtsCache.get(displayTitle)
              if (!blob) {
                try {
                  // POST /api/tts — moved from GET for CSRF protection
                  const r = await fetch('/api/tts', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ word: displayTitle }),
                  })
                  if (r.ok) {
                    blob = await r.blob()
                    wordTtsCache.set(displayTitle, blob)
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
          />
          <h2 className="word-study-lemma" lang="de">{displayTitle}</h2>
          {def.cefr_level && (
            <span className={`word-popover-cefr cefr-${def.cefr_level.toLowerCase()}`}>
              {def.cefr_level}
            </span>
          )}
        </div>
        <div className="word-study-gloss">{def.gloss}</div>

        {/* Tags row */}
        {forms !== 'loading' && forms !== null && forms.tags.length > 0 && (
          <div className="word-study-tags">
            {forms.tags.map((tag, i) => (
              <span key={i} className={`word-study-tag${tag.warn ? ' word-study-tag-warn' : ''}`}>
                {tag.text}
              </span>
            ))}
          </div>
        )}

        {/* Tabs + table */}
        {forms === 'loading' && (
          <div className="word-study-forms-loading" aria-live="polite">Loading inflection…</div>
        )}

        {forms !== 'loading' && forms !== null && tabs.length > 0 && (
          <>
            <div className="word-study-tabs" role="tablist">
              {tabs.map((tab, i) => (
                <button
                  key={tab.name}
                  type="button"
                  role="tab"
                  aria-selected={i === activeTabIdx}
                  onClick={() => setActiveTabIdx(i)}
                  className={`word-study-tab${i === activeTabIdx ? ' word-study-tab-active' : ''}`}
                >
                  {tab.name}
                </button>
              ))}
            </div>

            {activeTab && (
              <>
                <table className="word-study-table" lang="de">
                  <tbody>
                    {activeTab.rows.map((row, i) => (
                      <tr key={i}>
                        <td className="word-study-label">{row.label}</td>
                        <td className="word-study-form"><FormCell raw={row.form} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Highlight tip line — only when tab has highlights and tip doesn't
                    already start with "Highlighted:" */}
                {tabHasHighlights(activeTab) && !activeTab.tip.startsWith('Highlighted:') && (
                  <div className="word-study-tip word-study-highlight-line">
                    {forms?.pos === 'noun'
                      ? 'Highlighted: where the article changes.'
                      : 'Highlighted: forms that don\'t follow the regular pattern.'}
                  </div>
                )}

                {/* Tab tip — guard with trim() so empty strings don't render */}
                {activeTab.tip?.trim() && (
                  <div
                    className="word-study-tip"
                    dangerouslySetInnerHTML={{ __html: activeTab.tip }}
                  />
                )}
              </>
            )}
          </>
        )}

        {/* Examples (up to two) — German text uses tap-to-gloss.
            Use .trim() guards: D1 may store '' (sentinel for "Claude returned
            no second example") or whitespace. Never render an empty block. */}
        {(def.example_de?.trim() || def.example_de_2?.trim()) && (
          <div className="word-study-examples">
            {def.example_de?.trim() && (
              <div className="word-study-example-block">
                <i lang="de"><GermanText text={def.example_de} /></i>
                {def.example_en?.trim() && (
                  <span className="word-study-example-en">{def.example_en}</span>
                )}
              </div>
            )}
            {def.example_de_2?.trim() && (
              <div className="word-study-example-block word-study-example-block-2">
                <i lang="de"><GermanText text={def.example_de_2} /></i>
                {def.example_en_2?.trim() && (
                  <span className="word-study-example-en">{def.example_en_2}</span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Progress block */}
        <div className="word-progress-block" aria-label="Your progress with this word">
          {wordProgress === 'loading' ? null : wordProgress === null ? null : (
            <div className="word-progress-inner">
              {(wordProgress.seen_count === 0 && wordProgress.used_count === 0) ? (
                <span className="word-progress-label">Not started yet</span>
              ) : (
                <>
                  <div className="word-progress-row">
                    <span className="word-progress-stat">
                      <span className="word-progress-num">{wordProgress.seen_count}</span>
                      <span className="word-progress-unit">times seen</span>
                    </span>
                    <span className="word-progress-stat">
                      <span className="word-progress-num">{wordProgress.used_count}</span>
                      <span className="word-progress-unit">times used</span>
                    </span>
                    {wordProgress.mastery_pct !== null && (
                      <span className="word-progress-stat">
                        <span className="word-progress-num">{wordProgress.mastery_pct}%</span>
                        <span className="word-progress-unit">mastery</span>
                      </span>
                    )}
                  </div>
                  <div className="word-progress-meta">
                    {wordProgress.last_seen_at != null && (
                      <span className="word-progress-last">
                        Last seen {relativeTime(wordProgress.last_seen_at)}
                      </span>
                    )}
                    {wordProgress.chapter_name && (
                      <span className="word-progress-chapter">
                        {wordProgress.chapter_name}
                        {wordProgress.chapter_gloss && (
                          <span className="word-progress-chapter-gloss"> · {wordProgress.chapter_gloss}</span>
                        )}
                      </span>
                    )}
                    {wordProgress.is_due && (
                      <span className="word-progress-due">revisit today</span>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Add alert */}
        {alertShown && (
          <div className="word-study-alert" role="status">
            <IconCircleCheck />
            <span>Added &ldquo;{def.lemma}&rdquo; to your study list. Iris will work it into your conversations.</span>
          </div>
        )}

        {/* Add / remove button */}
        <button
          type="button"
          className={`word-study-add-btn${onStudyList ? ' word-study-add-btn-done' : ''}`}
          onClick={handleStudyToggle}
          disabled={studyBusy}
          aria-label={onStudyList ? `Remove ${def.lemma} from study list` : `Add ${def.lemma} to study list`}
        >
          {onStudyList ? <IconCheck /> : <IconPlus />}
          {onStudyList ? ' On your study list' : ' Add to study list'}
        </button>
      </div>
    </div>
  )

  return createPortal(overlay, document.body)
}
