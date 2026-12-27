/**
 * ConjugationDrill — full-screen overlay for the conjugation verb-table activity.
 *
 * Behavior:
 *  - One verb at a time. 6 rows: ich / du / er/sie/es / wir / ihr / sie/Sie.
 *  - Each row has a text input. Enter moves focus to the next row.
 *  - Check button grades all 6 rows at once.
 *  - Correct rows: show form plain. Wrong rows: quiz correction pattern
 *    (.quiz-result-wrong + arrow + .quiz-result-right). Empty rows: show
 *    correct form only. No strikethrough.
 *  - Escape closes/cancels if no answer submitted yet; after submit, Escape
 *    advances to summary.
 *  - After grading, Weiter advances to next verb or summary.
 *  - Summary: per-verb score rows, total, XP if present, done button.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type {
  ConjugationWidget,
  ConjugationDrillVerb,
  ConjugationPerson,
  ConjugationAnswer,
  ConjugationFormResult,
} from '../../shared/types/widgets'
import { CONJUGATION_PERSONS } from '../../shared/types/widgets'
import { FullScreenTopBar } from '../FullScreenTopBar'
import { XpBlock, LevelUpOverlay } from '../XpBlock'
import type { XpAwardData } from '../XpBlock'

import { IconCheck, IconX, IconArrowRight } from './icons'
import { ChatEntryCard } from './ChatEntryCard'

// ---- Helpers ----

function normalizeConjugation(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

function gradeForm(typed: string, expected: string): boolean {
  if (!expected) return false
  return normalizeConjugation(typed) === normalizeConjugation(expected)
}

/** Build per-form results for a single verb from typed inputs. */
function buildFormResults(
  typedForms: Record<ConjugationPerson, string>,
  verb: ConjugationDrillVerb,
): ConjugationFormResult[] {
  return CONJUGATION_PERSONS.map((person) => {
    const typed = typedForms[person] ?? ''
    const expected = verb.forms[person] ?? ''
    return { person, typed, expected, correct: gradeForm(typed, expected) }
  })
}

// ---- Sub-components ----

/** One row in the drill table (input phase). */
function DrillRow({
  person,
  value,
  inputRef,
  disabled,
  onChange,
  onEnter,
}: {
  person: ConjugationPerson
  value: string
  inputRef?: React.RefObject<HTMLInputElement>
  disabled: boolean
  onChange: (v: string) => void
  onEnter: () => void
}) {
  return (
    <div className="cj-row">
      <span className="cj-person">{person}</span>
      <div className="cj-cell">
        <input
          ref={inputRef}
          className="cj-answer quiz-input"
          type="text"
          value={value}
          disabled={disabled}
          lang="de"
          autoCorrect="off"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onEnter()
            }
          }}
        />
      </div>
    </div>
  )
}

/** One row in the results phase — shows graded result. */
function ResultRow({ result }: { result: ConjugationFormResult }) {
  const { person, typed, expected, correct } = result
  const isEmpty = typed.trim() === ''

  return (
    <div className={`cj-row ${correct ? 'cj-ok' : 'cj-bad'}`}>
      <span className="cj-person">{person}</span>
      <div className="cj-cell">
        {correct ? (
          <span className="cj-answer-plain">{typed}</span>
        ) : isEmpty ? (
          /* Empty answer: show correct form only */
          <span className="quiz-result-right">{expected}</span>
        ) : (
          /* Wrong answer: quiz correction pattern */
          <span className="quiz-result-correction-row">
            <span className="quiz-result-wrong">{typed}</span>
            <span className="quiz-result-arrow"><IconArrowRight /></span>
            <span className="quiz-result-right">{expected}</span>
          </span>
        )}
      </div>
      <span className="cj-mark">{correct ? <IconCheck /> : <IconX />}</span>
    </div>
  )
}

// ---- Verb screen ----

interface VerbScreenProps {
  verb: ConjugationDrillVerb
  verbIndex: number
  verbTotal: number
  onSubmit: (forms: Record<ConjugationPerson, string>) => void
  onClose: () => void
}

function VerbScreen({ verb, verbIndex, verbTotal, onSubmit, onClose }: VerbScreenProps) {
  const [typedForms, setTypedForms] = useState<Record<ConjugationPerson, string>>(
    () => Object.fromEntries(CONJUGATION_PERSONS.map((p) => [p, ''])) as Record<ConjugationPerson, string>
  )
  const [graded, setGraded] = useState<ConjugationFormResult[] | null>(null)

  // Input refs for keyboard navigation
  const inputRefs = useRef<Array<React.RefObject<HTMLInputElement>>>(
    CONJUGATION_PERSONS.map(() => React.createRef<HTMLInputElement>())
  )

  // Auto-focus first row on mount or verb change
  useEffect(() => {
    setTypedForms(Object.fromEntries(CONJUGATION_PERSONS.map((p) => [p, ''])) as Record<ConjugationPerson, string>)
    setGraded(null)
    // Small delay to allow portal mount
    const t = setTimeout(() => inputRefs.current[0]?.current?.focus(), 60)
    return () => clearTimeout(t)
  }, [verb.verb_id])

  // Focus first empty row after grading
  useEffect(() => {
    if (graded) {
      const firstWrong = graded.findIndex((r) => !r.correct)
      if (firstWrong >= 0) {
        // No re-focus — graded rows are readonly; Weiter button focus instead
      }
    }
  }, [graded])

  const handleChange = useCallback((person: ConjugationPerson, v: string) => {
    setTypedForms((prev) => ({ ...prev, [person]: v }))
  }, [])

  const handleEnter = useCallback((idx: number) => {
    if (idx < CONJUGATION_PERSONS.length - 1) {
      inputRefs.current[idx + 1]?.current?.focus()
    } else {
      // Last row — trigger check if something was typed
      const anyTyped = CONJUGATION_PERSONS.some((p) => typedForms[p].trim() !== '')
      if (anyTyped) {
        const results = buildFormResults(typedForms, verb)
        setGraded(results)
      }
    }
  }, [typedForms, verb])

  const handleCheck = useCallback(() => {
    const results = buildFormResults(typedForms, verb)
    setGraded(results)
  }, [typedForms, verb])

  const handleWeiter = useCallback(() => {
    // Send typed forms up
    onSubmit(typedForms)
  }, [typedForms, onSubmit])

  // Escape: close if not yet graded; after grading advance
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (!graded) {
        onClose()
      } else {
        handleWeiter()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [graded, handleWeiter, onClose])

  const anyTyped = CONJUGATION_PERSONS.some((p) => typedForms[p].trim() !== '')
  const progress = verbIndex / verbTotal

  return (
    <>
      {/* Progress bar */}
      <div className="quiz-progress-bar">
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>

      {/* Scrollable body */}
      <div className="quiz-body">
        <div className="quiz-body-inner">
          {/* Verb header */}
          <div className="cj-head">
            <div className="cj-tense">{verb.tense}</div>
            <div className="cj-verb">{verb.infinitive}</div>
            {verb.english && <div className="cj-gloss">{verb.english}</div>}
          </div>

          {/* Conjugation table */}
          <div className="cj-table" role="group" aria-label={`Conjugation table for ${verb.infinitive}`}>
            {CONJUGATION_PERSONS.map((person, idx) =>
              graded ? (
                <ResultRow key={person} result={graded[idx]} />
              ) : (
                <DrillRow
                  key={person}
                  person={person}
                  value={typedForms[person]}
                  inputRef={inputRefs.current[idx]}
                  disabled={false}
                  onChange={(v) => handleChange(person, v)}
                  onEnter={() => handleEnter(idx)}
                />
              )
            )}
          </div>

          {/* Footer buttons */}
          <div className="cj-foot">
            {!graded ? (
              <button
                className="btn btn-primary btn-md"
                onClick={handleCheck}
                disabled={!anyTyped}
              >
                Check
              </button>
            ) : (
              <button
                className="btn btn-primary btn-md quiz-weiter"
                onClick={handleWeiter}
                autoFocus
              >
                {verbIndex + 1 < verbTotal ? 'Next verb' : 'See results'}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  )
}

// ---- Summary screen ----

interface SummaryScreenProps {
  verbs: ConjugationDrillVerb[]
  verbResults: Array<{ typedForms: Record<ConjugationPerson, string>; formResults: ConjugationFormResult[] }>
  xpAward?: XpAwardData | null
  onDone: () => void
}

function SummaryScreen({ verbs, verbResults, xpAward, onDone }: SummaryScreenProps) {
  const [levelUpDismissed, setLevelUpDismissed] = useState(false)
  const totalCorrect = verbResults.reduce((s, r) => s + r.formResults.filter((f) => f.correct).length, 0)
  const totalPossible = verbs.length * 6

  return (
    <>
      {/* No progress bar on summary */}
      <div className="quiz-body">
        <div className="quiz-body-inner">
          {/* Score headline — above the per-verb table, matching mock */}
          <p className="cj-title">
            {totalCorrect}/{totalPossible} correct
          </p>

          {/* Per-verb score rows */}
          <div className="cj-sum">
            {verbResults.map((vr, i) => {
              const verb = verbs[i]
              const score = vr.formResults.filter((f) => f.correct).length
              return (
                <div key={verb.verb_id} className="cj-sum-row">
                  <span className="cj-sum-verb">{verb.infinitive}</span>
                  <span className="cj-sum-score">{score}/6</span>
                </div>
              )
            })}
          </div>

          {xpAward && (
            <XpBlock xpAward={xpAward} />
          )}

          {/* Done button — right-aligned in cj-foot, matching mock */}
          <div className="cj-foot">
            <button
              className="btn btn-primary btn-md"
              onClick={onDone}
              autoFocus
            >
              Done
            </button>
          </div>
        </div>
      </div>

      {xpAward?.leveled_up && !levelUpDismissed && (
        <LevelUpOverlay
          newLevel={xpAward.new_level}
          onDismiss={() => setLevelUpDismissed(true)}
        />
      )}
    </>
  )
}

// ---- Top-level component ----

export interface ConjugationDrillActiveProps {
  widget: ConjugationWidget
  xpAward?: XpAwardData | null
  onSubmit: (answers: ConjugationAnswer[]) => void
  onClose: () => void
}

export function ConjugationDrillActive({
  widget,
  xpAward,
  onSubmit,
  onClose,
}: ConjugationDrillActiveProps) {
  const [verbIndex, setVerbIndex] = useState(0)
  const [phase, setPhase] = useState<'drill' | 'summary'>('drill')
  const [collectedForms, setCollectedForms] = useState<
    Array<{ typedForms: Record<ConjugationPerson, string>; formResults: ConjugationFormResult[] }>
  >([])

  const { verbs } = widget
  const verb = verbs[verbIndex]

  const handleVerbSubmit = useCallback((typedForms: Record<ConjugationPerson, string>) => {
    const formResults = buildFormResults(typedForms, verb)
    const updated = [...collectedForms, { typedForms, formResults }]
    setCollectedForms(updated)

    if (verbIndex + 1 < verbs.length) {
      setVerbIndex(verbIndex + 1)
    } else {
      // All verbs done — go to summary
      setPhase('summary')
    }
  }, [verb, collectedForms, verbIndex, verbs.length])

  const handleDone = useCallback(() => {
    // Build ConjugationAnswer array and emit
    const answers: ConjugationAnswer[] = verbs.map((v, i) => ({
      verb_id: v.verb_id,
      typed_forms: collectedForms[i]?.typedForms ??
        (Object.fromEntries(CONJUGATION_PERSONS.map((p) => [p, ''])) as Record<ConjugationPerson, string>),
    }))
    onSubmit(answers)
  }, [verbs, collectedForms, onSubmit])

  const overlay = (
    <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Conjugation drill">
      <FullScreenTopBar
        title="Conjugation"
        counter={phase === 'drill' ? `${verbIndex + 1} / ${verbs.length}` : undefined}
        onClose={onClose}
        closeLabel="Close conjugation drill"
      />

      {phase === 'drill' && verb ? (
        <VerbScreen
          key={verb.verb_id}
          verb={verb}
          verbIndex={verbIndex}
          verbTotal={verbs.length}
          onSubmit={handleVerbSubmit}
          onClose={onClose}
        />
      ) : (
        <SummaryScreen
          verbs={verbs}
          verbResults={collectedForms}
          xpAward={xpAward}
          onDone={handleDone}
        />
      )}
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- Chat card ----

/** The drill's card in the chat. The drill opens only when this is tapped. */
export function ConjugationChatEntry({
  widget,
  onOpen,
}: {
  widget: ConjugationWidget
  onOpen: () => void
}) {
  const count = widget.verbs.length
  const names = widget.verbs.map((v) => v.infinitive).join(', ')
  return (
    <ChatEntryCard
      title="Conjugation drill"
      meta={`${count} ${count === 1 ? 'verb' : 'verbs'} · ${names}`}
      actionLabel="Start drill"
      primary
      ariaLabel={`Start drill: ${names}`}
      onOpen={onOpen}
    />
  )
}

// ---- Result display (chat history) ----

export interface ConjugationDrillResultProps {
  widget: ConjugationWidget
  score: number
  total: number
  onRetake?: () => void
}

export function ConjugationDrillResult({
  widget,
  score,
  total,
  onRetake,
}: ConjugationDrillResultProps) {
  return (
    <div className="cj-result-entry">
      <span className="cj-result-label">Conjugation</span>
      <span className="cj-result-score">{score}/{total}</span>
      {onRetake && (
        <button className="btn btn-ghost btn-sm" onClick={onRetake}>
          Redo
        </button>
      )}
    </div>
  )
}
