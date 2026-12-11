// @vitest-environment jsdom
/**
 * LessonCard unit tests.
 *
 * Covers: title, label, explanation, example rows, article highlight,
 * and serif on English translations.
 */

import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { LessonCard, type LessonCardData } from './LessonCard'

const ACCUSATIVE: LessonCardData = {
  topic_slug: 'accusative',
  title_en: 'Accusative Case',
  explanation_en:
    'In German, the article changes when a noun is the direct object of a sentence. ' +
    'For masculine nouns, "der" becomes "den" and "ein" becomes "einen". ' +
    'Feminine and neuter nouns do not change in the accusative.',
  examples: [
    { de: 'Ich sehe **den** Mann.', en: 'I see the man.' },
    { de: 'Sie kauft **einen** Apfel.', en: 'She buys an apple.' },
    { de: 'Er hat **die** Katze.', en: 'He has the cat.' },
  ],
}

describe('LessonCard', () => {
  afterEach(cleanup)

  it('renders the title', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    expect(screen.getByTestId('lesson-card-title').textContent).toBe('Accusative Case')
  })

  it('renders the topic label', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const label = screen.getByTestId('lesson-card-label')
    expect(label.textContent).toContain('Grammar')
    expect(label.textContent).toContain('A1')
  })

  it('renders the explanation', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const p = screen.getByTestId('lesson-card-explanation')
    expect(p.textContent).toContain('the article changes')
  })

  it('renders all three example rows', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    expect(screen.getByTestId('lesson-card-examples').children).toHaveLength(3)
  })

  it('renders German text with correct content', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    // The German column should contain the word "Mann" (markers stripped).
    expect(screen.getByTestId('lesson-card-de-0').textContent).toContain('Mann')
    expect(screen.getByTestId('lesson-card-de-1').textContent).toContain('Apfel')
    expect(screen.getByTestId('lesson-card-de-2').textContent).toContain('Katze')
  })

  it('renders English translations', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    expect(screen.getByTestId('lesson-card-en-0').textContent).toBe('I see the man.')
    expect(screen.getByTestId('lesson-card-en-1').textContent).toBe('She buys an apple.')
    expect(screen.getByTestId('lesson-card-en-2').textContent).toBe('He has the cat.')
  })

  it('highlights the marked article with lc-highlight class', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const de0 = screen.getByTestId('lesson-card-de-0')
    const highlights = de0.querySelectorAll('.lc-highlight')
    expect(highlights).toHaveLength(1)
    expect(highlights[0].textContent).toBe('den')
  })

  it('highlights the correct word in each example', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const de1 = screen.getByTestId('lesson-card-de-1')
    const highlights1 = de1.querySelectorAll('.lc-highlight')
    expect(highlights1).toHaveLength(1)
    expect(highlights1[0].textContent).toBe('einen')

    const de2 = screen.getByTestId('lesson-card-de-2')
    const highlights2 = de2.querySelectorAll('.lc-highlight')
    expect(highlights2).toHaveLength(1)
    expect(highlights2[0].textContent).toBe('die')
  })

  it('English translation does not contain ** markers', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const en0 = screen.getByTestId('lesson-card-en-0')
    expect(en0.textContent).not.toContain('**')
  })

  it('German text does not contain raw ** markers', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const de0 = screen.getByTestId('lesson-card-de-0')
    expect(de0.textContent).not.toContain('**')
  })

  it('renders without highlights when no ** markers present', () => {
    const noMarkup: LessonCardData = {
      topic_slug: 'praesens',
      title_en: 'Präsens: Regular Verbs',
      explanation_en: 'German regular verbs follow a consistent conjugation pattern.',
      examples: [
        { de: 'Ich gehe nach Hause.', en: 'I go home.' },
      ],
    }
    render(<LessonCard card={noMarkup} />)
    const de0 = screen.getByTestId('lesson-card-de-0')
    expect(de0.querySelectorAll('.lc-highlight')).toHaveLength(0)
    expect(de0.textContent).toBe('Ich gehe nach Hause.')
  })

  it('English text carries the lc-en class (serif font)', () => {
    render(<LessonCard card={ACCUSATIVE} />)
    const en0 = screen.getByTestId('lesson-card-en-0')
    expect(en0.className).toContain('lc-en')
  })
})
