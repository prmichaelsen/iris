/**
 * PronunciationCard — inline chat widget for the check_pronunciation tool.
 *
 * Shows:
 *   - Reference text with color-coded word/syllable marks after each attempt
 *   - Play button for TTS preview audio
 *   - Iris in-card reply after each attempt
 *   - Try Again affordance (mic relabel handled by footer) and Skip button
 *
 * Color marks:
 *   Good  ≥80  → sq-good  (#7fa86a, green)
 *   Almost 60–79 → sq-almost (#d1a24a, amber dotted underline)
 *   Missed <60 or non-None error → sq-missed (accent orange)
 */
import React, { useCallback, useRef, useState } from 'react'
import type {
  PronunciationCheckWidget,
  PronunciationUnit,
} from '../../shared/types/widgets'
import { findFix } from '../../shared/pronunciation-fix-list'
import { PlayButton } from '../PlayButton'
import { voiceElement } from '../voice-output'

function scoreClass(unit: PronunciationUnit): 'sq-good' | 'sq-almost' | 'sq-missed' {
  if (unit.errorType !== 'None' || unit.score < 60) return 'sq-missed'
  if (unit.score < 80) return 'sq-almost'
  return 'sq-good'
}

function OverallBar({ score }: { score: number }) {
  const cls = score >= 80 ? 'sq-good' : score >= 60 ? 'sq-almost' : 'sq-missed'
  return (
    <div className="sq-score-bar" aria-hidden="true">
      <div className={`sq-score-fill ${cls}`} style={{ width: `${Math.max(2, score)}%` }} />
    </div>
  )
}

function IconCheck() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="#7fa86a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  )
}

interface PronunciationCardProps {
  widget: PronunciationCheckWidget
  /** True when the DO is routing audio to this check (mic is "hold to say it"). */
  isActive: boolean
  /** Send pronunciation_skip for this widget ID. */
  onSkip: () => void
}

export function PronunciationCard({ widget, isActive, onSkip }: PronunciationCardProps) {
  const [openHint, setOpenHint] = useState<number | null>(null)
  const [ttsPlaying, setTtsPlaying] = useState(false)
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null)
  const handlePlayTts = useCallback(() => {
    if (ttsPlaying) {
      ttsAudioRef.current?.pause()
      setTtsPlaying(false)
      return
    }
    if (!widget.tts_audio_b64) return
    const audio = voiceElement(`data:audio/mp3;base64,${widget.tts_audio_b64}`)
    ttsAudioRef.current = audio
    audio.onended = () => setTtsPlaying(false)
    audio.onerror = () => setTtsPlaying(false)
    audio.play().then(() => setTtsPlaying(true)).catch(() => setTtsPlaying(false))
  }, [ttsPlaying, widget.tts_audio_b64])

  const lastAttempt = widget.attempts && widget.attempts.length > 0
    ? widget.attempts[widget.attempts.length - 1]
    : null

  const isDone = widget.final_status === 'finished'
  const isSkipped = widget.final_status === 'skipped'
  const isSingleWord = !widget.reference_text.includes(' ')

  // Build word/syllable mark spans
  const renderMarkedText = () => {
    if (!lastAttempt) {
      // No attempt yet — render plain words, uncolored
      const words = widget.reference_text.trim().split(/\s+/)
      return words.map((w, i) => (
        <span key={i} className="sq-word">{w} </span>
      ))
    }

    const { units } = lastAttempt

    if (isSingleWord && units.length > 1) {
      // Single word scored at syllable granularity
      return (
        <span>
          {units.map((unit, i) => {
            const cls = scoreClass(unit)
            const fix = (cls !== 'sq-good')
              ? findFix(unit.grapheme, widget.reference_text, unit.grapheme)
              : null
            const hintOpen = openHint === i
            return (
              <span key={i} className="sq-unit-wrap">
                <span
                  className={`sq-word ${cls}${fix ? ' sq-tappable' : ''}`}
                  onClick={fix ? () => setOpenHint(hintOpen ? null : i) : undefined}
                  role={fix ? 'button' : undefined}
                  tabIndex={fix ? 0 : undefined}
                  aria-expanded={fix ? hintOpen : undefined}
                  onKeyDown={fix ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setOpenHint(hintOpen ? null : i)
                    }
                  } : undefined}
                >
                  {unit.grapheme}
                </span>
                {fix && hintOpen && (
                  <span className="sq-hint open">
                    <strong>{fix.label}</strong> — {fix.fix}
                    {fix.sub && <> <span className="sq-hint-sub">{fix.sub}</span></>}
                    {!fix.reliable && (
                      <span className="sq-hint-unreliable"> (listen and compare)</span>
                    )}
                  </span>
                )}
              </span>
            )
          })}
        </span>
      )
    }

    // Multi-word or single word without syllable data: word-level
    const displayUnits = units.length > 0 ? units : widget.reference_text.trim().split(/\s+/).map((w) => ({
      grapheme: w, score: 0, errorType: 'Omission' as const,
    }))

    return displayUnits.map((unit, i) => {
      const cls = scoreClass(unit)
      const fix = (cls !== 'sq-good')
        ? findFix(unit.grapheme, widget.reference_text, unit.grapheme)
        : null
      const hintOpen = openHint === i
      return (
        <span key={i} className="sq-unit-wrap">
          <span
            className={`sq-word ${cls}${fix ? ' sq-tappable' : ''}`}
            onClick={fix ? () => setOpenHint(hintOpen ? null : i) : undefined}
            role={fix ? 'button' : undefined}
            tabIndex={fix ? 0 : undefined}
            aria-expanded={fix ? hintOpen : undefined}
            onKeyDown={fix ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setOpenHint(hintOpen ? null : i)
              }
            } : undefined}
          >
            {unit.grapheme}
          </span>
          {fix && hintOpen && (
            <span className="sq-hint open">
              <strong>{fix.label}</strong> — {fix.fix}
              {fix.sub && <> <span className="sq-hint-sub">{fix.sub}</span></>}
              {!fix.reliable && (
                <span className="sq-hint-unreliable"> (listen and compare)</span>
              )}
            </span>
          )}
          {' '}
        </span>
      )
    })
  }

  const cardCls = `sq-card${!isActive && lastAttempt ? ' sq-still' : ''}`

  return (
    <div className={cardCls}>
      {/* Reference text + play button */}
      <div className="sq-ref-row">
        <div className="sq-ref" lang="de">
          {renderMarkedText()}
        </div>
        {widget.tts_audio_b64 && (
          <span className="sq-play-wrap">
            <PlayButton
              playing={ttsPlaying}
              onClick={handlePlayTts}
              label="Listen to pronunciation"
            />
          </span>
        )}
      </div>

      <div className="sq-translation">{widget.translation}</div>

      {/* Score bar */}
      {lastAttempt && <OverallBar score={lastAttempt.overall_score} />}

      {/* Iris reply */}
      {lastAttempt && (
        <div className="sq-iris-reply">{lastAttempt.iris_reply}</div>
      )}

      {/* Done state */}
      {isDone && (
        <div className="sq-status-done">
          <IconCheck />
          nailed it
        </div>
      )}

      {/* Actions */}
      {!isDone && !isSkipped && (
        <div className="sq-actions">
          {isActive && lastAttempt && !lastAttempt.all_good && (
            <span className="sq-try-again-hint">hold to say it again</span>
          )}
          {isActive && (
            <button
              className="sq-btn-skip"
              onClick={onSkip}
              aria-label="Skip this pronunciation check"
              type="button"
            >
              skip
            </button>
          )}
        </div>
      )}
    </div>
  )
}
