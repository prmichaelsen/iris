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
 *   QuizFullScreen — fill-blank hint/translation conditional:
 *     - hint hidden when translation present
 *     - hint shown when no translation
 *     - both hidden when neither present
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react'
import { computeQuizScore, QuizResultsScreen, QuizFullScreen } from './widgets/GeneratedQuiz'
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

// ---------------------------------------------------------------------------
// QuizFullScreen — multiple-choice double-tap advance
// ---------------------------------------------------------------------------

function makeMcWidget(): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'mc-w1',
    title: 'MC Quiz',
    cefr_level: 'A1',
    items: [
      {
        kind: 'multiple-choice',
        item_id: 'mc1',
        prompt: 'What is Hund?',
        options: ['dog', 'cat', 'bird', 'fish'],
        correct_index: 0,
      },
      {
        kind: 'multiple-choice',
        item_id: 'mc2',
        prompt: 'What is Katze?',
        options: ['dog', 'cat', 'bird', 'fish'],
        correct_index: 1,
      },
    ],
  }
}

describe('QuizFullScreen multiple-choice double-tap', () => {
  beforeEach(() => {
    // jsdom localStorage is in-memory; clear to avoid cross-test progress bleed
    localStorage.clear()
  })

  it('second tap on selected option advances to next question', async () => {
    const onComplete = vi.fn()
    const onClose = vi.fn()
    const onAnswer = vi.fn()
    render(
      <QuizFullScreen
        widget={makeMcWidget()}
        initialIndex={0}
        onComplete={onComplete}
        onClose={onClose}
        onAnswer={onAnswer}
      />,
    )

    // First question visible
    expect(screen.getByText('What is Hund?')).toBeTruthy()

    // First tap: pick correct answer (index 0, "dog")
    const dogBtn = screen.getByRole('button', { name: /^dog/i })
    await act(async () => { fireEvent.click(dogBtn) })

    // Should have graded — onAnswer called once
    expect(onAnswer).toHaveBeenCalledTimes(1)

    // Second tap on the same selected option → advances
    await act(async () => { fireEvent.click(dogBtn) })

    // Now on Q2
    await waitFor(() => {
      expect(screen.getByText('What is Katze?')).toBeTruthy()
    })
  })

  it('tap on other option after answering does nothing', async () => {
    render(
      <QuizFullScreen
        widget={makeMcWidget()}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    // Pick "dog" (correct)
    const dogBtn = screen.getByRole('button', { name: /^dog/i })
    await act(async () => { fireEvent.click(dogBtn) })

    // Try tapping "cat" (a different option) — should do nothing
    const catBtn = screen.getByRole('button', { name: /^cat/i })
    // catBtn should be disabled after answering
    expect((catBtn as HTMLButtonElement).disabled).toBe(true)
    // Q1 still visible
    expect(screen.getByText('What is Hund?')).toBeTruthy()
  })

  it('fast double tap grades once and advances once', async () => {
    const onAnswer = vi.fn()
    const onComplete = vi.fn()
    render(
      <QuizFullScreen
        widget={makeMcWidget()}
        initialIndex={0}
        onComplete={onComplete}
        onClose={vi.fn()}
        onAnswer={onAnswer}
      />,
    )

    const dogBtn = screen.getByRole('button', { name: /^dog/i })
    // Fire two clicks without yielding to React between them
    fireEvent.click(dogBtn)
    fireEvent.click(dogBtn)
    // Flush all pending state
    await act(async () => {})

    // onAnswer called at most once (hasPickedRef guard prevents double-grading)
    expect(onAnswer.mock.calls.length).toBeLessThanOrEqual(1)

    // Should have advanced to Q2 (either from second click triggering advance,
    // or from the user tapping weiter — in this case it advanced from double-tap)
    await waitFor(() => {
      expect(screen.getByText('What is Katze?')).toBeTruthy()
    })
  })

  it('last item: second tap on selected option finishes the quiz', async () => {
    const onComplete = vi.fn()
    // Start at index 1 (last item)
    render(
      <QuizFullScreen
        widget={makeMcWidget()}
        initialIndex={1}
        onComplete={onComplete}
        onClose={vi.fn()}
      />,
    )

    // Q2 visible
    expect(screen.getByText('What is Katze?')).toBeTruthy()

    // Pick "cat" (correct, index 1)
    const catBtn = screen.getByRole('button', { name: /^cat/i })
    await act(async () => { fireEvent.click(catBtn) })

    // Second tap on "cat" → finishes quiz
    await act(async () => { fireEvent.click(catBtn) })

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1)
    })
  })
})

// ---------------------------------------------------------------------------
// QuizFullScreen — gender-pick double-tap advance
// ---------------------------------------------------------------------------

function makeGpQuizWidget(): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'gp-quiz-w1',
    title: 'Gender Quiz',
    cefr_level: 'A1',
    items: [
      {
        kind: 'gender-pick',
        item_id: 'gp1',
        noun: 'Hund',
        correct_article: 'der',
      },
      {
        kind: 'gender-pick',
        item_id: 'gp2',
        noun: 'Katze',
        correct_article: 'die',
      },
    ],
  }
}

describe('QuizFullScreen gender-pick double-tap', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('second tap on selected article advances to next question', async () => {
    const onComplete = vi.fn()
    render(
      <QuizFullScreen
        widget={makeGpQuizWidget()}
        initialIndex={0}
        onComplete={onComplete}
        onClose={vi.fn()}
      />,
    )

    // Q1 visible
    expect(screen.getByText('Hund')).toBeTruthy()

    // First tap: pick "der" (correct)
    const derBtn = screen.getByRole('button', { name: /^der/i })
    await act(async () => { fireEvent.click(derBtn) })

    // Second tap on "der" → advances to Q2
    await act(async () => { fireEvent.click(derBtn) })

    await waitFor(() => {
      expect(screen.getByText('Katze')).toBeTruthy()
    })
  })

  it('tap on other article after answering does nothing', async () => {
    render(
      <QuizFullScreen
        widget={makeGpQuizWidget()}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    // Pick "der" on Q1
    const derBtn = screen.getByRole('button', { name: /^der/i })
    await act(async () => { fireEvent.click(derBtn) })

    // "die" and "das" should now be disabled
    const dieBtn = screen.getByRole('button', { name: /^die/i })
    const dasBtn = screen.getByRole('button', { name: /^das/i })
    expect((dieBtn as HTMLButtonElement).disabled).toBe(true)
    expect((dasBtn as HTMLButtonElement).disabled).toBe(true)

    // Q1 still visible
    expect(screen.getByText('Hund')).toBeTruthy()
  })

  it('fast double tap grades once and advances once', async () => {
    const onAnswer = vi.fn()
    render(
      <QuizFullScreen
        widget={makeGpQuizWidget()}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
        onAnswer={onAnswer}
      />,
    )

    const derBtn = screen.getByRole('button', { name: /^der/i })
    // Fire two clicks without yielding
    fireEvent.click(derBtn)
    fireEvent.click(derBtn)
    await act(async () => {})

    // Should not have double-graded
    expect(onAnswer.mock.calls.length).toBeLessThanOrEqual(1)

    // Should have advanced to Q2
    await waitFor(() => {
      expect(screen.getByText('Katze')).toBeTruthy()
    })
  })

  it('last item: second tap on selected article finishes the quiz', async () => {
    const onComplete = vi.fn()
    // Start at index 1 (last item)
    render(
      <QuizFullScreen
        widget={makeGpQuizWidget()}
        initialIndex={1}
        onComplete={onComplete}
        onClose={vi.fn()}
      />,
    )

    // Q2 visible
    expect(screen.getByText('Katze')).toBeTruthy()

    // Pick "die" (correct)
    const dieBtn = screen.getByRole('button', { name: /^die/i })
    await act(async () => { fireEvent.click(dieBtn) })

    // Second tap on "die" → finishes quiz
    await act(async () => { fireEvent.click(dieBtn) })

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1)
    })
  })
})

// ---------------------------------------------------------------------------
// QuizFullScreen — fill-blank hint vs translation conditional
// ---------------------------------------------------------------------------

function makeFillBlankWidget(opts: {
  hint?: string
  translation?: string
}): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'fb-hint-w1',
    title: 'Fill Blank Hint Test',
    cefr_level: 'A2',
    items: [
      {
        kind: 'fill-blank',
        item_id: 'fb1',
        sentence: 'Ich gehe mit meinem Hund an die ___ spazieren.',
        expected: 'Leine',
        hint: opts.hint,
        translation: opts.translation,
      },
    ],
  }
}

describe('QuizFullScreen fill-blank: hint/translation conditional', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('shows hint when no translation is present', async () => {
    render(
      <QuizFullScreen
        widget={makeFillBlankWidget({ hint: 'You attach this to the dog' })}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(document.querySelector('.quiz-hint')).toBeTruthy()
    expect(document.querySelector('.quiz-translation')).toBeNull()
  })

  it('hides hint when translation is present', async () => {
    render(
      <QuizFullScreen
        widget={makeFillBlankWidget({
          hint: 'You attach this to the dog',
          translation: 'I go for a walk with my dog on the leash.',
        })}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(document.querySelector('.quiz-hint')).toBeNull()
    expect(document.querySelector('.quiz-translation')).toBeTruthy()
  })

  it('shows neither hint nor translation when both absent', async () => {
    render(
      <QuizFullScreen
        widget={makeFillBlankWidget({})}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(document.querySelector('.quiz-hint')).toBeNull()
    expect(document.querySelector('.quiz-translation')).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// QuizResultsScreen — fill-blank prompt shows plain blank, not bracketed answer
// ---------------------------------------------------------------------------

describe('QuizResultsScreen fill-blank result row prompt', () => {
  it('renders ___ in the prompt, not [expected]', () => {
    const widget: GeneratedQuizWidget = {
      type: 'generated-quiz',
      widget_id: 'fb-w1',
      title: 'Fill-blank Test',
      cefr_level: 'A2',
      items: [{
        kind: 'fill-blank',
        item_id: 'fb1',
        sentence: 'Ich gehe mit meinem Hund an die ___ spazieren.',
        expected: 'Leine',
      }],
    }
    const items: GeneratedQuizItemResult[] = [{
      item_id: 'fb1',
      kind: 'fill-blank',
      sentence: 'Ich gehe mit meinem Hund an die ___ spazieren.',
      expected: 'Leine',
      typed_answer: 'Leinen',
      correct: false,
    }]
    render(
      <QuizResultsScreen
        widget={widget}
        items={items}
        score={0}
        total={1}
        onRetake={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    const promptEl = document.querySelector('.quiz-result-prompt')
    expect(promptEl).toBeTruthy()
    // The blank span should be present
    const blankSpan = promptEl!.querySelector('.quiz-blank')
    expect(blankSpan).toBeTruthy()
    expect(blankSpan!.textContent).toBe('___')
    // The bracketed expected answer must not appear in the prompt text
    expect(promptEl!.textContent).not.toContain('[Leine]')
    // The surrounding sentence text is present
    expect(promptEl!.textContent).toContain('Ich gehe mit meinem Hund an die')
    expect(promptEl!.textContent).toContain('spazieren.')
  })
})
