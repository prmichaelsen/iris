import React, { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
} from '../../shared/types/widgets'
import { InlineSpinner } from '../InlineSpinner'
import { FullScreenTopBar } from '../FullScreenTopBar'
import { GermanText } from '../GermanText'
import { XpBlock, LevelUpOverlay } from '../XpBlock'
import { BottomSheet } from '../BottomSheet'
import type { XpAwardData } from '../XpBlock'
export type { XpAwardData }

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

/** Hand-drawn organic check mark (tapered, slight slant). */
function IconCheck({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3.4 12.6c1.9 1.4 3.6 3.2 5.1 5.1C12 12 15.7 7.3 20.6 3.6c.6 0 1 .5.8 1.1C16.6 8.9 12.6 14 9.6 20.2c-.4.6-1.3.6-1.6 0-1.3-2.2-2.9-4.2-4.9-5.9-.6-.5-.4-1.6.3-1.7z"
        fill="#7fa86a" stroke="#7fa86a" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-6) translate(1.5 0)"
      />
    </svg>
  )
}

/** Hand-drawn organic cross (tapered, slight slant). */
function IconX() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5.2 5.8c4.6 3.4 8.9 7.6 13.4 13.1-.2.6-.7.9-1.3.8C13.1 14.9 9.3 11 4.6 7c-.2-.6.1-1.1.6-1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
      <path
        d="M18.6 4.6c-4.1 4.6-8.4 9.4-12.6 14.6-.6 0-1-.4-1-1 3.9-5.4 8-10.4 12.3-14.8.6-.2 1.2.4 1.3 1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
    </svg>
  )
}

function IconRotateCcw() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
      <path d="M3 3v5h5"/>
    </svg>
  )
}

/** Amber half-filled circle for "almost correct". Left half filled. */
function IconAlmost() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" fill="none" stroke="#d1a24a" strokeWidth="2.2" />
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="#d1a24a" />
    </svg>
  )
}

/** Right-pointing arrow used in the "your answer → correct answer" correction line. */
function IconArrowRight() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6"/>
    </svg>
  )
}

// ---- Inline highlight (almost answer with token-level correction) ----

/** Shows the user's answer with the wrong token struck through in amber and
 *  the replacement in green, plus a one-line grammatical reason below. */
function InlineHighlight({
  typedAnswer,
  wrongStart,
  wrongEnd,
  replacement,
  reason,
}: {
  typedAnswer: string
  wrongStart: number
  wrongEnd: number
  replacement: string
  reason?: string
}) {
  const before = typedAnswer.slice(0, wrongStart)
  const wrong = typedAnswer.slice(wrongStart, wrongEnd)
  const after = typedAnswer.slice(wrongEnd)
  return (
    <div className="quiz-inline-highlight">
      <span>
        {before}
        <span className="quiz-inline-wrong">{wrong}</span>
        <span className="quiz-inline-replacement"> <GermanText text={replacement} /></span>
        {after}
      </span>
      {reason && <div className="quiz-inline-reason">{reason}</div>}
    </div>
  )
}

// ---- Client-side result computation ----

/** Build GeneratedQuizItemResult[] from widget specs + submitted answers.
 *  Uses the same string-match logic as getFeedback() so the results screen
 *  appears instantly without waiting for the server. Server results (which
 *  add "almost" verdicts via Haiku) are merged in later when they arrive. */
export function buildClientResults(
  widget: GeneratedQuizWidget,
  answers: GeneratedQuizItemAnswer[],
): GeneratedQuizItemResult[] {
  const answerMap = new Map(answers.map((a) => [a.item_id, a]))
  return widget.items.map((item): GeneratedQuizItemResult => {
    const answer = answerMap.get(item.item_id)

    if (item.kind === 'multiple-choice') {
      const a = answer as Extract<GeneratedQuizItemAnswer, { kind: 'multiple-choice' }> | undefined
      return {
        item_id: item.item_id,
        kind: 'multiple-choice',
        prompt: item.prompt,
        options: item.options,
        correct_index: item.correct_index,
        selected_index: a?.selected_index ?? -1,
        correct: a?.selected_index === item.correct_index,
      }
    }

    if (item.kind === 'fill-blank') {
      const a = answer as Extract<GeneratedQuizItemAnswer, { kind: 'fill-blank' }> | undefined
      const typed = a?.typed_answer ?? ''
      const expected = item.expected ?? ''
      const correct =
        expected !== '' &&
        normalizeGermanClient(typed) === normalizeGermanClient(expected)
      return {
        item_id: item.item_id,
        kind: 'fill-blank',
        sentence: item.sentence,
        expected,
        typed_answer: typed,
        correct,
      }
    }

    if (item.kind === 'gender-pick') {
      const a = answer as Extract<GeneratedQuizItemAnswer, { kind: 'gender-pick' }> | undefined
      return {
        item_id: item.item_id,
        kind: 'gender-pick',
        noun: item.noun,
        correct_article: item.correct_article,
        selected_article: a?.selected_article ?? null,
        correct: a?.selected_article === item.correct_article,
      }
    }

    if (item.kind === 'translate') {
      // Client cannot grade translations — mark as pending (not correct) until server confirms.
      const a = answer as Extract<GeneratedQuizItemAnswer, { kind: 'translate' }> | undefined
      return {
        item_id: item.item_id,
        kind: 'translate',
        direction: item.direction,
        source: item.source,
        reference: item.reference,
        typed_answer: a?.typed_answer ?? '',
        correct: false,  // server will confirm
      }
    }

    // freeform
    const a = answer as Extract<GeneratedQuizItemAnswer, { kind: 'freeform' }> | undefined
    const typed = a?.typed_answer ?? ''
    const expected = item.expected ?? ''
    const normTyped = normalizeGermanClient(typed)
    const normExpected = normalizeGermanClient(expected)
    const correct =
      expected !== '' &&
      (normTyped === normExpected ||
        (normTyped.length >= 2 &&
          normExpected.length >= 2 &&
          (normTyped.includes(normExpected) || normExpected.includes(normTyped))))
    return {
      item_id: item.item_id,
      kind: 'freeform',
      prompt: item.prompt,
      expected,
      typed_answer: typed,
      correct,
    }
  })
}

/** Count correct items from a result set (almost does not count as correct). */
export function computeQuizScore(results: GeneratedQuizItemResult[]): number {
  return results.filter((r) => r.correct).length
}

/** Per-answer server grading data delivered via widget_item_graded. */
export interface PerItemServerResult {
  verdict: 'correct' | 'almost' | 'wrong' | 'error'
  wrong_token_start?: number
  wrong_token_end?: number
  replacement?: string
  reason?: string
  also_correct?: string  // reference translation shown when user's wording differs (translate only)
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

/** Persist the answers given so far, so closing and reopening the quiz does not
 *  lose them. The index alone is not enough: buildClientResults grades from the
 *  answer list, and an empty map grades every earlier item as unanswered. */
export function saveAnswers(widgetId: string, answers: Map<string, GeneratedQuizItemAnswer>): void {
  try {
    localStorage.setItem(`quiz-answers-${widgetId}`, JSON.stringify(Array.from(answers.values())))
  } catch { /* ignore */ }
}

/** Load saved answers, keeping only those that match an item of this widget. */
export function loadAnswers(
  widgetId: string,
  items: Array<{ item_id: string; kind: string }>,
): Map<string, GeneratedQuizItemAnswer> {
  const out = new Map<string, GeneratedQuizItemAnswer>()
  try {
    const raw = localStorage.getItem(`quiz-answers-${widgetId}`)
    if (!raw) return out
    const list = JSON.parse(raw) as GeneratedQuizItemAnswer[]
    if (!Array.isArray(list)) return out
    const kinds = new Map(items.map((it) => [it.item_id, it.kind]))
    for (const a of list) {
      if (a && kinds.get(a.item_id) === a.kind) out.set(a.item_id, a)
    }
  } catch { /* ignore */ }
  return out
}

function clearProgress(widgetId: string): void {
  try {
    localStorage.removeItem(`quiz-progress-${widgetId}`)
    localStorage.removeItem(`quiz-answers-${widgetId}`)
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

  const actionLabel = notStarted ? 'Start quiz' : result ? 'Review' : 'Continue'
  const ariaLabel = notStarted
    ? `Start quiz: ${widget.title}`
    : result
    ? `Review quiz: ${widget.title}`
    : `Continue quiz: ${widget.title}`

  // Strip any accidental "Quiz:" prefix from the model title.
  const cleanTitle = widget.title.replace(/^quiz\s*[:—-]\s*/i, '').trim()


  // Build dim meta line: "5 questions · A2 · Alltag"
  const questionWord = total === 1 ? 'question' : 'questions'
  const topicPart = widget.topic_hint ? shortTitle(widget.topic_hint, 20) : undefined
  let metaLine: string
  if (result) {
    metaLine = `${result.score}/${result.total} correct · ${widget.cefr_level}`
  } else if (notStarted) {
    metaLine = [`${total} ${questionWord}`, widget.cefr_level, topicPart].filter(Boolean).join(' · ')
  } else {
    metaLine = `${currentIndex + 1}/${total} questions · ${widget.cefr_level}`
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
  /** Called immediately when the user submits each answer (before onComplete). */
  onAnswer?: (answer: GeneratedQuizItemAnswer, itemIndex: number) => void
  /** Server grading results keyed by item_id. Used to show inline highlights. */
  perItemResults?: Map<string, PerItemServerResult>
  /**
   * If provided, the quiz registers a callback here whenever a translate item
   * is pending a grade. The parent calls this on WebSocket reconnect so the
   * quiz can re-send the pending widget_answer.
   */
  onRegisterPendingRetry?: (retryFn: (() => void) | null) => void
}

const GRADE_TIMEOUT_MS = 20_000

export function QuizFullScreen({
  widget,
  initialIndex,
  onComplete,
  onClose,
  onAnswer,
  perItemResults,
  onRegisterPendingRetry,
}: QuizFullScreenProps) {
  const [index, setIndex] = useState(initialIndex)
  const [answers, setAnswers] = useState<Map<string, GeneratedQuizItemAnswer>>(() => loadAnswers(widget.widget_id, widget.items ?? []))
  // Per-item picked state (which option the user tapped)
  const [picked, setPicked] = useState<GeneratedQuizItemAnswer | null>(null)
  const [draft, setDraft] = useState('')
  // Close-quiz confirmation bottom sheet
  const [showCloseSheet, setShowCloseSheet] = useState(false)
  // Grading timeout: set of item_ids that have timed out waiting for server result
  const [gradeTimedOut, setGradeTimedOut] = useState<Set<string>>(new Set())
  const gradeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Stable ref to perItemResults so the timer-start effect can read the latest
  // value without depending on it (which would reset the timer on every other
  // item's grade arriving).
  const perItemResultsRef = useRef(perItemResults)
  useEffect(() => { perItemResultsRef.current = perItemResults })

  const overlayRef = useRef<HTMLDivElement>(null)
  const questionHeadingRef = useRef<HTMLHeadingElement>(null)
  // Ref for the fill-blank / freeform input — focused synchronously in
  // advance() so iOS keeps the keyboard open between typed-answer items.
  const quizInputRef = useRef<HTMLInputElement>(null)

  const items = widget.items ?? []
  const item = items[index]
  const total = items.length
  const isLast = index === total - 1

  // Guard: empty widget — close immediately rather than crash.
  if (total === 0) {
    return (
      <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Practice">
        <FullScreenTopBar title="Practice" onClose={onClose} closeLabel="Close" />
        <div className="quiz-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px 24px' }}>
          <p style={{ textAlign: 'center', color: 'var(--color-text-secondary, #888)' }}>
            No practice items found for these words.
          </p>
        </div>
      </div>
    )
  }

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

  // Grading timeout: start a 20s timer when a translate item is picked.
  // perItemResults is intentionally excluded from the deps — adding it would
  // reset the 20s clock every time an unrelated item in the same quiz gets
  // graded. perItemResultsRef (above) gives a stable read-once check at
  // mount time without triggering a reset.
  useEffect(() => {
    if (gradeTimerRef.current) {
      clearTimeout(gradeTimerRef.current)
      gradeTimerRef.current = null
    }
    if (!picked || item?.kind !== 'translate') return
    const itemId = picked.item_id
    // Read via ref so we don't add perItemResults to the dep array.
    if (perItemResultsRef.current?.get(itemId)) return  // already graded

    gradeTimerRef.current = setTimeout(() => {
      setGradeTimedOut((s) => { const n = new Set(s); n.add(itemId); return n })
      gradeTimerRef.current = null
    }, GRADE_TIMEOUT_MS)

    return () => {
      if (gradeTimerRef.current) {
        clearTimeout(gradeTimerRef.current)
        gradeTimerRef.current = null
      }
    }
  // perItemResults excluded on purpose — see comment above
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.item_id, item?.kind])

  // Cancel the grade timer as soon as the server result arrives for this item.
  // This is a separate effect so it runs on perItemResults changes without
  // resetting the 20s clock started above.
  useEffect(() => {
    if (!picked || item?.kind !== 'translate') return
    const serverResult = perItemResults?.get(picked.item_id)
    if (!serverResult) return
    if (gradeTimerRef.current) {
      clearTimeout(gradeTimerRef.current)
      gradeTimerRef.current = null
    }
  }, [perItemResults, picked?.item_id, item?.kind])

  // Register a "retry pending grade" function with the parent so it can
  // re-send the widget_answer when the WebSocket reconnects.
  useEffect(() => {
    if (!onRegisterPendingRetry) return
    if (!picked || item?.kind !== 'translate') {
      onRegisterPendingRetry(null)
      return
    }
    const serverResult = perItemResults?.get(picked.item_id)
    if (serverResult) {
      onRegisterPendingRetry(null)
      return
    }
    const capturedPicked = picked
    const capturedIndex = index
    onRegisterPendingRetry(() => {
      onAnswer?.(capturedPicked, capturedIndex)
    })
    return () => {
      onRegisterPendingRetry(null)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.item_id, item?.kind, perItemResults, index])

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

  // Show confirm sheet when mid-quiz; close directly when at the start.
  const requestClose = useCallback(() => {
    if (index === 0 && !picked) {
      handleClose()
    } else {
      setShowCloseSheet(true)
    }
  }, [index, picked, handleClose])

  // Escape closes the quiz; confirm if the user is mid-quiz.
  const handleOverlayKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    requestClose()
  }, [requestClose])

  // Guards against fast double-tap re-grading: set synchronously on first pick,
  // cleared when advance() fires for the next item.
  const hasPickedRef = useRef(false)

  const recordAndAdvance = (a: GeneratedQuizItemAnswer, isRetry = false) => {
    if (!isRetry && hasPickedRef.current) return  // fast double-tap guard
    hasPickedRef.current = true
    const next = new Map(answers)
    next.set(a.item_id, a)
    setAnswers(next)
    saveAnswers(widget.widget_id, next)
    setPicked(a)
    // Clear any timed-out state for this item when retrying
    if (isRetry) {
      setGradeTimedOut((s) => { const n = new Set(s); n.delete(a.item_id); return n })
    }
    // Notify parent immediately so it can send widget_answer to the server.
    onAnswer?.(a, index)
    // Auto-advance is triggered by the Next/Done button (or for text, the Check button)
    // so we just set the picked state here and wait for the user to tap it.
  }

  const advance = () => {
    hasPickedRef.current = false  // reset for next item
    setPicked(null)
    setDraft('')
    if (isLast) {
      clearProgress(widget.widget_id)
      const ordered = widget.items
        .map((it) => answers.get(it.item_id))
        .filter((a): a is GeneratedQuizItemAnswer => Boolean(a))
      onComplete(ordered)
    } else {
      // If the next item needs a typed input, focus it synchronously in this
      // user-gesture tick so iOS keeps the keyboard open.
      const nextItem = widget.items[index + 1]
      if (nextItem && (nextItem.kind === 'fill-blank' || nextItem.kind === 'freeform' || nextItem.kind === 'translate')) {
        quizInputRef.current?.focus()
      }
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
      {/* Top bar: title + counter on the left, X on the right */}
      <FullScreenTopBar
        title={shortTitle(widget.title)}
        counter={<>{index + 1}&thinsp;/&thinsp;{total}</>}
        onClose={requestClose}
        closeLabel="Close quiz"
      />

      {/* Progress bar: fill constrained to column width */}
      <div className="quiz-progress-bar" role="progressbar" aria-valuenow={index + 1} aria-valuemax={total} aria-label={`Question ${index + 1} of ${total}`}>
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Content area */}
      <div className="quiz-body">
        {renderItem(item, { picked, draft, setDraft, onPick: recordAndAdvance, onKeyDown, questionHeadingRef, inputRef: quizInputRef, onAdvance: advance })}
        {/* aria-live region: announces feedback to screen readers as it appears */}
        <div aria-live="polite" aria-atomic="true" className="quiz-feedback-live">
          {picked && (() => {
            const serverResult = perItemResults?.get(item.item_id)
            const isAlmost = serverResult?.verdict === 'almost'
            const hasHighlight =
              isAlmost &&
              serverResult?.wrong_token_start !== undefined &&
              serverResult?.wrong_token_end !== undefined &&
              serverResult?.replacement !== undefined &&
              (picked.kind === 'fill-blank' || picked.kind === 'freeform' || picked.kind === 'translate')

            // A translate item that has been answered but not yet graded by the server.
            const isAwaitingGrade =
              item.kind === 'translate' &&
              !serverResult

            // Grading timed out for this item, or the server returned an
            // error verdict — both show the same retry UI.
            const timedOut =
              gradeTimedOut.has(item.item_id) ||
              serverResult?.verdict === 'error'

            const feedbackText = serverResult
              ? serverResult.verdict === 'correct'
                ? 'Richtig!'
                : serverResult.verdict === 'almost'
                ? 'Fast! Alles andere stimmt.'
                : item.kind === 'translate'
                ? 'Leider falsch.'
                : getFeedback(item, picked)
              : getFeedback(item, picked)

            return (
              <div className="quiz-feedback-row">
                {timedOut ? (
                  // Timeout state: show error + retry (keeps the typed answer)
                  <>
                    <p className="quiz-feedback quiz-feedback-error">Couldn't check your answer.</p>
                    <button
                      className="quiz-retry-btn"
                      onClick={() => {
                        hasPickedRef.current = false
                        recordAndAdvance(picked, true)
                      }}
                    >
                      Try again
                    </button>
                  </>
                ) : (
                  <>
                    <p className="quiz-feedback">{feedbackText}</p>
                    {hasHighlight && (picked.kind === 'fill-blank' || picked.kind === 'freeform' || picked.kind === 'translate') && (
                      <InlineHighlight
                        typedAnswer={picked.typed_answer}
                        wrongStart={serverResult!.wrong_token_start!}
                        wrongEnd={serverResult!.wrong_token_end!}
                        replacement={serverResult!.replacement!}
                        reason={serverResult!.reason}
                      />
                    )}
                    {serverResult?.also_correct && picked.kind === 'translate' && (
                      <div className="tr-also">
                        <span className="tr-also-label">Also correct</span>
                        {serverResult.also_correct}
                      </div>
                    )}
                    {/* Hide Next/Done while waiting for server grading of a translate item */}
                    {!isAwaitingGrade && (
                      <button className="btn btn-md btn-primary quiz-weiter" onClick={advance}>
                        {isLast ? 'Done' : 'Next'}
                      </button>
                    )}
                  </>
                )}
              </div>
            )
          })()}
        </div>
      </div>

      {/* Close quiz confirmation — bottom sheet, renders via portal to document.body */}
      <BottomSheet
        open={showCloseSheet}
        onClose={() => setShowCloseSheet(false)}
        title="Close quiz?"
        body="Your progress is saved. You can pick up where you left off from the quiz card in chat."
        primaryLabel="Close quiz"
        primaryVariant="default"
        onPrimary={handleClose}
        secondaryLabel="Keep going"
        onSecondary={() => setShowCloseSheet(false)}
      />
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- Helper: strip user answers to get fresh quiz items for retake ----

export function resultsToRetakeItems(results: GeneratedQuizItemResult[]): GeneratedQuizItem[] {
  return results.map((r): GeneratedQuizItem => {
    if (r.kind === 'multiple-choice') {
      return { item_id: r.item_id, kind: 'multiple-choice', prompt: r.prompt, options: r.options, correct_index: r.correct_index }
    }
    if (r.kind === 'fill-blank') {
      return { item_id: r.item_id, kind: 'fill-blank', sentence: r.sentence, expected: r.expected }
    }
    if (r.kind === 'gender-pick') {
      return { item_id: r.item_id, kind: 'gender-pick', noun: r.noun, correct_article: r.correct_article }
    }
    if (r.kind === 'translate') {
      return { item_id: r.item_id, kind: 'translate', direction: r.direction, source: r.source, reference: r.reference }
    }
    // freeform
    return { item_id: r.item_id, kind: 'freeform', prompt: r.prompt, expected: r.expected }
  })
}

// ---- Past attempts types ----

export interface PastAttemptRow {
  id: string
  topic: string | null
  title: string | null
  cefr_level: string | null
  started_at: number
  completed_at: number
  score_correct: number
  score_total: number
  created_at: number
}

// ---- Results (full-screen) ----

interface QuizResultsProps {
  widget: GeneratedQuizWidget
  items: GeneratedQuizItemResult[]
  score: number
  total: number
  onRetake: () => void
  onClose: () => void
  /** 'saving' = server call in flight; 'saved' = persisted; 'error' = failed */
  saveState?: 'saving' | 'saved' | 'error'
  onRetrySave?: () => void
  /** Claude-generated note from almost+wrong answers. Hidden when undefined. */
  work_on?: string
  /** XP award data from server. When present, renders XP block + possible level-up overlay. */
  xpAward?: XpAwardData
  /** Label for the exit button. 'Back to chat' (default) or 'Back to words'. */
  exitLabel?: string
  /**
   * When set, adds a "Keep going" button as the primary CTA.
   * Useful for the words-tab practice flow where more due rounds follow.
   */
  onKeepGoing?: () => void
  /** Label for the keep-going button. E.g. "Keep going · 8 more to revisit". */
  keepGoingLabel?: string
  /**
   * When set, enables in-place retake and "View all results":
   * the widget_id of the original chat widget this quiz came from.
   */
  widgetId?: string
  /** BCP-47 language code (e.g. 'deu') needed to save retake attempts. */
  language?: string
}

export function QuizResultsScreen({
  widget,
  items: initialItems,
  score: initialScore,
  total: initialTotal,
  onRetake: externalOnRetake,
  onClose,
  saveState,
  onRetrySave,
  work_on,
  xpAward,
  exitLabel = 'Back to chat',
  widgetId,
  language,
  onKeepGoing,
  keepGoingLabel = 'Keep going',
}: QuizResultsProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const scoreRef = useRef<HTMLDivElement>(null)
  // Fade the "Saved to your progress" line after 3 seconds
  const [savedFaded, setSavedFaded] = useState(false)
  // Level-up overlay state
  const [levelUpLevel, setLevelUpLevel] = useState<number | null>(null)
  const levelUpQueueRef = useRef<number[]>([])

  // ---- In-place retake state ----
  // 'results' = showing current results
  // 'retaking' = QuizFullScreen active for retake
  // 'all-results' = showing all-attempts history
  type ScreenMode = 'results' | 'retaking' | 'all-results'
  const [screenMode, setScreenMode] = useState<ScreenMode>('results')
  // The items/score we're currently showing (updated after each retake)
  const [items, setItems] = useState(initialItems)
  const [score, setScore] = useState(initialScore)
  const [total, setTotal] = useState(initialTotal)
  const [retakeItems, setRetakeItems] = useState<GeneratedQuizItem[] | null>(null)
  const retakeStartedAtRef = useRef(0)
  const [savingRetake, setSavingRetake] = useState(false)
  const [pastAttempts, setPastAttempts] = useState<PastAttemptRow[] | null>(null)
  const [loadingPast, setLoadingPast] = useState(false)

  useEffect(() => {
    if (saveState !== 'saved') { setSavedFaded(false); return }
    const id = setTimeout(() => setSavedFaded(true), 3000)
    return () => clearTimeout(id)
  }, [saveState])

  // Level-up: callback fired from XpBlock once it mounts
  const handleLevelUp = (
    steps: Array<{ level: number; xpToNext: number }>,
    _finalXp: number,
    finalLevel: number,
    _finalXpToNext: number,
  ) => {
    if (steps.length === 0) return
    // levelSteps[i].level is the level being crossed FROM, so the new level = level + 1.
    // For multi-level jumps show each destination level in sequence.
    const levels = steps.map((s) => s.level + 1)
    levelUpQueueRef.current = levels
    setLevelUpLevel(levels[0])
  }

  const advanceLevelUpQueue = () => {
    const queue = levelUpQueueRef.current
    if (queue.length <= 1) {
      levelUpQueueRef.current = []
      setLevelUpLevel(null)
    } else {
      const remaining = queue.slice(1)
      levelUpQueueRef.current = remaining
      // Brief pause between pops for multi-level
      setTimeout(() => setLevelUpLevel(remaining[0]), 150)
    }
  }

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
    if (e.key === 'Escape') {
      e.stopPropagation()
      if (screenMode === 'all-results') { setScreenMode('results'); return }
      onClose()
    }
  }

  // ---- In-place retake handlers ----

  const handleTakeAgain = () => {
    if (!widgetId) {
      // No widget context — fall back to external handler (e.g. ProgressPage)
      externalOnRetake()
      return
    }
    const fresh = resultsToRetakeItems(items)
    setRetakeItems(fresh)
    retakeStartedAtRef.current = Math.floor(Date.now() / 1000)
    setScreenMode('retaking')
  }

  const handleRetakeComplete = async (answers: GeneratedQuizItemAnswer[]) => {
    const retakeWidget: GeneratedQuizWidget = {
      ...widget,
      items: retakeItems!,
    }
    const newResults = buildClientResults(retakeWidget, answers)
    const newScore = computeQuizScore(newResults)
    // Persist to server
    setSavingRetake(true)
    if (widgetId && language) {
      try {
        await fetch(`/api/widget/${encodeURIComponent(widgetId)}/retake`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: widget.title,
            topic: widget.topic_hint,
            cefr_level: widget.cefr_level,
            language,
            items: newResults,
            started_at: retakeStartedAtRef.current,
          }),
        })
      } catch { /* non-fatal */ }
    }
    setSavingRetake(false)
    setItems(newResults)
    setScore(newScore)
    setTotal(newResults.length)
    setRetakeItems(null)
    setScreenMode('results')
    // Invalidate cached past attempts so "View all results" re-fetches
    setPastAttempts(null)
  }

  const handleViewAllResults = async () => {
    if (!widgetId) return
    setScreenMode('all-results')
    if (pastAttempts === null) {
      setLoadingPast(true)
      try {
        const res = await fetch(`/api/widget/${encodeURIComponent(widgetId)}/attempts`)
        if (res.ok) {
          const data = await res.json() as { attempts: PastAttemptRow[] }
          setPastAttempts(data.attempts ?? [])
        }
      } catch { /* ignore */ }
      setLoadingPast(false)
    }
  }

  // ---- Retaking mode: show QuizFullScreen ----
  if (screenMode === 'retaking' && retakeItems) {
    const retakeWidget: GeneratedQuizWidget = { ...widget, items: retakeItems }
    return createPortal(
      <QuizFullScreen
        widget={retakeWidget}
        initialIndex={0}
        onComplete={handleRetakeComplete}
        onClose={() => { setRetakeItems(null); setScreenMode('results') }}
      />,
      document.body,
    )
  }

  // ---- All-results mode ----
  if (screenMode === 'all-results') {
    return createPortal(
      <QuizAllResultsScreen
        widget={widget}
        pastAttempts={pastAttempts}
        loading={loadingPast}
        onBack={() => setScreenMode('results')}
        onRetake={handleTakeAgain}
      />,
      document.body,
    )
  }

  const correctCount = score
  const almostCount = items.filter(
    (r) => (r.kind === 'fill-blank' || r.kind === 'freeform') && !!r.almost
  ).length
  const wrongCount = total - correctCount - almostCount
  const breakdownParts: string[] = []
  if (correctCount > 0) breakdownParts.push(`${correctCount} correct`)
  if (almostCount > 0) breakdownParts.push(`${almostCount} almost`)
  if (wrongCount > 0) breakdownParts.push(`${wrongCount} wrong`)
  const breakdown = breakdownParts.join(' · ')

  const overlay = (
    <div ref={overlayRef} className="quiz-overlay" role="dialog" aria-modal="true"
      aria-label={`Results: ${widget.title}`} onKeyDown={handleKeyDown} tabIndex={-1}>
      {/* Level-up overlay — rendered above everything else in the results screen */}
      {levelUpLevel !== null && (
        <LevelUpOverlay
          newLevel={levelUpLevel}
          isLast={levelUpQueueRef.current.length <= 1}
          onDismiss={advanceLevelUpQueue}
        />
      )}
      {/* Top bar: title + counter on the left, X on the right */}
      <FullScreenTopBar
        title={shortTitle(widget.title)}
        counter="Results"
        onClose={onClose}
        closeLabel="Close quiz"
      />
      <div className="quiz-progress-bar">
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: '100%' }} />
        </div>
      </div>
      <div className="quiz-body quiz-body-results">
        {/* Score */}
        <div className="quiz-score-wrap">
          <div ref={scoreRef} className="quiz-score-big" tabIndex={-1}
            aria-label={`Score: ${score} out of ${total}`}>
            {score}&thinsp;/&thinsp;{total}
          </div>
          <div className="quiz-score-sub">{breakdown}</div>
          {/* Inline save status — spinner, saved confirmation, or error+retry */}
          {saveState && !savedFaded && (
            <div
              className={`quiz-save-status${saveState === 'error' ? ' quiz-save-status-error' : ''}`}
              role="status"
            >
              {saveState === 'saving' && (
                <><InlineSpinner size={16} /><span>Saving your results…</span></>
              )}
              {saveState === 'saved' && (
                <><IconCheck size={16} /><span>Saved to your progress</span></>
              )}
              {saveState === 'error' && (
                <>
                  <span>Couldn't save, retrying…</span>
                  {onRetrySave && (
                    <button className="quiz-save-retry-btn" onClick={onRetrySave}>
                      Retry now
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* XP Award block */}
        {xpAward && xpAward.earned > 0 && (
          <XpBlock xpAward={xpAward} onLevelUp={handleLevelUp} />
        )}

        {/* Result rows */}
        <div className="quiz-result-rows" aria-label="Answer review">
          {items.map((r) => {
            const isAlmost = (r.kind === 'fill-blank' || r.kind === 'freeform' || r.kind === 'translate') && !!r.almost
            const feedback = (r.kind === 'fill-blank' || r.kind === 'freeform' || r.kind === 'translate') ? r.feedback : undefined
            const needsCorrection = !r.correct || isAlmost
            const userAns = getUserAnswer(r)
            const correctAns = getCorrectAnswer(r)
            // Show inline spinner for wrong written answers while server is confirming
            const isWritten = r.kind === 'fill-blank' || r.kind === 'freeform' || r.kind === 'translate'
            const isPending =
              saveState === 'saving' && isWritten && !r.correct && !r.almost
            // Show "Couldn't check" note when save timed out before server confirmed
            const isUnconfirmed =
              saveState === 'error' && isWritten && !r.correct && !r.almost

            const rowClass = isAlmost
              ? 'quiz-result-row quiz-result-almost'
              : r.correct
              ? 'quiz-result-row quiz-result-correct'
              : 'quiz-result-row quiz-result-incorrect'

            const icon = isPending
              ? <InlineSpinner size={18} />
              : isAlmost
              ? <IconAlmost />
              : r.correct
              ? <IconCheck />
              : <IconX />

            return (
              <div key={r.item_id} className={rowClass}>
                <span className="quiz-result-icon">{icon}</span>
                <div className="quiz-result-content">
                  <div className="quiz-result-prompt">{getPromptText(r)}</div>
                  {r.kind === 'fill-blank' && r.translation && (
                    <div className="quiz-result-translation">{r.translation}</div>
                  )}
                  <div className="quiz-result-correction">
                    {needsCorrection && isAlmost &&
                      (r.kind === 'fill-blank' || r.kind === 'freeform' || r.kind === 'translate') &&
                      r.wrong_token_start !== undefined &&
                      r.wrong_token_end !== undefined &&
                      r.replacement ? (
                      <InlineHighlight
                        typedAnswer={r.typed_answer}
                        wrongStart={r.wrong_token_start}
                        wrongEnd={r.wrong_token_end}
                        replacement={r.replacement}
                        reason={r.reason}
                      />
                    ) : needsCorrection ? (
                      <div className="quiz-result-correction-row">
                        {/* Wrong/almost answer — no gloss: directive says no lookups on mistakes */}
                        <span className={`quiz-result-wrong${isAlmost ? ' quiz-result-wrong-almost' : ''}`}>
                          {userAns}
                        </span>
                        <span className="quiz-result-arrow" aria-hidden="true">
                          <IconArrowRight />
                        </span>
                        {/* Correct answer — gloss ON so the learner can look it up */}
                        <span className="quiz-result-right"><GermanText text={correctAns} /></span>
                      </div>
                    ) : (
                      // User's correct answer — gloss ON for review
                      <span className="quiz-result-answer-given"><GermanText text={userAns} /></span>
                    )}
                    {feedback && !isAlmost && (
                      <div className="quiz-result-feedback">{feedback}</div>
                    )}
                    {r.kind === 'translate' && r.also_correct && (
                      <div className="tr-also">
                        <span className="tr-also-label">Also correct</span>
                        {r.also_correct}
                      </div>
                    )}
                    {isUnconfirmed && (
                      <div className="quiz-result-unconfirmed">
                        Couldn't check this answer
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* To work on */}
        {work_on && (
          <div className="quiz-work-on">
            <div className="quiz-work-on-label">To work on</div>
            <div className="quiz-work-on-body">{work_on}</div>
          </div>
        )}

        {/* Actions */}
        <div className="quiz-result-actions">
          <button
            className="btn btn-md btn-ghost"
            onClick={handleTakeAgain}
            disabled={savingRetake}
          >
            <IconRotateCcw /> Take again
          </button>
          {onKeepGoing ? (
            <>
              <button className="btn btn-md btn-primary" onClick={onKeepGoing}>{keepGoingLabel}</button>
              <button className="btn btn-md btn-ghost" onClick={onClose}>{exitLabel}</button>
            </>
          ) : (
            <button className="btn btn-md btn-primary" onClick={onClose}>{exitLabel}</button>
          )}
        </div>
        {/* View all results (only when linked to a chat widget) */}
        {widgetId && (
          <div className="quiz-all-results-link">
            <button className="quiz-all-results-btn" onClick={handleViewAllResults}>
              View all results
            </button>
          </div>
        )}

      </div>
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- All-results screen ----

interface QuizAllResultsProps {
  widget: GeneratedQuizWidget
  pastAttempts: PastAttemptRow[] | null
  loading: boolean
  onBack: () => void
  onRetake: () => void
}

function QuizAllResultsScreen({
  widget,
  pastAttempts,
  loading,
  onBack,
  onRetake,
}: QuizAllResultsProps) {
  const overlayRef = useRef<HTMLDivElement>(null)

  // Lock body scroll
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // Escape → back
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onBack() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onBack])

  const formatDate = (ts: number) => {
    try {
      return new Date(ts * 1000).toLocaleDateString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric',
      })
    } catch { return '' }
  }

  const overlay = (
    <div
      ref={overlayRef}
      className="quiz-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`All results: ${widget.title}`}
      tabIndex={-1}
    >
      <FullScreenTopBar
        title={shortTitle(widget.title)}
        counter="All results"
        onClose={onBack}
        closeLabel="Back to results"
      />
      <div className="quiz-body quiz-body-results">
        {loading && (
          <div className="quiz-all-results-loading">
            <InlineSpinner size={20} />
          </div>
        )}
        {!loading && pastAttempts !== null && pastAttempts.length === 0 && (
          <p className="quiz-all-results-empty">No past results yet.</p>
        )}
        {!loading && pastAttempts && pastAttempts.length > 0 && (
          <div className="quiz-all-results-rows" role="list" aria-label="Past attempts">
            {pastAttempts.map((a, i) => (
              <div key={a.id} className="quiz-all-results-row" role="listitem">
                <div className="quiz-all-results-row-score">
                  {a.score_correct}&thinsp;/&thinsp;{a.score_total}
                </div>
                <div className="quiz-all-results-row-meta">
                  <span className="quiz-all-results-row-date">{formatDate(a.completed_at)}</span>
                  {i === 0 && (
                    <span className="quiz-all-results-row-current">Latest</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="quiz-result-actions">
          <button className="btn btn-md btn-ghost" onClick={onRetake}>
            <IconRotateCcw /> Take again
          </button>
          <button className="btn btn-md btn-primary" onClick={onBack}>
            Back to results
          </button>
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
  /** Ref forwarded to the typed-answer input (fill-blank / freeform) for imperative focus. */
  inputRef?: React.RefObject<HTMLInputElement | null>
  /** Called when the user double-taps their selected MC option to advance immediately. */
  onAdvance?: () => void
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
            const isSelectedOpt = answered && mcPicked?.selected_index === i
            const isOtherOpt = answered && !isSelectedOpt
            return (
              <button
                key={`${item.item_id}-${i}`}
                className={`quiz-opt ${state}`}
                disabled={isOtherOpt}
                style={{ touchAction: 'manipulation' }}
                aria-pressed={answered ? isSelectedOpt : undefined}
                aria-label={isSelectedOpt ? `${opt} — tap again for next question` : undefined}
                onClick={() => {
                  if (!answered) {
                    args.onPick({ item_id: item.item_id, kind: 'multiple-choice', selected_index: i })
                  } else if (isSelectedOpt) {
                    args.onAdvance?.()
                  }
                }}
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
          {parts[0]}<span className="quiz-blank">___</span>{parts[1] ?? ''}
        </div>
        {item.translation && <div className="quiz-translation">{item.translation}</div>}
        {item.hint && !item.translation && <div className="quiz-hint">{item.hint}</div>}
        <div className="quiz-input-row">
          <input
            ref={args.inputRef}
            type="text"
            name="quiz-answer"
            className="quiz-input"
            name="quiz-answer"
            lang="de"
            autoCorrect="off"
            autoCapitalize="none"
            autoComplete="off"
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
              className="btn btn-md btn-primary quiz-submit"
              disabled={!args.draft.trim()}
              onClick={() => {
                const text = args.draft.trim()
                if (text) args.onPick({ item_id: item.item_id, kind: 'fill-blank', typed_answer: text })
              }}
            >
              Check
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
        <p ref={args.questionHeadingRef} className="quiz-question" tabIndex={-1}>Which article?</p>
        <p className="quiz-noun-big">{item.noun}</p>
        <div className="quiz-options quiz-options-grid">
          {(['der', 'die', 'das'] as const).map((article) => {
            let state = ''
            if (answered && gpPicked) {
              if (article === item.correct_article) state = 'quiz-opt-correct'
              else if (article === gpPicked.selected_article) state = 'quiz-opt-wrong'
              else state = 'quiz-opt-dim'
            }
            const isSelectedOpt = answered && gpPicked?.selected_article === article
            const isOtherOpt = answered && !isSelectedOpt
            return (
              <button
                key={`${item.item_id}-${article}`}
                className={`quiz-opt ${state}`}
                disabled={isOtherOpt}
                style={{ touchAction: 'manipulation' }}
                aria-pressed={answered ? isSelectedOpt : undefined}
                aria-label={isSelectedOpt ? `${article} — tap again for next question` : undefined}
                onClick={() => {
                  if (!answered) {
                    args.onPick({ item_id: item.item_id, kind: 'gender-pick', selected_article: article })
                  } else if (isSelectedOpt) {
                    args.onAdvance?.()
                  }
                }}
              >
                {article}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  if (item.kind === 'translate') {
    const dirLabel = item.direction === 'to_en' ? 'Translate into English' : 'Translate into German'
    const targetLang = item.direction === 'to_en' ? 'en' : 'de'
    return (
      <div className="quiz-fill">
        <span className="tr-dir">{dirLabel}</span>
        <p ref={args.questionHeadingRef as React.RefObject<HTMLParagraphElement>} className="quiz-question" tabIndex={-1}>{item.source}</p>
        <div className="tr-stack">
          <textarea
            className="quiz-input tr-area"
            name="quiz-answer"
            lang={targetLang}
            autoCorrect="off"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            rows={2}
            placeholder={answered ? undefined : 'Type your answer…'}
            aria-label="Your translation"
            value={args.draft}
            disabled={answered}
            onChange={(e) => {
              args.setDraft(e.target.value)
              const el = e.target
              el.style.height = 'auto'
              el.style.height = `${el.scrollHeight + 2}px`
            }}
            onKeyDown={(e) => {
              // Cmd/Ctrl+Enter submits on desktop; plain Enter inserts a newline
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault()
                const text = args.draft.trim()
                if (text && !answered) args.onPick({ item_id: item.item_id, kind: 'translate', typed_answer: text })
              }
            }}
            autoFocus={!answered}
          />
          {!answered && (
            <button
              className="btn btn-md btn-primary quiz-submit"
              disabled={!args.draft.trim()}
              onClick={() => {
                const text = args.draft.trim()
                if (text) args.onPick({ item_id: item.item_id, kind: 'translate', typed_answer: text })
              }}
            >
              Check
            </button>
          )}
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
          ref={args.inputRef}
          type="text"
          name="quiz-answer"
          className="quiz-input"
          name="quiz-answer"
          lang="de"
          autoCorrect="off"
          autoCapitalize="none"
          autoComplete="off"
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
            className="btn btn-md btn-primary quiz-submit"
            disabled={!args.draft.trim()}
            onClick={() => {
              const text = args.draft.trim()
              if (text) args.onPick({ item_id: item.item_id, kind: 'freeform', typed_answer: text })
            }}
          >
            Check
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
  if (item.kind === 'translate') {
    // Server grades translate items; this text shows while waiting for the server result.
    return 'Checking…'
  }
  return 'Antwort gesendet.'
}

function getPromptText(r: GeneratedQuizItemResult): React.ReactNode {
  if (r.kind === 'multiple-choice') return r.prompt
  if (r.kind === 'fill-blank') {
    const parts = r.sentence.split('___')
    return <>{parts[0]}<span className="quiz-blank">___</span>{parts[1] ?? ''}</>
  }
  if (r.kind === 'gender-pick') return r.noun
  if (r.kind === 'translate') return r.source
  return r.prompt
}

function getUserAnswer(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') {
    return r.selected_index >= 0 ? r.options[r.selected_index] : '(no answer)'
  }
  if (r.kind === 'fill-blank' || r.kind === 'freeform' || r.kind === 'translate') return r.typed_answer || '(empty)'
  if (r.kind === 'gender-pick') return r.selected_article ?? '(no answer)'
  return '?'
}

function getCorrectAnswer(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') return r.options[r.correct_index]
  if (r.kind === 'fill-blank') return r.expected
  if (r.kind === 'freeform') return r.expected
  if (r.kind === 'gender-pick') return r.correct_article
  if (r.kind === 'translate') return r.reference
  return '?'
}

// ---- Results skeleton (shown when a finished quiz is reopened, results loading) ----

export function QuizResultsSkeleton({
  widget,
  onClose,
}: {
  widget: GeneratedQuizWidget
  onClose: () => void
}) {
  // Lock body scroll
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose() }
  }

  const overlay = (
    <div
      className="quiz-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Loading results: ${widget.title}`}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <FullScreenTopBar
        title={shortTitle(widget.title)}
        counter="done"
        onClose={onClose}
        closeLabel="Close quiz"
      />
      <div className="quiz-progress-bar">
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: '100%' }} />
        </div>
      </div>
      <div className="quiz-body quiz-body-results">
        <div className="quiz-score-wrap quiz-score-skeleton-wrap">
          <InlineSpinner size={30} />
          <div className="quiz-score-skeleton-label">Loading your results…</div>
        </div>
        <div className="quiz-result-rows">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="quiz-result-row quiz-result-skeleton-row">
              <div className="quiz-result-skeleton-line" style={{ width: '80%' }} />
              <div className="quiz-result-skeleton-line" style={{ width: '45%' }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  return createPortal(overlay, document.body)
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
