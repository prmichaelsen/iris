/**
 * GermanText — shared component for German text with tap-to-gloss interaction.
 *
 * Use this wherever German text is rendered and vocabulary lookup is appropriate.
 * Pass noGloss={true} to suppress the popover (e.g. quiz questions and answer
 * options while the learner is answering, struck-through wrong words in feedback).
 *
 * Examples:
 *   <GermanText text="Ich fahre nach Berlin." />
 *   <GermanText text={wrongAnswer} noGloss />
 *   <i lang="de"><GermanText text={exampleSentence} /></i>
 */

import { WordHoverText } from './WordHoverText'

interface GermanTextProps {
  text: string
  /** Suppress the word-lookup popover. Renders plain text with lang="de". */
  noGloss?: boolean
}

export function GermanText({ text, noGloss }: GermanTextProps) {
  if (!text) return null
  if (noGloss) return <span lang="de">{text}</span>
  return <span lang="de"><WordHoverText text={text} lang="de" /></span>
}
