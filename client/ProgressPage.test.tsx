// @vitest-environment jsdom
/**
 * Component tests for ProgressPage: LessonsTab and PastQuizResultsView.
 *
 * Tests:
 *   LessonsTab
 *     - quiz rows render as buttons with accessible labels
 *     - tapping a quiz row opens PastQuizResultsView
 *
 *   PastQuizResultsView
 *     - renders score-only overlay when API returns items: null (old quiz)
 *     - renders score-only overlay while loading
 *     - renders QuizResultsScreen when API returns items array
 *     - Retake button calls onClose (current behaviour)
 *
 *   Fill-blank rendering
 *     - sentence ending with ___ renders without crashing (no undefined after blank)
 *
 * Requires: jsdom, @testing-library/react
 */

import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { LessonsTab, PastQuizResultsView, type QuizRow } from './ProgressPage'
import { QuizResultsScreen } from './widgets/GeneratedQuiz'
import type { GeneratedQuizItemResult, GeneratedQuizWidget } from '../shared/types/widgets'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeQuizRow(overrides?: Partial<QuizRow>): QuizRow {
  return {
    id: 'q1',
    topic: 'café ordering',
    title: 'Café Challenge',
    score_correct: 4,
    score_total: 5,
    completed_at: Math.floor(Date.now() / 1000) - 3600,
    ...overrides,
  }
}

function makeLessons(quizzes: QuizRow[] = [makeQuizRow()]) {
  return {
    cefr_progress: [],
    recent_quizzes: quizzes,
  }
}

/** Minimal GeneratedQuizItemResult for a fill-blank item */
function makeFillBlankResult(sentence: string): GeneratedQuizItemResult {
  return {
    item_id: 'fb1',
    kind: 'fill-blank',
    sentence,
    expected: 'fahre',
    typed_answer: 'fahre',
    correct: true,
  }
}

/** Mock a successful fetch returning PastQuizData */
function stubFetchWithItems(items: GeneratedQuizItemResult[] | null = null) {
  const data = {
    attempt: {
      id: 'q1',
      language: 'deu',
      topic: 'café ordering',
      title: 'Café Challenge',
      cefr_level: 'A2',
      score_correct: 4,
      score_total: 5,
      completed_at: Math.floor(Date.now() / 1000) - 3600,
    },
    items,
  }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    json: () => Promise.resolve(data),
  }))
}

/** Mock a fetch that never resolves (simulates loading state) */
function stubFetchHanging() {
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
}

// ---------------------------------------------------------------------------
// LessonsTab
// ---------------------------------------------------------------------------

describe('LessonsTab', () => {
  it('renders a quiz row as a button with accessible label', () => {
    render(<LessonsTab lessons={makeLessons()} />)
    const btn = screen.getByRole('button', { name: /View results: Café Challenge/i })
    expect(btn).toBeTruthy()
  })

  it('shows quiz title in the button', () => {
    render(<LessonsTab lessons={makeLessons()} />)
    expect(screen.getByText('Café Challenge')).toBeTruthy()
  })

  it('falls back to topic when title is null', () => {
    const row = makeQuizRow({ title: null })
    render(<LessonsTab lessons={makeLessons([row])} />)
    const btn = screen.getByRole('button', { name: /View results: café ordering/i })
    expect(btn).toBeTruthy()
  })

  it('shows score fraction in row', () => {
    render(<LessonsTab lessons={makeLessons()} />)
    expect(screen.getByText('4/5')).toBeTruthy()
  })

  it('tapping a quiz row opens PastQuizResultsView (fetch hanging → loading state)', async () => {
    stubFetchHanging()
    render(<LessonsTab lessons={makeLessons()} />)
    const btn = screen.getByRole('button', { name: /View results: Café Challenge/i })
    fireEvent.click(btn)
    // Loading state renders an aria-label "Loading"
    await waitFor(() => {
      expect(document.querySelector('[aria-label="Loading"]')).toBeTruthy()
    })
  })

  it('renders empty-state hint when no quizzes', () => {
    render(<LessonsTab lessons={{ cefr_progress: [], recent_quizzes: [] }} />)
    expect(screen.getByText(/Ask Iris to run a quiz/i)).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// PastQuizResultsView — score-only overlay (old quiz, no items)
// ---------------------------------------------------------------------------

describe('PastQuizResultsView — score-only (old quiz)', () => {
  it('shows score fraction in overlay when items is null', async () => {
    stubFetchWithItems(null)
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Café Challenge"
        score={4}
        total={5}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() => {
      // Score renders as "4 / 5" with thin-space character
      const score = document.querySelector('.quiz-score-big')
      expect(score).toBeTruthy()
      expect(score!.getAttribute('aria-label')).toMatch(/Score: 4 out of 5/)
    })
  })

  it('shows "No detailed breakdown available" for old quizzes', async () => {
    stubFetchWithItems(null)
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Old Quiz"
        score={3}
        total={5}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() => {
      expect(screen.getByText(/No detailed breakdown available/i)).toBeTruthy()
    })
  })

  it('renders score-only overlay title bar', async () => {
    stubFetchWithItems(null)
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Café Challenge"
        score={4}
        total={5}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() => {
      // FullScreenTopBar renders the title
      expect(screen.getByText('Café Challenge')).toBeTruthy()
    })
  })

  it('Close button calls onClose', async () => {
    stubFetchWithItems(null)
    const onClose = vi.fn()
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Old Quiz"
        score={3}
        total={5}
        onClose={onClose}
      />,
    )
    await waitFor(() => screen.getByText(/No detailed breakdown available/i))
    const closeBtn = screen.getByText('Close')
    fireEvent.click(closeBtn)
    expect(onClose).toHaveBeenCalledOnce()
  })
})

// ---------------------------------------------------------------------------
// PastQuizResultsView — full results (quiz with items)
// ---------------------------------------------------------------------------

describe('PastQuizResultsView — full results (new quiz with items)', () => {
  it('renders QuizResultsScreen when items are present', async () => {
    const items: GeneratedQuizItemResult[] = [
      {
        item_id: 'i1',
        kind: 'fill-blank',
        sentence: 'Ich ___ Kaffee.',
        expected: 'trinke',
        typed_answer: 'trinke',
        correct: true,
      },
    ]
    stubFetchWithItems(items)
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Café Challenge"
        score={1}
        total={1}
        onClose={vi.fn()}
      />,
    )
    // QuizResultsScreen renders a .quiz-result-rows container
    await waitFor(() => {
      expect(document.querySelector('.quiz-result-rows')).toBeTruthy()
    })
  })

  it('Retake button opens QuizFullScreen with same questions', async () => {
    const items: GeneratedQuizItemResult[] = [
      {
        item_id: 'i1',
        kind: 'fill-blank',
        sentence: 'Er ___ schnell.',
        expected: 'läuft',
        typed_answer: 'lauft',
        correct: false,
      },
    ]
    stubFetchWithItems(items)
    const onClose = vi.fn()
    render(
      <PastQuizResultsView
        quizId="q1"
        displayTitle="Café Challenge"
        score={0}
        total={1}
        onClose={onClose}
      />,
    )
    await waitFor(() => document.querySelector('.quiz-result-rows'))
    // QuizResultsScreen has a "Take again" button (the retake action)
    const retakeBtn = screen.getByRole('button', { name: /take again/i })
    fireEvent.click(retakeBtn)
    // onClose should NOT be called — retake opens QuizFullScreen instead
    expect(onClose).not.toHaveBeenCalled()
    // QuizFullScreen renders a quiz input for the first fill-blank item
    await waitFor(() => {
      expect(document.querySelector('.quiz-input')).toBeTruthy()
    })
  })
})

// ---------------------------------------------------------------------------
// Fill-blank single-blank rendering — sentence ending with ___ (no trailing text)
// ---------------------------------------------------------------------------

describe('QuizResultsScreen — fill-blank single-blank rendering', () => {
  it('renders without crashing when sentence ends with ___', () => {
    // Sentence: "Das Wort ist ___" — blank at end, parts[1] would be ''
    const items: GeneratedQuizItemResult[] = [
      makeFillBlankResult('Das Wort ist ___'),
    ]
    const widget: GeneratedQuizWidget = {
      type: 'generated-quiz',
      widget_id: 'w1',
      title: 'Vocab Test',
      cefr_level: 'A2',
      items: [],
    }
    expect(() =>
      render(
        <QuizResultsScreen
          widget={widget}
          items={items}
          score={1}
          total={1}
          onRetake={vi.fn()}
          onClose={vi.fn()}
        />,
      ),
    ).not.toThrow()
  })

  it('renders without crashing when sentence starts with ___', () => {
    const items: GeneratedQuizItemResult[] = [
      makeFillBlankResult('___ ist mein Name.'),
    ]
    const widget: GeneratedQuizWidget = {
      type: 'generated-quiz',
      widget_id: 'w2',
      title: 'Intro Test',
      cefr_level: 'A1',
      items: [],
    }
    expect(() =>
      render(
        <QuizResultsScreen
          widget={widget}
          items={items}
          score={1}
          total={1}
          onRetake={vi.fn()}
          onClose={vi.fn()}
        />,
      ),
    ).not.toThrow()
  })
})
