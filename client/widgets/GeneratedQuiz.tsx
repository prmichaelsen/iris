import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
} from '../../shared/types/widgets'

// ---- Icons ----

function IconClose() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>
  )
}

function IconListChecks() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="10" y1="6" x2="21" y2="6"/>
      <line x1="10" y1="12" x2="21" y2="12"/>
      <line x1="10" y1="18" x2="21" y2="18"/>
      <polyline points="3 6 4 7 6 5"/>
      <polyline points="3 12 4 13 6 11"/>
      <polyline points="3 18 4 19 6 17"/>
    </svg>
  )
}

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7f9a6a"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5"/>
    </svg>
  )
}

function IconX() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#c75d3a"
      strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>
  )
}

function IconRotateCcw() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
      <path d="M3 3v5h5"/>
    </svg>
  )
}

/** Amber half-filled circle icon for "almost correct" results.
 *  Left half of circle is filled; right half is outline only.
 *  The vertical diameter acts as the visual divider. */
function IconAlmost() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      {/* Full circle outline */}
      <circle cx="12" cy="12" r="9" fill="none" stroke="#b87a2a" strokeWidth="2" />
      {/* Left half filled: arc counter-clockwise from top (12,3) to bottom (12,21), closed */}
      <path d="M12 3 A9 9 0 0 0 12 21 Z" fill="#b87a2a" />
    </svg>
  )
}

/** Spinner shown while grading is in progress. */
function IconSpinner() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden="true"
      style={{ animation: 'quiz-spin 0.9s linear infinite' }}>
      <circle cx="12" cy="12" r="9" strokeOpacity="0.25"/>
      <path d="M12 3a9 9 0 0 1 9 9"/>
    </svg>
  )
}

// ---- Grading overlay ----

/** Full-screen overlay shown while the server is grading answers (Haiku calls). */
export function QuizGradingOverlay({ widget }: { widget: GeneratedQuizWidget }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const overlay = (
    <div className="quiz-overlay quiz-grading-overlay" role="status" aria-label="Grading quiz">
      <div className="quiz-grading-inner">
        <IconSpinner />
        <span className="quiz-grading-label">Grading…</span>
        <span className="quiz-grading-sub">{shortTitle(widget.title)}</span>
      </div>
    </div>
  )
  return createPortal(overlay, document.body)
}

// ---- Short title ----

/** Truncate quiz title to max 32 chars for compact display in the top bar. */
function shortTitle(title: string, max = 32): string {
  if (title.length <= max) return title
  return title.slice(0, max - 1).trimEnd() + '…' // …
}

// ---- Persistence ----

function saveProgress(widgetId: string, index: number): void {
  try {
    const key = `quiz-progress-${widgetId}`
    localStorage.setItem(key, String(index))
  } catch { /* ignore */ }
}

export function loadProgress(widgetId: string): number {
  try {
    const key = `quiz-progress-${widgetId}`
    const val = localStorage.getItem(key)
    if (val !== null) return Math.max(0, parseInt(val, 10))
  } catch { /* ignore */ }
  return 0
}

function clearProgress(widgetId: string): void {
  try {
    localStorage.removeItem(`quiz-progress-${widgetId}`)
  } catch { /* ignore */ }
}

// ---- Quiz Chat Entry ----

/** Compact inline entry that lives in the chat flow after Iris's line.
 *
 * Layout: part of the iris bubble (no own border).
 * Mobile: stacked — icon+title top row, dim meta, full-width CTA.
 * Desktop (≥480px): body on the left, CTA to the right.
 */
export function QuizChatEntry({
  widget,
  result,
  currentIndex,
  onOpen,
}: {
  widget: GeneratedQuizWidget
  result?: { score: number; total: number } | null
  currentIndex: number
  onOpen: () => void
}) {
  const total = widget.items.length
  // Not started: no result and user is at question 0 with no saved progress.
  const notStarted = !result && currentIndex === 0

  const actionLabel = notStarted ? 'Start quiz' : result ? 'review' : 'continue'
  const ariaLabel = notStarted
    ? `Start quiz: ${widget.title}`
    : result
    ? `Review quiz: ${widget.title}`
    : `Continue quiz: ${widget.title}`

  // Strip any accidental "Quiz:" prefix from the model title.
  const cleanTitle = widget.title.replace(/^quiz\s*[:—-]\s*/i, '').trim()

  // Build dim meta line: "5 Fragen · A2 · Alltag"
  const questionWord = total === 1 ? 'Frage' : 'Fragen'
  const topicPart = widget.topic_hint ? shortTitle(widget.topic_hint, 20) : undefined
  let metaLine: string
  if (result) {
    metaLine = `${result.score}/${result.total} richtig · ${widget.cefr_level}`
  } else if (notStarted) {
    metaLine = [`${total} ${questionWord}`, widget.cefr_level, topicPart].filter(Boolean).join(' · ')
  } else {
    metaLine = `${currentIndex + 1}/${total} Fragen · ${widget.cefr_level}`
  }

  return (
    <button className="quiz-entry" onClick={onOpen} aria-label={ariaLabel}>
      <span className="quiz-entry-top">
        <span className="quiz-entry-icon" aria-hidden="true">
          <IconListChecks />
        </span>
        <span className="quiz-entry-body">
          <span className="quiz-entry-title">Quiz: {cleanTitle}</span>
          <span className="quiz-entry-meta">{metaLine}</span>
        </span>
      </span>
      <span className="quiz-entry-action">
        <span className={notStarted ? 'quiz-entry-start-btn' : 'quiz-entry-link'}>
          {actionLabel}
        </span>
      </span>
    </button>
  )
}

// ---- Full-Screen Quiz ----

interface QuizFullScreenProps {
  widget: GeneratedQuizWidget
  initialIndex: number
  onComplete: (answers: GeneratedQuizItemAnswer[]) => void
  onClose: (currentIndex: number) => void
}

export function QuizFullScreen({
  widget,
  initialIndex,
  onComplete,
  onClose,
}: QuizFullScreenProps) {
  const [index, setIndex] = useState(initialIndex)
  const [answers, setAnswers] = useState<Map<string, GeneratedQuizItemAnswer>>(new Map())
  // Per-item picked state (which option the user tapped)
  const [picked, setPicked] = useState<GeneratedQuizItemAnswer | null>(null)
  const [draft, setDraft] = useState('')

  const overlayRef = useRef<HTMLDivElement>(null)
  const questionHeadingRef = useRef<HTMLHeadingElement>(null)

  const item = widget.items[index]
  const total = widget.items.length
  const isLast = index === total - 1

  // Persist progress when index changes
  useEffect(() => {
    saveProgress(widget.widget_id, index)
  }, [widget.widget_id, index])

  // Lock body scroll while overlay is open
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // Focus the question heading whenever the question index changes.
  // Screen readers announce the new question; keyboard users start at the top.
  useEffect(() => {
    questionHeadingRef.current?.focus()
  }, [index])

  // Trap focus within the dialog so Tab cannot escape the overlay.
  useEffect(() => {
    const el = overlayRef.current
    if (!el) return
    const getFocusable = (): HTMLElement[] =>
      Array.from(
        el.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      )

    // Set initial focus on the first interactive element (or the overlay itself).
    const focusable = getFocusable()
    ;(focusable[0] ?? el).focus()

    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus() }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    el.addEventListener('keydown', onTab)
    return () => el.removeEventListener('keydown', onTab)
  }, [])

  const handleClose = useCallback(() => {
    onClose(index)
  }, [onClose, index])

  // Escape closes the quiz; confirm if the user is mid-quiz.
  const handleOverlayKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    if (index === 0 && !picked) {
      handleClose()
    } else if (window.confirm('Close quiz? Your progress will be saved.')) {
      handleClose()
    }
  }, [index, picked, handleClose])

  const recordAndAdvance = (a: GeneratedQuizItemAnswer) => {
    const next = new Map(answers)
    next.set(a.item_id, a)
    setAnswers(next)
    setPicked(a)
    // Auto-advance is triggered by the "weiter" button (or for text, the submit button)
    // so we just set the picked state here and wait for the user to tap weiter.
  }

  const advance = () => {
    setPicked(null)
    setDraft('')
    if (isLast) {
      clearProgress(widget.widget_id)
      const ordered = widget.items
        .map((it) => answers.get(it.item_id))
        .filter((a): a is GeneratedQuizItemAnswer => Boolean(a))
      onComplete(ordered)
    } else {
      setIndex((i) => i + 1)
    }
  }

  const submitText = (kind: 'fill-blank' | 'freeform') => {
    if (!item) return
    const text = draft.trim()
    if (!text) return
    const a: GeneratedQuizItemAnswer =
      kind === 'fill-blank'
        ? { item_id: item.item_id, kind: 'fill-blank', typed_answer: text }
        : { item_id: item.item_id, kind: 'freeform', typed_answer: text }
    recordAndAdvance(a)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    if (picked) return // already answered, let enter do nothing (use weiter button)
    if (item.kind === 'fill-blank') { e.preventDefault(); submitText('fill-blank') }
    else if (item.kind === 'freeform') { e.preventDefault(); submitText('freeform') }
  }

  if (!item) return null

  const progressPct = ((index) / total) * 100

  const overlay = (
    <div
      ref={overlayRef}
      className="quiz-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={widget.title}
      onKeyDown={handleOverlayKeyDown}
      // tabIndex -1 allows programmatic focus on the overlay itself as a last resort
      tabIndex={-1}
    >
      {/* Top bar: controls constrained to column width */}
      <div className="quiz-topbar">
        <div className="quiz-topbar-inner">
          <button
            className="quiz-close-btn"
            onClick={handleClose}
            aria-label="Close quiz"
          >
            <IconClose />
          </button>
          <span className="quiz-topbar-title" title={widget.title}>{shortTitle(widget.title)}</span>
          <span className="quiz-topbar-counter">{index + 1}&thinsp;/&thinsp;{total}</span>
        </div>
      </div>

      {/* Progress bar: fill constrained to column width */}
      <div className="quiz-progress-bar" role="progressbar" aria-valuenow={index + 1} aria-valuemax={total} aria-label={`Question ${index + 1} of ${total}`}>
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Content area */}
      <div className="quiz-body">
        {renderItem(item, { picked, draft, setDraft, onPick: recordAndAdvance, onKeyDown, questionHeadingRef })}
        {/* aria-live region: announces feedback to screen readers as it appears */}
        <div aria-live="polite" aria-atomic="true" className="quiz-feedback-live">
          {picked && (
            <div className="quiz-feedback-row">
              <p className="quiz-feedback">{getFeedback(item, picked)}</p>
              <button className="quiz-weiter" onClick={advance}>
                {isLast ? 'fertig' : 'weiter'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- Results (full-screen) ----

interface QuizResultsProps {
  widget: GeneratedQuizWidget
  items: GeneratedQuizItemResult[]
  score: number
  total: number
  onRetake: () => void
  onClose: () => void
}

export function QuizResultsScreen({
  widget,
  items,
  score,
  total,
  onRetake,
  onClose,
}: QuizResultsProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const scoreRef = useRef<HTMLDivElement>(null)

  // Lock body scroll
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // Focus the score when results appear — announced by screen readers.
  useEffect(() => {
    scoreRef.current?.focus()
  }, [])

  // Trap focus within the results dialog
  useEffect(() => {
    const el = overlayRef.current
    if (!el) return
    const getFocusable = (): HTMLElement[] =>
      Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    ;(getFocusable()[0] ?? el).focus()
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
  }

  const overlay = (
    <div ref={overlayRef} className="quiz-overlay" role="dialog" aria-modal="true"
      aria-label={`Results: ${widget.title}`} onKeyDown={handleKeyDown} tabIndex={-1}>
      <div className="quiz-topbar">
        <div className="quiz-topbar-inner">
          <button className="quiz-close-btn" onClick={onClose} aria-label="Close quiz">
            <IconClose />
          </button>
          <span className="quiz-topbar-title" title={widget.title}>{shortTitle(widget.title)}</span>
          <span className="quiz-topbar-counter">done</span>
        </div>
      </div>
      <div className="quiz-progress-bar">
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: '100%' }} />
        </div>
      </div>
      <div className="quiz-body quiz-body-results">
        <div ref={scoreRef} className="quiz-score-big" tabIndex={-1}
          aria-label={`Score: ${score} out of ${total}`}>{score}&thinsp;/&thinsp;{total}</div>
        <div className="quiz-result-rows">
          {items.map((r) => {
            const isAlmost = (r.kind === 'fill-blank' || r.kind === 'freeform') && !!r.almost
            const feedback = (r.kind === 'fill-blank' || r.kind === 'freeform') ? r.feedback : undefined
            const rowClass = isAlmost
              ? 'quiz-result-row quiz-result-almost'
              : r.correct
              ? 'quiz-result-row quiz-result-correct'
              : 'quiz-result-row quiz-result-incorrect'
            const icon = isAlmost ? <IconAlmost /> : r.correct ? <IconCheck /> : <IconX />
            const needsCorrection = !r.correct || isAlmost
            const userAns = getUserAnswer(r)
            const correctAns = getCorrectAnswer(r)
            return (
              <div key={r.item_id} className={rowClass}>
                <span className="quiz-result-icon">{icon}</span>
                <div className="quiz-result-content">
                  <div className="quiz-result-prompt">{getPromptText(r)}</div>
                  <div className="quiz-result-correction">
                    {needsCorrection ? (
                      /* Incorrect / almost: struck-through user answer → green correct, one line */
                      <div className="quiz-result-correction-row">
                        <span className="quiz-result-wrong">{userAns}</span>
                        <span className="quiz-result-arrow">→</span>
                        <span className="quiz-result-right">{correctAns}</span>
                      </div>
                    ) : (
                      /* Correct: show what they gave (green) */
                      <span className="quiz-result-answer-given">{userAns}</span>
                    )}
                    {feedback && (
                      <div className="quiz-result-feedback">{feedback}</div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        <div className="quiz-result-actions">
          <button className="quiz-action-ghost" onClick={onRetake}>
            <IconRotateCcw /> Take again
          </button>
          <button className="quiz-action-ghost" onClick={onClose}>Exit quiz</button>
        </div>
      </div>
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- Item renderer ----

interface ItemArgs {
  picked: GeneratedQuizItemAnswer | null
  draft: string
  setDraft: (s: string) => void
  onPick: (a: GeneratedQuizItemAnswer) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  /** Ref forwarded to the question heading so QuizFullScreen can focus it on advance. */
  questionHeadingRef?: React.RefObject<HTMLHeadingElement | null>
}

function renderItem(item: GeneratedQuizItem, args: ItemArgs) {
  const answered = args.picked !== null

  if (item.kind === 'multiple-choice') {
    // 2×2 grid when all options are short (≤22 chars); otherwise full-width rows
    const useGrid = item.options.every((o) => o.length <= 22)
    const mcPicked = answered ? (args.picked as Extract<GeneratedQuizItemAnswer, { kind: 'multiple-choice' }>) : null
    return (
      <div className="quiz-mc">
        <p ref={args.questionHeadingRef} className="quiz-question" tabIndex={-1}>{item.prompt}</p>
        <div className={`quiz-options ${useGrid ? 'quiz-options-grid' : 'quiz-options-rows'}`}>
          {item.options.map((opt, i) => {
            let state = ''
            if (answered && mcPicked) {
              if (i === item.correct_index) state = 'quiz-opt-correct'
              else if (i === mcPicked.selected_index) state = 'quiz-opt-wrong'
              else state = 'quiz-opt-dim'
            }
            return (
              <button
                key={i}
                className={`quiz-opt ${state}`}
                disabled={answered}
                onClick={() => args.onPick({ item_id: item.item_id, kind: 'multiple-choice', selected_index: i })}
              >
                {opt}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  if (item.kind === 'fill-blank') {
    const parts = item.sentence.split('___')
    return (
      <div className="quiz-fill">
        <div ref={args.questionHeadingRef as React.RefObject<HTMLDivElement>} className="quiz-sentence" tabIndex={-1}>
          {parts[0]}<span className="quiz-blank">___</span>{parts[1]}
        </div>
        {item.hint && <div className="quiz-hint">{item.hint}</div>}
        <div className="quiz-input-row">
          <input
            type="text"
            className="quiz-input"
            lang="de"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={args.draft}
            disabled={answered}
            onChange={(e) => args.setDraft(e.target.value)}
            onKeyDown={args.onKeyDown}
            placeholder="Type the missing word…"
            autoFocus
          />
          {!answered && (
            <button
              className="quiz-submit"
              disabled={!args.draft.trim()}
              onClick={() => {
                const text = args.draft.trim()
                if (text) args.onPick({ item_id: item.item_id, kind: 'fill-blank', typed_answer: text })
              }}
            >
              check
            </button>
          )}
        </div>
      </div>
    )
  }

  if (item.kind === 'gender-pick') {
    const gpPicked = answered ? (args.picked as Extract<GeneratedQuizItemAnswer, { kind: 'gender-pick' }>) : null
    return (
      <div className="quiz-mc">
        <p ref={args.questionHeadingRef} className="quiz-question" tabIndex={-1}>Welcher Artikel?</p>
        <p className="quiz-noun-big">{item.noun}</p>
        <div className="quiz-options quiz-options-grid">
          {(['der', 'die', 'das'] as const).map((article) => {
            let state = ''
            if (answered && gpPicked) {
              if (article === item.correct_article) state = 'quiz-opt-correct'
              else if (article === gpPicked.selected_article) state = 'quiz-opt-wrong'
              else state = 'quiz-opt-dim'
            }
            return (
              <button
                key={article}
                className={`quiz-opt ${state}`}
                disabled={answered}
                onClick={() => args.onPick({ item_id: item.item_id, kind: 'gender-pick', selected_article: article })}
              >
                {article}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  // freeform
  return (
    <div className="quiz-fill">
      <p ref={args.questionHeadingRef} className="quiz-question" tabIndex={-1}>{item.prompt}</p>
      <div className="quiz-input-row">
        <input
          type="text"
          className="quiz-input"
          lang="de"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={args.draft}
          disabled={answered}
          onChange={(e) => args.setDraft(e.target.value)}
          onKeyDown={args.onKeyDown}
          placeholder="Type your answer…"
          autoFocus
        />
        {!answered && (
          <button
            className="quiz-submit"
            disabled={!args.draft.trim()}
            onClick={() => {
              const text = args.draft.trim()
              if (text) args.onPick({ item_id: item.item_id, kind: 'freeform', typed_answer: text })
            }}
          >
            check
          </button>
        )}
      </div>
    </div>
  )
}

// ---- Helpers ----

function normalizeGermanClient(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[.,!?;:]/g, '')
}

function getFeedback(item: GeneratedQuizItem, answer: GeneratedQuizItemAnswer): string {
  if (item.kind === 'multiple-choice' && answer.kind === 'multiple-choice') {
    if (answer.selected_index === item.correct_index) return 'Richtig!'
    return `Nicht ganz. Richtig: ${item.options[item.correct_index]}`
  }
  if (item.kind === 'gender-pick' && answer.kind === 'gender-pick') {
    const correctArt = (item as Extract<GeneratedQuizItem, { kind: 'gender-pick' }>).correct_article
    if (answer.selected_article === correctArt) return 'Richtig!'
    return `Nicht ganz. Richtig: ${correctArt} ${item.noun}`
  }
  if (item.kind === 'fill-blank' && answer.kind === 'fill-blank') {
    const fillItem = item as Extract<GeneratedQuizItem, { kind: 'fill-blank' }>
    if (fillItem.expected) {
      const isCorrect = normalizeGermanClient(answer.typed_answer) === normalizeGermanClient(fillItem.expected)
      if (isCorrect) return 'Richtig!'
      return `Nicht ganz. Richtig: ${fillItem.expected}`
    }
    // No expected answer available — show generic confirmation
    return 'Antwort gesendet.'
  }
  if (item.kind === 'freeform' && answer.kind === 'freeform') {
    const freeItem = item as Extract<GeneratedQuizItem, { kind: 'freeform' }>
    if (freeItem.expected) {
      const a = normalizeGermanClient(answer.typed_answer)
      const b = normalizeGermanClient(freeItem.expected)
      const isCorrect = a === b || (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a)))
      if (isCorrect) return 'Richtig!'
      return `Nicht ganz. Richtig: ${freeItem.expected}`
    }
    return 'Antwort gesendet.'
  }
  return 'Antwort gesendet.'
}

function getPromptText(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') return r.prompt
  if (r.kind === 'fill-blank') return r.sentence.replace('___', `[${r.expected}]`)
  if (r.kind === 'gender-pick') return r.noun
  return r.prompt
}

function getUserAnswer(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') {
    return r.selected_index >= 0 ? r.options[r.selected_index] : '(no answer)'
  }
  if (r.kind === 'fill-blank' || r.kind === 'freeform') return r.typed_answer || '(empty)'
  if (r.kind === 'gender-pick') return r.selected_article
  return '?'
}

function getCorrectAnswer(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') return r.options[r.correct_index]
  if (r.kind === 'fill-blank') return r.expected
  if (r.kind === 'freeform') return r.expected
  if (r.kind === 'gender-pick') return r.correct_article
  return '?'
}

// ---- Legacy exports (kept for backward compat; App.tsx now uses new API) ----

export function GeneratedQuizActive(props: { widget: GeneratedQuizWidget; onSubmit: (answers: GeneratedQuizItemAnswer[]) => void }) {
  // Redirect to full-screen via a wrapper — not used in the new flow but kept
  // so other import sites don't break until cleaned up.
  return null
}

export function GeneratedQuizResult(props: {
  widget: GeneratedQuizWidget
  items: GeneratedQuizItemResult[]
  score: number
  total: number
  onRetake?: () => void
}) {
  return null
}
