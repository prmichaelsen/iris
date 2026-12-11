/**
 * LessonCard — static grammar lesson card, beat 1–2 of a grammar lesson.
 *
 * Renders the rule explanation and bilingual examples for one grammar topic.
 * No interactive state; no server round-trip.
 *
 * Markup convention in `examples[].de`:
 *   `**word**` → bold --fg text with 2px --accent underline.
 *   This highlights key articles / inflected forms (e.g. **den**, **einen**).
 *   Accent-colored text is not used because it fails 4.5:1 contrast in dark mode.
 */

import { Fragment } from 'react'

export interface LessonCardData {
  topic_slug: string
  title_en: string
  explanation_en: string
  examples: Array<{ de: string; en: string }>
}

/** Render a German example string, bolding+underlining any **word** spans. */
function GermanExample({ text }: { text: string }) {
  // Split on **word** markers.
  const parts = text.split(/(\*\*[^*]+\*\*)/)
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          const word = part.slice(2, -2)
          return (
            <span
              key={i}
              className="lc-highlight"
            >
              {word}
            </span>
          )
        }
        return <Fragment key={i}>{part}</Fragment>
      })}
    </>
  )
}

export function LessonCard({ card }: { card: LessonCardData }) {
  return (
    <div className="lc-widget" data-testid="lesson-card">
      {/* Header: title + topic label */}
      <div className="lc-header">
        <span className="lc-title" data-testid="lesson-card-title">{card.title_en}</span>
        <span className="lc-label" data-testid="lesson-card-label">Grammar · A1</span>
      </div>
      {/* Explanation */}
      <p className="lc-explanation" data-testid="lesson-card-explanation">
        {card.explanation_en}
      </p>
      {/* Example rows */}
      <div className="lc-examples" data-testid="lesson-card-examples">
        {card.examples.map((ex, i) => (
          <div
            key={i}
            className="lc-example-row"
            data-testid={`lesson-card-example-${i}`}
          >
            <span className="lc-de" data-testid={`lesson-card-de-${i}`}>
              <GermanExample text={ex.de} />
            </span>
            <span className="lc-en" data-testid={`lesson-card-en-${i}`}>
              {ex.en}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
