/* @scry.entry
id: code.iris-chat-entry-card~bc1e2fd6
kind: code
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:ui", "ui", "topic:quiz", "quiz", "topic:drill", "drill"]
summary: >
  The shared card an iris exercise draws in the chat (icon, title, meta line,
  Start button or link); the quiz and the conjugation drill use it. Also:
  quiz card, drill card, Start quiz, Start drill, exercise card, no auto-open.
rationale: >
  A new full-screen exercise should draw this card instead of opening by itself.
applies: >
  adding an exercise that opens full screen, changing the quiz or drill card
seeded_questions:
  - "Which component draws the quiz card in iris?"
  - "iris exercise chat card Start button"
@scry.entry.end */
import React from 'react'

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

/**
 * The compact card an exercise draws in the chat. The learner opens the
 * exercise by tapping it; nothing opens by itself. Used by the quiz and the
 * conjugation drill.
 */
export function ChatEntryCard({
  title,
  meta,
  actionLabel,
  primary,
  ariaLabel,
  onOpen,
}: {
  title: string
  meta: string
  actionLabel: string
  /** A filled button for something not yet started, a text link otherwise. */
  primary: boolean
  ariaLabel: string
  onOpen: () => void
}) {
  return (
    <button className="quiz-entry" onClick={onOpen} aria-label={ariaLabel}>
      <span className="quiz-entry-top">
        <span className="quiz-entry-icon" aria-hidden="true">
          <IconListChecks />
        </span>
        <span className="quiz-entry-body">
          <span className="quiz-entry-title">{title}</span>
          <span className="quiz-entry-meta">{meta}</span>
        </span>
      </span>
      <span className="quiz-entry-action">
        <span className={primary ? 'quiz-entry-start-btn' : 'quiz-entry-link'}>
          {actionLabel}
        </span>
      </span>
    </button>
  )
}
