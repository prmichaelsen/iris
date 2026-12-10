import { useState } from 'react'
import type {
  FlashcardFreeformWidget,
  FlashcardFreeformResult,
} from '../../shared/types/widgets'
import { XpBlock, LevelUpOverlay, useLevelUpSequence } from '../XpBlock'
import type { XpAwardData } from '../XpBlock'

function IconCheck() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3.4 12.6c1.9 1.4 3.6 3.2 5.1 5.1C12 12 15.7 7.3 20.6 3.6c.6 0 1 .5.8 1.1C16.6 8.9 12.6 14 9.6 20.2c-.4.6-1.3.6-1.6 0-1.3-2.2-2.9-4.2-4.9-5.9-.6-.5-.4-1.6.3-1.7z"
        fill="#7fa86a"
        stroke="#7fa86a"
        strokeWidth="1.3"
        strokeLinejoin="round"
        transform="skewX(-6) translate(1.5 0)"
      />
    </svg>
  )
}

function IconX() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5.2 5.8c4.6 3.4 8.9 7.6 13.4 13.1-.2.6-.7.9-1.3.8C13.1 14.9 9.3 11 4.6 7c-.2-.6.1-1.1.6-1.2z"
        fill="#d07a55"
        stroke="#d07a55"
        strokeWidth="1.3"
        strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
      <path
        d="M18.6 4.6c-4.1 4.6-8.4 9.4-12.6 14.6-.6 0-1-.4-1-1 3.9-5.4 8-10.4 12.3-14.8.6-.2 1.2.4 1.3 1.2z"
        fill="#d07a55"
        stroke="#d07a55"
        strokeWidth="1.3"
        strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
    </svg>
  )
}

function IconArrowRight() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#a39b8e"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

function IconRotateCcw() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  )
}

interface ActiveProps {
  widget: FlashcardFreeformWidget
  onSubmit: (answer: string) => void
}

export function FlashcardFreeformActive({ widget, onSubmit }: ActiveProps) {
  const [answer, setAnswer] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = () => {
    if (submitted) return
    setSubmitted(true)
    onSubmit(answer)
  }

  return (
    <div className="fcf-widget" role="region" aria-label="Flashcard">
      <div className="fcf-header">
        <span className="fcf-header-title">Flashcards</span>
        <span className="fcf-header-counter">1 / 1</span>
      </div>
      <div className="fcf-word">{widget.word}</div>
      <div className="fcf-hint">Was heißt das auf Englisch?</div>
      <div className="fcf-inp">
        <input
          type="text"
          className="fcf-input"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSubmit()
          }}
          placeholder="Type the meaning…"
          aria-label="Meaning"
          disabled={submitted}
          autoFocus
        />
        <button
          className="btn btn-md btn-primary"
          onClick={handleSubmit}
          disabled={submitted || !answer.trim()}
        >
          {submitted ? '…' : 'check'}
        </button>
      </div>
    </div>
  )
}

interface ResultProps {
  result: FlashcardFreeformResult
  onRetake?: () => void
  xpAward?: XpAwardData
}

export function FlashcardFreeformResult({ result, onRetake, xpAward }: ResultProps) {
  const score = result.correct ? 1 : 0
  const { trigger: triggerLevelUp, next: nextLevelUp, active: levelUpActive, currentLevel: levelUpLevel, isLast: levelUpIsLast } = useLevelUpSequence()

  return (
    <div className="fcf-widget fcf-result" role="region" aria-label="Flashcard result">
      <div className="fcf-score-wrap">
        <span className="fcf-score-big">{score} / 1</span>
        <span className="fcf-score-sub">correct</span>
      </div>
      <div className="fcf-result-rows">
        <div
          className={`fcf-result-row ${result.correct ? 'fcf-result-row-ok' : 'fcf-result-row-wrong'}`}
        >
          <div className="fcf-ic-wrap" aria-hidden="true">
            {result.correct ? <IconCheck /> : <IconX />}
          </div>
          <div className="fcf-rt">
            {result.correct ? (
              <div className="fcf-row-line">
                <span className="fcf-result-word">{result.word}</span>
                <span className="fcf-result-meaning">{result.correct_answer}</span>
              </div>
            ) : (
              <>
                <span className="fcf-result-word">{result.word}</span>
                <div className="fcf-result-answer-row">
                  <span className="fcf-result-yours">{result.user_answer || '(empty)'}</span>
                  <IconArrowRight />
                  <span className="fcf-result-correct">{result.correct_answer}</span>
                </div>
              </>
            )}
            {result.claude_explanation && (
              <div className="fcf-explanation">{result.claude_explanation}</div>
            )}
            {result.grading_method === 'fuzzy' && result.correct && (
              <div className="fcf-explanation">
                Your answer is a synonym for &ldquo;{result.correct_answer}&rdquo;
              </div>
            )}
          </div>
        </div>
      </div>
      {xpAward && xpAward.earned > 0 && (
        <XpBlock
          xpAward={xpAward}
          onLevelUp={(steps) => { if (steps.length > 0) triggerLevelUp(steps) }}
        />
      )}
      {onRetake && (
        <div className="fcf-actions">
          <button className="btn btn-md btn-ghost" onClick={onRetake}>
            <IconRotateCcw />
            Take again
          </button>
        </div>
      )}
      {levelUpActive && (
        <LevelUpOverlay
          newLevel={levelUpLevel}
          isLast={levelUpIsLast}
          onDismiss={nextLevelUp}
        />
      )}
    </div>
  )
}
