/**
 * SceneTranscriptTurns — rendering components for transcript-native scene turns
 * (iris-character-scenes weblab, new architecture 2026-12-12).
 *
 * Three turn types arrive from D1 for each scene:
 *   __scene_start__  → SceneBar: location chip, 0.75× slow toggle, Replay all
 *   lena/max/sophie  → SceneLineTurnBubble: standard turn bubble with PlayButton,
 *                       GermanText, translate toggle, per-character tint
 *   __scene_end__    → null (no DOM output)
 *
 * Playback state lives in IrisAppV2 (via useScenePlayback hook refs).
 * This file only renders; it fires callbacks for playback control.
 */

import { useState, useCallback } from 'react'
import type { SceneStartBlock, SceneLineBlock } from '../shared/types/widgets'
import { GermanText } from './GermanText'
import { PlayButton } from './PlayButton'

// ---------------------------------------------------------------------------
// Scene bar (renders for __scene_start__ turns)
// ---------------------------------------------------------------------------

export interface SceneBarProps {
  block: SceneStartBlock
  isSlowMode: boolean
  onToggleSlow: () => void
  onReplayAll: () => void
  isLoading?: boolean
}

export function SceneBar({ block, isSlowMode, onToggleSlow, onReplayAll, isLoading }: SceneBarProps) {
  return (
    <div className="cs-scene-bar">
      <span className="cs-scene-where">{block.where_de}</span>
      {isLoading ? (
        <span className="cs-scene-loading">Scene loading…</span>
      ) : (
        <>
          <button
            className={`cs-scene-chip${isSlowMode ? ' cs-scene-chip--active' : ''}`}
            onClick={onToggleSlow}
            aria-pressed={isSlowMode}
            aria-label="Toggle 0.75× slow playback"
          >
            0.75×
          </button>
          <button
            className="cs-scene-chip cs-scene-replay"
            onClick={onReplayAll}
            aria-label="Replay the scene"
          >
            <IconReplay />
            Replay all
          </button>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Scene line bubble (renders for lena/max/sophie turns)
// ---------------------------------------------------------------------------

export interface SceneLineTurnBubbleProps {
  block: SceneLineBlock
  speakerId: 'lena' | 'max' | 'sophie'
  speakerName: string
  isSpeaking: boolean
}

export function SceneLineTurnBubble({
  block, speakerId, speakerName, isSpeaking,
}: SceneLineTurnBubbleProps) {
  const [showTranslation, setShowTranslation] = useState(false)

  const toggleTranslation = useCallback(() => setShowTranslation((v) => !v), [])

  return (
    <div
      className={`turn turn-assistant cs-line-turn${isSpeaking ? ' cs-line-turn--speaking' : ''}`}
      data-speaker={speakerId}
    >
      <span className="turn-speaker">{speakerName.toUpperCase()}</span>
      <div className="text">
        {showTranslation ? (
          <span className="cs-line-translation">{block.text_en}</span>
        ) : (
          <GermanText text={block.text_de} />
        )}
      </div>
      <div className="cs-line-controls">
        {block.audio_url && (
          <PlayButton
            playing={isSpeaking}
            label={isSpeaking ? 'Pause line' : 'Play line'}
            onClick={() => {/* handled by parent via speakingLineId */}}
          />
        )}
        <button
          className="cs-line-translate-btn"
          onClick={toggleTranslation}
          aria-label={showTranslation ? 'Show German' : 'Show English translation'}
        >
          {showTranslation ? 'DE' : 'EN'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SVG icons
// ---------------------------------------------------------------------------

function IconReplay() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
      <path d="M3 3v5h5"/>
    </svg>
  )
}
