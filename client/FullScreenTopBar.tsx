/**
 * Shared top bar for full-screen overlays (quiz, word study, etc.).
 * Renders a sticky title + optional counter on the left, close button on the right.
 * Extracted from GeneratedQuiz.tsx so both surfaces use identical markup and CSS.
 */

import type { ReactNode } from 'react'

function IconClose() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>
  )
}

interface FullScreenTopBarProps {
  title: string
  /** e.g. "2 / 10" — rendered after the title when present */
  counter?: string | ReactNode
  onClose: () => void
  closeLabel?: string
}

export function FullScreenTopBar({ title, counter, onClose, closeLabel = 'Close' }: FullScreenTopBarProps) {
  return (
    <div className="quiz-topbar">
      <div className="quiz-topbar-inner">
        <span className="quiz-topbar-title" title={title}>{title}</span>
        {counter != null && <span className="quiz-topbar-counter">{counter}</span>}
        <button
          className="quiz-close-btn"
          onClick={onClose}
          aria-label={closeLabel}
        >
          <IconClose />
        </button>
      </div>
    </div>
  )
}
