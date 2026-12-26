import { useState, useRef, useEffect } from 'react'
import type {
  DefinitionWidget,
  DefinitionAnswer,
  DefinitionCardResult,
} from '../../shared/types/widgets'
import { PlayButton } from '../PlayButton'
import { voiceElement } from '../voice-output'

interface ActiveProps {
  widget: DefinitionWidget
  onSubmit: (answers: DefinitionAnswer[]) => void
}

export function DefinitionActive({ widget, onSubmit }: ActiveProps) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState<Map<string, string>>(new Map())
  const [currentInput, setCurrentInput] = useState('')
  const [audioPlaying, setAudioPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  // Ref kept for imperative focus: called synchronously in the user-gesture
  // tick so iOS keeps the keyboard open between items.
  const inputRef = useRef<HTMLInputElement>(null)

  const card = widget.cards[currentIndex]
  const isLast = currentIndex === widget.cards.length - 1
  const hasAnswer = answers.has(card?.card_id)

  // Auto-play when card changes; track playing state via audio events.
  useEffect(() => {
    if (!card?.audio_url) return
    const audio = voiceElement(card.audio_url)
    audioRef.current = audio
    setAudioPlaying(false)
    const handlePlay = () => setAudioPlaying(true)
    const handlePause = () => setAudioPlaying(false)
    const handleEnded = () => setAudioPlaying(false)
    audio.addEventListener('play', handlePlay)
    audio.addEventListener('pause', handlePause)
    audio.addEventListener('ended', handleEnded)
    audio.play().catch(() => {})
    return () => {
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('ended', handleEnded)
      audio.pause()
      audioRef.current = null
    }
  }, [card?.card_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = () => {
    if (!card || currentInput.trim() === '') return

    const next = new Map(answers)
    next.set(card.card_id, currentInput.trim())
    setAnswers(next)
    setCurrentInput('')

    if (isLast) {
      // Last item: submit without re-focusing — don't steal focus after Submit.
      setTimeout(() => {
        onSubmit(
          widget.cards.map((c) => ({
            card_id: c.card_id,
            answer: next.get(c.card_id) ?? '',
          })),
        )
      }, 200)
    } else {
      // Focus synchronously in this user-gesture tick so iOS keeps the
      // keyboard open when the next item renders.
      inputRef.current?.focus()
      // Move to next card
      setTimeout(() => setCurrentIndex((i) => i + 1), 200)
    }
  }

  if (!card) return null

  // In speak mode the word is hidden so the user identifies it by ear.
  // If TTS failed for a card (no audio_url), fall back to showing the word.
  const speakMode = widget.speak && !!card.audio_url

  return (
    <div className="def-widget">
      <div className="def-progress">{currentIndex + 1} / {widget.cards.length}</div>
      {!speakMode && <div className="def-word">{card.word}</div>}
      {card.audio_url && (
        <PlayButton
          playing={audioPlaying}
          label={audioPlaying ? `Pause ${card.word}` : `Play ${card.word}`}
          onClick={() => {
            const audio = audioRef.current
            if (!audio) return
            if (audioPlaying) {
              audio.pause()
            } else {
              audio.play().catch(() => {})
            }
          }}
        />
      )}
      {speakMode && (
        <div className="def-speak-hint">Listen and type the English meaning</div>
      )}
      <div className="def-input-area">
        <input
          ref={inputRef}
          type="text"
          className="def-input"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Type the English meaning..."
          value={currentInput}
          onChange={(e) => setCurrentInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleSubmit()
            }
          }}
          disabled={hasAnswer}
          autoFocus
        />
        <button
          className="btn btn-md btn-primary"
          onClick={handleSubmit}
          disabled={currentInput.trim() === '' || hasAnswer}
        >
          {isLast ? 'Submit' : 'Next'}
        </button>
      </div>
    </div>
  )
}

interface ResultProps {
  widget: DefinitionWidget
  cards: DefinitionCardResult[]
  score: number
  total: number
  onRetake?: () => void
}

export function DefinitionResult({ widget, cards, score, total, onRetake }: ResultProps) {
  return (
    <div className="def-widget def-result">
      <div className="def-score">
        {score} / {total}
        <span className="def-score-label">correct</span>
      </div>
      <div className="def-result-cards">
        {cards.map((card) => (
          <div key={card.card_id} className={`def-result-card ${card.correct ? 'def-correct' : 'def-incorrect'}`}>
            <div className="def-result-header">
              <span className="def-result-mark">{card.correct ? '✓' : '✗'}</span>
              <span className="def-result-word">{card.word}</span>
            </div>
            <div className="def-result-answers">
              <div className="def-result-row">
                <span className="def-result-label">You wrote:</span>
                <span className="def-result-value">{card.user_answer || '(no answer)'}</span>
              </div>
              <div className="def-result-row">
                <span className="def-result-label">Expected:</span>
                <span className="def-result-value">{card.expected_meaning}</span>
              </div>
            </div>
            {card.feedback && (
              <div className="def-result-feedback">{card.feedback}</div>
            )}
          </div>
        ))}
      </div>
      {onRetake && (
        <button className="btn btn-sm btn-ghost" onClick={onRetake}>Retake</button>
      )}
    </div>
  )
}
