import { useState, useRef } from 'react'
import type {
  GenderPickWidget,
  GenderPickAnswer,
  GenderPickCardResult,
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
  widget: GenderPickWidget
  onSubmit: (answers: GenderPickAnswer[]) => void
}

export function GenderPickActive({ widget, onSubmit }: ActiveProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<Map<string, 'der' | 'die' | 'das'>>(new Map())
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const advanceFnRef = useRef<(() => void) | null>(null)

  const card = widget.cards[currentIndex]
  const isLast = currentIndex === widget.cards.length - 1
  const selected = answers.get(card?.card_id)

  const selectArticle = (article: 'der' | 'die' | 'das') => {
    // Double-tap on already-selected article: advance immediately
    if (selected === article) {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
      advanceFnRef.current?.()
      advanceFnRef.current = null
      return
    }
    // Another article is already selected: do nothing
    if (selected !== undefined) return
    // First tap: record and schedule auto-advance after 400ms
    const next = new Map(answers)
    next.set(card.card_id, article)
    setAnswers(next)

    const doAdvance = isLast
      ? () => {
          onSubmit(
            widget.cards.map((c) => ({
              card_id: c.card_id,
              selected_article: next.get(c.card_id) || 'der',
            })),
          )
        }
      : () => setCurrentIndex((i) => i + 1)

    advanceFnRef.current = doAdvance
    timeoutRef.current = setTimeout(() => {
      advanceFnRef.current = null
      timeoutRef.current = null
      doAdvance()
    }, 400)
  }

  if (!card) return null

  return (
    <div className="gp-widget" role="region" aria-label={`Gender ${currentIndex + 1} of ${widget.cards.length}`}>
      <div className="gp-header">
        <span className="gp-header-title">Gender</span>
        <span className="gp-header-counter" aria-live="polite">
          {currentIndex + 1} / {widget.cards.length}
        </span>
      </div>
      <div className="gp-noun">{card.noun}</div>
      <div className="gp-options" role="group" aria-label="Article options">
        {(['der', 'die', 'das'] as const).map((article) => (
          <button
            key={article}
            className={`gp-option${selected === article ? ' gp-option-selected' : ''}`}
            onClick={() => selectArticle(article)}
            disabled={selected !== undefined && selected !== article}
            style={{ touchAction: 'manipulation' }}
            aria-pressed={selected === article}
            aria-label={selected === article ? `${article} — tap again for next` : undefined}
          >
            {article}
          </button>
        ))}
      </div>
    </div>
  )
}

interface ResultProps {
  widget: GenderPickWidget
  cards: GenderPickCardResult[]
  score: number
  total: number
  onRetake?: () => void
  xpAward?: XpAwardData
}

export function GenderPickResult({ widget: _widget, cards, score, total, onRetake, xpAward }: ResultProps) {
  const { trigger: triggerLevelUp, next: nextLevelUp, active: levelUpActive, currentLevel: levelUpLevel, isLast: levelUpIsLast } = useLevelUpSequence()

  return (
    <div className="gp-widget gp-result" role="region" aria-label="Gender results">
      <div className="gp-score-wrap">
        <span className="gp-score-big">{score} / {total}</span>
        <span className="gp-score-sub">correct</span>
      </div>
      <div className="gp-result-rows">
        {cards.map((card) => (
          <div
            key={card.card_id}
            className={`gp-result-row ${card.correct ? 'gp-result-row-ok' : 'gp-result-row-wrong'}`}
          >
            <div className="gp-ic-wrap" aria-hidden="true">
              {card.correct ? <IconCheck /> : <IconX />}
            </div>
            <div className="gp-rt">
              {card.correct ? (
                <div className="gp-row-line">
                  <span className="gp-result-article">{card.correct_article}</span>
                  <span className="gp-result-noun">{card.noun}</span>
                </div>
              ) : (
                <>
                  <span className="gp-result-noun">{card.noun}</span>
                  <div className="gp-result-answer-row">
                    <span className="gp-result-yours">{card.selected_article}</span>
                    <IconArrowRight />
                    <span className="gp-result-correct">{card.correct_article}</span>
                  </div>
                </>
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
        <div className="gp-actions">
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
