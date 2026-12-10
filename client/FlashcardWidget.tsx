import { useState } from 'react'
import type {
  FlashcardMatchingWidget,
  FlashcardMatchingAnswer,
  FlashcardMatchingCardResult,
} from '../shared/types/widgets'
import { WordToken } from './WordHoverText'

/**
 * Extract the base lemma from a flashcard word entry for popover lookup.
 * Strips conjugation notes (comma-separated) and parenthetical forms.
 * Examples:
 *   "kümmern (sich), kümmert sich, hat sich gekümmert" → "kümmern"
 *   "das Wiederhören" → "das Wiederhören"
 *   "deshalb" → "deshalb"
 */
function extractBaseLemma(word: string): string {
  return word.split(',')[0].replace(/\s*\(.*?\)/g, '').trim()
}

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
  widget: FlashcardMatchingWidget
  onSubmit: (answers: FlashcardMatchingAnswer[]) => void
  /** Resume at this card index after reconnect (0-based). Default: 0. */
  initialIndex?: number
  /**
   * Previously recorded answers by card_id → selected_index.
   * Populated from widget_in_progress on reconnect so the final
   * onSubmit sends correct answers for already-answered cards.
   */
  savedAnswers?: Map<string, number>
}

export function FlashcardActive({ widget, onSubmit, initialIndex, savedAnswers }: ActiveProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex ?? 0)
  const [answers, setAnswers] = useState<Map<string, number>>(savedAnswers ?? new Map())

  const card = widget.cards[currentIndex]
  const isLast = currentIndex === widget.cards.length - 1
  const selected = answers.get(card?.card_id)

  const selectOption = (optionIndex: number) => {
    if (selected !== undefined) return
    const next = new Map(answers)
    next.set(card.card_id, optionIndex)
    setAnswers(next)

    if (isLast) {
      setTimeout(() => {
        onSubmit(
          widget.cards.map((c) => ({
            card_id: c.card_id,
            selected_index: next.get(c.card_id) ?? -1,
          })),
        )
      }, 400)
    } else {
      setTimeout(() => {
        // Blur the tapped element before advancing the card so iOS Safari
        // does not carry its sticky :hover/:focus state to the new card.
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        setCurrentIndex((i) => i + 1)
      }, 400)
    }
  }

  if (!card) return null

  return (
    <div className="fc-widget" role="region" aria-label={`Flashcard ${currentIndex + 1} of ${widget.cards.length}`}>
      <div className="fc-header">
        <span className="fc-header-title">Flashcards</span>
        <span className="fc-header-counter" aria-live="polite">
          {currentIndex + 1} / {widget.cards.length}
        </span>
      </div>
      <div className="fc-word">{card.word}</div>
      <div className="fc-options" role="group" aria-label="Answer options">
        {card.options.map((opt, i) => {
          let cls = 'fc-option'
          if (selected !== undefined) {
            if (i === card.correct_index) cls += ' fc-option-correct'
            else if (i === selected) cls += ' fc-option-wrong'
          }
          return (
            <button
              key={`${card.card_id}-${i}`}
              className={cls}
              onClick={() => selectOption(i)}
              disabled={selected !== undefined}
              aria-pressed={selected === i}
            >
              {opt}
            </button>
          )
        })}
      </div>
    </div>
  )
}

interface ResultProps {
  widget: FlashcardMatchingWidget
  cards: FlashcardMatchingCardResult[]
  score: number
  total: number
  onRetake?: () => void
}

export function FlashcardResult({ widget, cards, score, total, onRetake }: ResultProps) {
  return (
    <div className="fc-widget fc-result" role="region" aria-label="Flashcard results">
      <div className="fc-score-wrap">
        <span className="fc-score-big">{score} / {total}</span>
        <span className="fc-score-sub">correct</span>
      </div>
      <div className="fc-result-rows">
        {cards.map((card) => {
          const selectedOption =
            widget.cards.find((c) => c.card_id === card.card_id)
              ?.options[card.selected_index] ?? '?'
          return (
            <div
              key={card.card_id}
              className={`fc-result-row ${card.correct ? 'fc-result-row-ok' : 'fc-result-row-wrong'}`}
            >
              <div className="fc-ic-wrap" aria-hidden="true">
                {card.correct ? <IconCheck /> : <IconX />}
              </div>
              <div className="fc-rt">
                {card.correct ? (
                  <div className="fc-row-line">
                    <span className="fc-result-word">
                      <WordToken
                        word={extractBaseLemma(card.word)}
                        display={card.word}
                        lang="de"
                      />
                    </span>
                    <span className="fc-result-meaning">{card.correct_answer}</span>
                  </div>
                ) : (
                  <>
                    <span className="fc-result-word">
                      <WordToken
                        word={extractBaseLemma(card.word)}
                        display={card.word}
                        lang="de"
                      />
                    </span>
                    <div className="fc-result-answer-row">
                      <span className="fc-result-yours">{selectedOption}</span>
                      <IconArrowRight />
                      <span className="fc-result-correct">{card.correct_answer}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {onRetake && (
        <div className="fc-actions">
          <button className="btn btn-md btn-ghost" onClick={onRetake}>
            <IconRotateCcw />
            Take again
          </button>
        </div>
      )}
    </div>
  )
}
