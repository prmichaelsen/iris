// @vitest-environment jsdom
/**
 * Component tests for GeneratedQuiz gentle-grading features.
 *
 * Tests:
 *   computeQuizScore:
 *     - counts only correct:true items (almost does not count)
 *
 *   QuizResultsScreen — score breakdown:
 *     - zero-count parts omitted from breakdown string
 *     - all three parts shown when all nonzero
 *
 *   QuizResultsScreen — InlineHighlight (almost + token fields):
 *     - wrong token shown struck-through, replacement shown in green, reason below
 *     - when almost but token fields absent, falls back to arrow-correction row (malformed grading fallback)
 *
 *   QuizResultsScreen — work_on section:
 *     - shown with label when work_on is set
 *     - hidden when work_on is undefined (all correct)
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { computeQuizScore, QuizResultsScreen } from './widgets/GeneratedQuiz'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItemResult,
} from '../shared/types/widgets'

afterEach(cleanup)

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeWidget(): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'w1',
    title: 'Test Quiz',
    cefr_level: 'A2',
    items: [
      {
        kind: 'fill-blank',
        item_id: 'i1',
        sentence: 'Ich gehe ___ Schule.',
        expected: 'zur',
      },
      {
        kind: 'fill-blank',
        item_id: 'i2',
        sentence: 'Er kommt ___ Hause.',
        expected: 'nach',
      },
      {
        kind: 'fill-blank',
        item_id: 'i3',
        sentence: 'Sie spielt ___ Klavier.',
        expected: 'das',
      },
      {
        kind: 'fill-blank',
        item_id: 'i4',
        sentence: 'Wir essen ___ Brot.',
        expected: 'das',
      },
    ],
  }
}

/** All-correct result set */
function makeAllCorrect(): GeneratedQuizItemResult[] {
  return [
    { item_id: 'i1', kind: 'fill-blank', sentence: 'Ich gehe ___ Schule.', expected: 'zur', typed_answer: 'zur', correct: true },
    { item_id: 'i2', kind: 'fill-blank', sentence: 'Er kommt ___ Hause.', expected: 'nach', typed_answer: 'nach', correct: true },
    { item_id: 'i3', kind: 'fill-blank', sentence: 'Sie spielt ___ Klavier.', expected: 'das', typed_answer: 'das', correct: true },
    { item_id: 'i4', kind: 'fill-blank', sentence: 'Wir essen ___ Brot.', expected: 'das', typed_answer: 'das', correct: true },
  ]
}

/** Mixed result: 1 correct, 1 almost (with token fields), 1 almost (no token fields), 1 wrong */
function makeMixedResults(): GeneratedQuizItemResult[] {
  return [
    // correct
    { item_id: 'i1', kind: 'fill-blank', sentence: 'Ich gehe ___ Schule.', expected: 'zur', typed_answer: 'zur', correct: true },
    // almost — with token fields (InlineHighlight should render)
    {
      item_id: 'i2', kind: 'fill-blank', sentence: 'Er kommt ___ Hause.', expected: 'nach', typed_answer: 'nache',
      correct: false, almost: true,
      wrong_token_start: 0, wrong_token_end: 5, replacement: 'nach', reason: 'Dativ nach mit',
    },
    // almost — WITHOUT token fields (fallback arrow correction)
    {
      item_id: 'i3', kind: 'fill-blank', sentence: 'Sie spielt ___ Klavier.', expected: 'das', typed_answer: 'die',
      correct: false, almost: true,
    },
    // wrong
    {
      item_id: 'i4', kind: 'fill-blank', sentence: 'Wir essen ___ Brot.', expected: 'das', typed_answer: 'ein',
      correct: false,
    },
  ]
}

function renderResults(
  items: GeneratedQuizItemResult[],
  score: number,
  work_on?: string,
) {
  const widget = makeWidget()
  render(
    <QuizResultsScreen
      widget={widget}
      items={items}
      score={score}
      total={items.length}
      onRetake={vi.fn()}
      onClose={vi.fn()}
      work_on={work_on}
    />,
  )
}

// ---------------------------------------------------------------------------
// computeQuizScore
// ---------------------------------------------------------------------------

describe('computeQuizScore', () => {
  it('counts only correct:true items', () => {
    const items: GeneratedQuizItemResult[] = [
      { item_id: 'i1', kind: 'fill-blank', sentence: 'x', expected: 'a', typed_answer: 'a', correct: true },
      { item_id: 'i2', kind: 'fill-blank', sentence: 'y', expected: 'b', typed_answer: 'bish', correct: false, almost: true },
      { item_id: 'i3', kind: 'fill-blank', sentence: 'z', expected: 'c', typed_answer: 'x', correct: false },
    ]
    expect(computeQuizScore(items)).toBe(1)
  })

  it('returns 0 when all items are almost or wrong', () => {
    const items: GeneratedQuizItemResult[] = [
      { item_id: 'i1', kind: 'fill-blank', sentence: 'x', expected: 'a', typed_answer: 'ae', correct: false, almost: true },
      { item_id: 'i2', kind: 'fill-blank', sentence: 'y', expected: 'b', typed_answer: 'x', correct: false },
    ]
    expect(computeQuizScore(items)).toBe(0)
  })

  it('returns full count when all correct', () => {
    const items = makeAllCorrect()
    expect(computeQuizScore(items)).toBe(4)
  })
})

// ---------------------------------------------------------------------------
// Score breakdown — zero parts hidden
// ---------------------------------------------------------------------------

describe('QuizResultsScreen score breakdown', () => {
  it('shows all three parts when all are nonzero', () => {
    renderResults(makeMixedResults(), 1)
    // breakdown: "1 correct · 2 almost · 1 wrong"
    const sub = screen.getByText(/correct.*almost.*wrong/i)
    expect(sub).toBeTruthy()
    expect(sub.textContent).toContain('1 correct')
    expect(sub.textContent).toContain('2 almost')
    expect(sub.textContent).toContain('1 wrong')
  })

  it('omits "correct" part when score is 0', () => {
    const items: GeneratedQuizItemResult[] = [
      { item_id: 'i1', kind: 'fill-blank', sentence: 'x', expected: 'a', typed_answer: 'ae', correct: false, almost: true },
      { item_id: 'i2', kind: 'fill-blank', sentence: 'y', expected: 'b', typed_answer: 'x', correct: false },
    ]
    renderResults(items, 0)
    const sub = document.querySelector('.quiz-score-sub')
    expect(sub).toBeTruthy()
    expect(sub!.textContent).not.toContain('correct')
    expect(sub!.textContent).toContain('almost')
    expect(sub!.textContent).toContain('wrong')
  })

  it('omits "almost" part when no almost items', () => {
    const items: GeneratedQuizItemResult[] = [
      { item_id: 'i1', kind: 'fill-blank', sentence: 'x', expected: 'a', typed_answer: 'a', correct: true },
      { item_id: 'i2', kind: 'fill-blank', sentence: 'y', expected: 'b', typed_answer: 'x', correct: false },
    ]
    renderResults(items, 1)
    const sub = document.querySelector('.quiz-score-sub')
    expect(sub).toBeTruthy()
    expect(sub!.textContent).toContain('1 correct')
    expect(sub!.textContent).not.toContain('almost')
    expect(sub!.textContent).toContain('1 wrong')
  })

  it('omits "wrong" part when no wrong items', () => {
    const items: GeneratedQuizItemResult[] = [
      { item_id: 'i1', kind: 'fill-blank', sentence: 'x', expected: 'a', typed_answer: 'a', correct: true },
      { item_id: 'i2', kind: 'fill-blank', sentence: 'y', expected: 'b', typed_answer: 'bish', correct: false, almost: true },
    ]
    renderResults(items, 1)
    const sub = document.querySelector('.quiz-score-sub')
    expect(sub).toBeTruthy()
    expect(sub!.textContent).toContain('1 correct')
    expect(sub!.textContent).toContain('1 almost')
    expect(sub!.textContent).not.toContain('wrong')
  })

  it('renders empty breakdown when all correct with zero almost/wrong', () => {
    renderResults(makeAllCorrect(), 4)
    const sub = document.querySelector('.quiz-score-sub')
    expect(sub).toBeTruthy()
    // Should show nothing (or empty string) — no "correct" part when
    // score == total and no breakdowns needed to clarify
    // (correctCount=4 so actually "4 correct" shows since correctCount>0)
    expect(sub!.textContent).toContain('4 correct')
    expect(sub!.textContent).not.toContain('almost')
    expect(sub!.textContent).not.toContain('wrong')
  })
})

// ---------------------------------------------------------------------------
// InlineHighlight — via QuizResultsScreen result rows
// ---------------------------------------------------------------------------

describe('InlineHighlight rendering in result rows', () => {
  it('shows wrong token struck through and replacement when token fields present', () => {
    renderResults(makeMixedResults(), 1)
    // The wrong token 'nache' should appear with the struck-through class
    const wrongEl = document.querySelector('.quiz-inline-wrong')
    expect(wrongEl).toBeTruthy()
    expect(wrongEl!.textContent).toBe('nache')

    // Replacement 'nach' should appear in green
    const replEl = document.querySelector('.quiz-inline-replacement')
    expect(replEl).toBeTruthy()
    expect(replEl!.textContent?.trim()).toBe('nach')
  })

  it('shows reason below the highlight when reason is present', () => {
    renderResults(makeMixedResults(), 1)
    const reasonEl = document.querySelector('.quiz-inline-reason')
    expect(reasonEl).toBeTruthy()
    expect(reasonEl!.textContent).toBe('Dativ nach mit')
  })

  it('renders arrow-correction fallback when almost but token fields absent (malformed grading)', () => {
    // i3 is almost but has no token fields → should use arrow row, not InlineHighlight
    renderResults(makeMixedResults(), 1)
    // There should be exactly 1 inline-highlight (for i2), not 2
    const highlights = document.querySelectorAll('.quiz-inline-highlight')
    expect(highlights).toHaveLength(1)

    // The arrow correction row should exist for i3
    const correctionRows = document.querySelectorAll('.quiz-result-correction-row')
    // i3 (almost, no tokens) and i4 (wrong) both use the arrow-correction row
    expect(correctionRows.length).toBeGreaterThanOrEqual(1)
    // i3's typed answer 'die' should be in a quiz-result-wrong-almost span
    const almostWrong = document.querySelector('.quiz-result-wrong-almost')
    expect(almostWrong).toBeTruthy()
    expect(almostWrong!.textContent).toBe('die')
  })
})

// ---------------------------------------------------------------------------
// work_on section
// ---------------------------------------------------------------------------

describe('QuizResultsScreen work_on section', () => {
  it('shows "To work on" label and body when work_on is set', () => {
    renderResults(
      makeMixedResults(),
      1,
      '• Use "nach" before Hause (Dativ)\n• Check article gender for Klavier',
    )
    expect(screen.getByText('To work on')).toBeTruthy()
    // The body should contain the text
    const body = document.querySelector('.quiz-work-on-body')
    expect(body).toBeTruthy()
    expect(body!.textContent).toContain('nach')
    expect(body!.textContent).toContain('Klavier')
  })

  it('hides "To work on" section when work_on is undefined (all correct)', () => {
    renderResults(makeAllCorrect(), 4, undefined)
    // Section should not exist at all
    const section = document.querySelector('.quiz-work-on')
    expect(section).toBeNull()
  })

  it('hides "To work on" section when work_on is an empty string', () => {
    renderResults(makeAllCorrect(), 4, '')
    // empty string is falsy → section should not render
    const section = document.querySelector('.quiz-work-on')
    expect(section).toBeNull()
  })
})
