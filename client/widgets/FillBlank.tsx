import { useState, useRef } from 'react'
import type {
  FillBlankWidget,
  FillBlankAnswer,
  FillBlankCardResult,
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
  widget: FillBlankWidget
  onSubmit: (answers: FillBlankAnswer[]) => void
}

export function FillBlankActive({ widget, onSubmit }: ActiveProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<Map<string, string>>(new Map())
  const [currentInput, setCurrentInput] = useState('')
  // Ref kept for imperative focus: called synchronously in the user-gesture
  // tick so iOS keeps the keyboard open between items.
  const inputRef = useRef<HTMLInputElement>(null)

  const card = widget.cards[currentIndex]
  const isLast = currentIndex === widget.cards.length - 1
  const hasAnswer = answers.has(card?.card_id)

  const handleSubmit = () => {
    if (!card || currentInput.trim() === '' && !hasAnswer) return

    const next = new Map(answers)
    next.set(card.card_id, currentInput.trim())
    setAnswers(next)

    if (isLast) {
      // Last item: submit without re-focusing — don't steal focus after Submit.
      setTimeout(() => {
        onSubmit(
          widget.cards.map((c) => ({
            card_id: c.card_id,
            typed_answer: next.get(c.card_id) ?? '',
          })),
        )
      }, 100)
    } else {
      // Focus synchronously in this user-gesture tick so iOS keeps the
      // keyboard open when the next item renders.
      inputRef.current?.focus()
      setCurrentInput('')
      setTimeout(() => setCurrentIndex((i) => i + 1), 100)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSubmit()
    }
  }

  if (!card) return null

  const parts = card.sentence.split('___')

  return (
    <div className="fb-widget" role="region" aria-label={`Fill in the blank ${currentIndex + 1} of ${widget.cards.length}`}>
      <div className="fb-header">
        <span className="fb-header-title">Fill in the Blank</span>
        <span className="fb-header-counter" aria-live="polite">
          {currentIndex + 1} / {widget.cards.length}
        </span>
      </div>
      <div className="fb-sentence">
        {parts[0]}
        <span className="fb-blank">___</span>
        {parts[1]}
      </div>
      {card.translation && <div className="fb-translation">{card.translation}</div>}
      {card.hint && !card.translation && <div className="fb-hint">{card.hint}</div>}
      <div className="fb-input-row">
        <input
          ref={inputRef}
          type="text"
          className="fb-input"
          name="quiz-answer"
          lang="de"
          autoCorrect="off"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          value={currentInput}
          onChange={(e) => setCurrentInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type the missing word..."
          autoFocus
        />
        <button
          className="btn btn-md btn-primary"
          onClick={handleSubmit}
          disabled={currentInput.trim() === '' && !hasAnswer}
        >
          {isLast ? 'Submit' : 'Next'}
        </button>
      </div>
    </div>
  )
}

interface ResultProps {
  widget: FillBlankWidget
  cards: FillBlankCardResult[]
  score: number
  total: number
  onRetake?: () => void
  xpAward?: XpAwardData
}

export function FillBlankResult({ widget: _widget, cards, score, total, onRetake, xpAward }: ResultProps) {
  const { trigger: triggerLevelUp, next: nextLevelUp, active: levelUpActive, currentLevel: levelUpLevel, isLast: levelUpIsLast } = useLevelUpSequence()

  return (
    <div className="fb-widget fb-result" role="region" aria-label="Fill in the blank results">
      <div className="fb-score-wrap">
        <span className="fb-score-big">{score} / {total}</span>
        <span className="fb-score-sub">correct</span>
      </div>
      <div className="fb-result-rows">
        {cards.map((card) => (
          <div
            key={card.card_id}
            className={`fb-result-row ${card.correct ? 'fb-result-row-ok' : 'fb-result-row-wrong'}`}
          >
            <div className="fb-ic-wrap" aria-hidden="true">
              {card.correct ? <IconCheck /> : <IconX />}
            </div>
            <div className="fb-rt">
              <div className="fb-result-sentence">{card.sentence}</div>
              {card.translation && (
                <div className="fb-translation">{card.translation}</div>
              )}
              {!card.correct && (
                <div className="fb-result-answer-row">
                  <span className="fb-result-yours">{card.typed_answer || '(empty)'}</span>
                  <IconArrowRight />
                  <span className="fb-result-correct">{card.expected}</span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {xpAward && xpAward.earned > 0 && (
        <XpBlock
          xpAward={xpAward}
          onLevelUp={(steps) => { if (steps.length > 0) triggerLevelUp(steps) }}
        />
      )}
      {onRetake && (
        <div className="fb-actions">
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
