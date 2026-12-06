// @vitest-environment jsdom
/**
 * Component tests for FlashcardActive and FlashcardResult.
 *
 * Tests:
 *   FlashcardActive:
 *     - option selection (tapping an option locks it, disables buttons)
 *     - new card starts clean (no prior selection carried forward)
 *     - onSubmit called after answering last card
 *   FlashcardResult:
 *     - score display
 *     - correct / incorrect rows
 *     - retake button renders when onRetake provided
 *     - headword tap-to-gloss (tapping headword opens popover for card's lemma)
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react'
import { FlashcardActive, FlashcardResult } from './FlashcardWidget'
import { resetPopoverSingleton } from './WordHoverText'
import type {
  FlashcardMatchingWidget,
  FlashcardMatchingCardResult,
} from '../shared/types/widgets'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeWidget(numCards = 3): FlashcardMatchingWidget {
  return {
    type: 'flashcard-matching',
    widget_id: 'w1',
    cefr_level: 'A1',
    cards: Array.from({ length: numCards }, (_, idx) => ({
      card_id: `c${idx}`,
      word: `Wort${idx}`,
      options: [`right${idx}`, `wrong${idx}a`, `wrong${idx}b`, `wrong${idx}c`],
    })),
  }
}

function makeResults(
  widget: FlashcardMatchingWidget,
  wrongAtIdx = -1,
): FlashcardMatchingCardResult[] {
  return widget.cards.map((c, i) => ({
    card_id: c.card_id,
    word: c.word,
    correct_answer: c.options[0],
    correct_index: 0,
    selected_index: i === wrongAtIdx ? 1 : 0,
    correct: i !== wrongAtIdx,
  }))
}

// ---------------------------------------------------------------------------
// Tests — FlashcardActive: option selection
// ---------------------------------------------------------------------------

describe('FlashcardActive — option selection', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('renders the first card word and all four options', () => {
    const widget = makeWidget(2)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    expect(screen.getByText('Wort0')).toBeTruthy()
    expect(screen.getByText('right0')).toBeTruthy()
    expect(screen.getByText('wrong0a')).toBeTruthy()
    expect(screen.getByText('wrong0b')).toBeTruthy()
    expect(screen.getByText('wrong0c')).toBeTruthy()
  })

  it('shows counter "1 / N" for the first card', () => {
    const widget = makeWidget(3)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)
    expect(screen.getByText('1 / 3')).toBeTruthy()
  })

  it('disables all buttons after selecting an option', () => {
    const widget = makeWidget(2)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    const btn = screen.getByText('right0') as HTMLButtonElement
    fireEvent.click(btn)

    const buttons = document.querySelectorAll<HTMLButtonElement>('.fc-option')
    buttons.forEach((b) => expect(b.disabled).toBe(true))
  })

  it('marks the selected option as aria-pressed=true', () => {
    const widget = makeWidget(2)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    const btn = screen.getByText('wrong0a') as HTMLButtonElement
    fireEvent.click(btn)

    expect(btn.getAttribute('aria-pressed')).toBe('true')
  })

  it('second click on same option does nothing (already locked)', () => {
    const widget = makeWidget(2)
    const onSubmit = vi.fn()
    render(<FlashcardActive widget={widget} onSubmit={onSubmit} />)

    fireEvent.click(screen.getByText('right0'))
    fireEvent.click(screen.getByText('right0'))
    // No double-submit after advancing
    act(() => { vi.advanceTimersByTime(400) })
    // Still only one advance, not double
    expect(screen.queryByText('Wort1')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Tests — FlashcardActive: new card starts clean
// ---------------------------------------------------------------------------

describe('FlashcardActive — new card starts clean', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('advances to the next card after 400 ms', () => {
    const widget = makeWidget(3)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    fireEvent.click(screen.getByText('right0'))

    act(() => { vi.advanceTimersByTime(399) })
    expect(screen.queryByText('Wort1')).toBeNull()

    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getByText('Wort1')).toBeTruthy()
  })

  it('new card has no option pre-selected (all buttons enabled)', () => {
    const widget = makeWidget(2)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    fireEvent.click(screen.getByText('right0'))
    act(() => { vi.advanceTimersByTime(400) })

    // Card 2 is now shown; buttons must be enabled
    const buttons = document.querySelectorAll<HTMLButtonElement>('.fc-option')
    buttons.forEach((b) => expect(b.disabled).toBe(false))
  })

  it('counter increments after advancing', () => {
    const widget = makeWidget(3)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    expect(screen.getByText('1 / 3')).toBeTruthy()
    fireEvent.click(screen.getByText('right0'))
    act(() => { vi.advanceTimersByTime(400) })
    expect(screen.getByText('2 / 3')).toBeTruthy()
  })

  it('new card shows no aria-pressed on any button', () => {
    const widget = makeWidget(2)
    render(<FlashcardActive widget={widget} onSubmit={vi.fn()} />)

    fireEvent.click(screen.getByText('wrong0b'))
    act(() => { vi.advanceTimersByTime(400) })

    const buttons = document.querySelectorAll<HTMLButtonElement>('.fc-option')
    buttons.forEach((b) =>
      expect(b.getAttribute('aria-pressed')).toBe('false')
    )
  })
})

// ---------------------------------------------------------------------------
// Tests — FlashcardActive: onSubmit
// ---------------------------------------------------------------------------

describe('FlashcardActive — onSubmit', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('calls onSubmit with all answers after last card is answered', () => {
    const widget = makeWidget(2)
    const onSubmit = vi.fn()
    render(<FlashcardActive widget={widget} onSubmit={onSubmit} />)

    // Card 1
    fireEvent.click(screen.getByText('right0'))
    act(() => { vi.advanceTimersByTime(400) })

    // Card 2 (last) — pick option index 1
    fireEvent.click(screen.getByText('wrong1a'))
    act(() => { vi.advanceTimersByTime(400) })

    expect(onSubmit).toHaveBeenCalledTimes(1)
    const [answers] = onSubmit.mock.calls[0]
    expect(answers).toHaveLength(2)
    expect(answers[0]).toEqual({ card_id: 'c0', selected_index: 0 })
    expect(answers[1]).toEqual({ card_id: 'c1', selected_index: 1 })
  })

  it('does not call onSubmit before the last card is answered', () => {
    const widget = makeWidget(3)
    const onSubmit = vi.fn()
    render(<FlashcardActive widget={widget} onSubmit={onSubmit} />)

    fireEvent.click(screen.getByText('right0'))
    act(() => { vi.advanceTimersByTime(400) })

    fireEvent.click(screen.getByText('right1'))
    act(() => { vi.advanceTimersByTime(400) })

    // Not yet submitted — still on card 3
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('single-card widget calls onSubmit immediately after selection', () => {
    const widget = makeWidget(1)
    const onSubmit = vi.fn()
    render(<FlashcardActive widget={widget} onSubmit={onSubmit} />)

    fireEvent.click(screen.getByText('right0'))
    act(() => { vi.advanceTimersByTime(400) })

    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('resumes from initialIndex with savedAnswers pre-populated', () => {
    const widget = makeWidget(3)
    const onSubmit = vi.fn()
    // Already answered c0 (selected_index=2), resume from card index 1
    const saved = new Map([['c0', 2]])
    render(
      <FlashcardActive
        widget={widget}
        onSubmit={onSubmit}
        initialIndex={1}
        savedAnswers={saved}
      />,
    )

    // Should start on card 1
    expect(screen.getByText('Wort1')).toBeTruthy()

    // Answer cards 1 and 2
    fireEvent.click(screen.getByText('right1'))
    act(() => { vi.advanceTimersByTime(400) })
    fireEvent.click(screen.getByText('wrong2b'))
    act(() => { vi.advanceTimersByTime(400) })

    expect(onSubmit).toHaveBeenCalledTimes(1)
    const [answers] = onSubmit.mock.calls[0]
    // c0 answer preserved from savedAnswers
    expect(answers.find((a: { card_id: string }) => a.card_id === 'c0')?.selected_index).toBe(2)
    expect(answers.find((a: { card_id: string }) => a.card_id === 'c1')?.selected_index).toBe(0)
    expect(answers.find((a: { card_id: string }) => a.card_id === 'c2')?.selected_index).toBe(2)
  })
})

// ---------------------------------------------------------------------------
// Tests — FlashcardResult: results display
// ---------------------------------------------------------------------------

describe('FlashcardResult', () => {
  afterEach(() => { cleanup() })

  it('displays score/total', () => {
    const widget = makeWidget(3)
    const results = makeResults(widget)
    render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={3}
        total={3}
      />,
    )
    expect(screen.getByText('3 / 3')).toBeTruthy()
    expect(screen.getByText('correct')).toBeTruthy()
  })

  it('displays correct word and answer for each result row', () => {
    const widget = makeWidget(2)
    const results = makeResults(widget)
    const { container } = render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={2}
        total={2}
      />,
    )
    // Headwords are now wrapped in WordToken; query the button spans directly.
    const headwords = container.querySelectorAll<HTMLElement>('.fc-result-word [role="button"]')
    expect(headwords[0]?.textContent).toBe('Wort0')
    expect(headwords[1]?.textContent).toBe('Wort1')
  })

  it('shows wrong-row class for incorrect answers', () => {
    const widget = makeWidget(2)
    const results = makeResults(widget, 1) // card at index 1 is wrong
    const { container } = render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={1}
        total={2}
      />,
    )
    const wrongRows = container.querySelectorAll('.fc-result-row-wrong')
    expect(wrongRows).toHaveLength(1)
    const correctRows = container.querySelectorAll('.fc-result-row-ok')
    expect(correctRows).toHaveLength(1)
  })

  it('shows retake button when onRetake is provided', () => {
    const widget = makeWidget(1)
    const results = makeResults(widget)
    const onRetake = vi.fn()
    render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={1}
        total={1}
        onRetake={onRetake}
      />,
    )
    const btn = screen.getByText('Take again')
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    expect(onRetake).toHaveBeenCalledTimes(1)
  })

  it('does not show retake button when onRetake is absent', () => {
    const widget = makeWidget(1)
    const results = makeResults(widget)
    render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={1}
        total={1}
      />,
    )
    expect(screen.queryByText('Take again')).toBeNull()
  })

  it('shows partial score correctly', () => {
    const widget = makeWidget(4)
    const results = makeResults(widget, 2) // one wrong
    render(
      <FlashcardResult
        widget={widget}
        cards={results}
        score={3}
        total={4}
      />,
    )
    expect(screen.getByText('3 / 4')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// Tests — FlashcardResult: headword tap-to-gloss
// ---------------------------------------------------------------------------

describe('FlashcardResult — headword tap-to-gloss', () => {
  beforeEach(() => {
    resetPopoverSingleton()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lemma: 'wort0',
        article: null,
        gloss: 'word zero',
        cefr_level: 'A1',
        example_de: null,
        example_en: null,
        example_de_2: null,
        example_en_2: null,
        source: 'cache',
      }),
    }))
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    resetPopoverSingleton()
  })

  it('headword in results row has role=button', () => {
    const widget = makeWidget(2)
    const results = makeResults(widget)
    const { container } = render(
      <FlashcardResult widget={widget} cards={results} score={2} total={2} />,
    )
    const headword = container.querySelector('.fc-result-word [role="button"]')
    expect(headword).not.toBeNull()
    expect(headword?.textContent).toBe('Wort0')
  })

  it('tapping a headword calls fetch with the card word as lookup key', async () => {
    const widget = makeWidget(2)
    const results = makeResults(widget)
    const { container } = render(
      <FlashcardResult widget={widget} cards={results} score={2} total={2} />,
    )
    const headword = container.querySelector<HTMLElement>('.fc-result-word [role="button"]')
    expect(headword).not.toBeNull()
    fireEvent.click(headword!)

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })
    const url = vi.mocked(fetch).mock.calls[0][0] as string
    expect(url).toMatch(/\/api\/word\?/)
    // The widget word is 'Wort0'; client sends it verbatim (server normalizes).
    expect(url).toContain('q=Wort0')
  })

  it('popover shows the fetched gloss after tapping headword', async () => {
    const widget = makeWidget(1)
    const results = makeResults(widget)
    const { container } = render(
      <FlashcardResult widget={widget} cards={results} score={1} total={1} />,
    )
    const headword = container.querySelector<HTMLElement>('.fc-result-word [role="button"]')
    fireEvent.click(headword!)

    await waitFor(() => {
      expect(screen.getByText('word zero')).toBeTruthy()
    })
  })

  it('multi-form headword resolves to base lemma before comma', async () => {
    // Simulate a card with conjugation notes like a reflexive verb entry.
    const multiFormWord = 'kümmern (sich), kümmert sich, hat sich gekümmert'
    const widget: FlashcardMatchingWidget = {
      type: 'flashcard-matching',
      widget_id: 'w1',
      cefr_level: 'B1',
      cards: [{
        card_id: 'c0',
        word: multiFormWord,
        options: ['to take care of', 'to work', 'to go', 'to see'],
      }],
    }
    const results: FlashcardMatchingCardResult[] = [{
      card_id: 'c0',
      word: multiFormWord,
      correct_answer: 'to take care of',
      correct_index: 0,
      selected_index: 0,
      correct: true,
    }]

    const { container } = render(
      <FlashcardResult widget={widget} cards={results} score={1} total={1} />,
    )
    const headword = container.querySelector<HTMLElement>('.fc-result-word [role="button"]')
    // Full display text is preserved
    expect(headword?.textContent).toBe(multiFormWord)

    fireEvent.click(headword!)

    await waitFor(() => {
      expect(vi.mocked(fetch)).toHaveBeenCalled()
    })
    const url = vi.mocked(fetch).mock.calls[0][0] as string
    // Base lemma "kümmern" (strip paren part and after comma)
    expect(url).toContain(encodeURIComponent('kümmern'))
    expect(url).not.toContain(encodeURIComponent('sich'))
  })
})
