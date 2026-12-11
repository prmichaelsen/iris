// @vitest-environment jsdom
/**
 * Regression tests for the "Practice study list" crash.
 *
 * Bug: tapping "Practice study list" on an account whose words are not in
 * the goethe vocab database caused the API to return a 404 JSON error.
 * The client set that error response as the quiz widget, then QuizFullScreen
 * tried to access widget.items[0] and crashed with
 * "undefined is not an object (evaluating 't.items[a]')".
 *
 * Tests:
 *   WordsTabV2 — study pill
 *     - button not shown when study list is empty
 *     - shows inline error when API returns 404 (no vocab match)
 *     - shows inline error when API returns a widget with no items
 *     - does not open practice overlay on API error
 *
 *   QuizFullScreen — empty-items guard
 *     - renders empty-state message rather than crashing with items undefined
 *     - renders empty-state message with items: []
 *
 * Requires: jsdom, @testing-library/react
 */

import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { WordsTabV2 } from './ProgressPage'
import { QuizFullScreen } from './widgets/GeneratedQuiz'
import type { GeneratedQuizWidget } from '../shared/types/widgets'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeWordsData(
  studyList: { lemma: string; gloss: string; pct: number }[] = [],
) {
  return {
    due_count: 0,
    learning: [],
    study_list: studyList,
    seen: [],
    levels: {},
  }
}

function stubProgressWords(data: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/api/progress/words')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(data) })
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }),
  )
}

function stubProgressWordsThenPractice(
  progressData: object,
  practiceResponse: { ok: boolean; status?: number; body: object },
) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (typeof url === 'string' && url.includes('/api/progress/words')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(progressData) })
      }
      if (typeof url === 'string' && url.includes('/api/practice/words')) {
        return Promise.resolve({
          ok: practiceResponse.ok,
          status: practiceResponse.status ?? (practiceResponse.ok ? 200 : 404),
          json: () => Promise.resolve(practiceResponse.body),
        })
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    }),
  )
}

function makeQuizWidget(overrides?: Partial<GeneratedQuizWidget>): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'w1',
    title: 'Practice',
    cefr_level: 'A2',
    items: [
      {
        kind: 'multiple-choice',
        item_id: 'i1',
        prompt: 'What does "das Haus" mean?',
        options: ['house', 'car', 'street', 'park'],
        correct_index: 0,
      },
    ],
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Wait for the data-loading phase to complete (Loading… disappears). */
async function waitForDataLoad() {
  await waitFor(() => {
    expect(document.querySelector('.progress-loading')).toBeFalsy()
  })
}

/** Click the "Study list" pill and wait for it to become active. */
async function switchToStudyPill() {
  const studyPill = screen.getByRole('button', { name: /study list/i })
  fireEvent.click(studyPill)
  await waitFor(() => {
    expect(studyPill.getAttribute('aria-pressed')).toBe('true')
  })
}

// ---------------------------------------------------------------------------
// WordsTabV2 — study pill
// ---------------------------------------------------------------------------

describe('WordsTabV2 — study pill', () => {
  it('does not show Practice button when study list is empty', async () => {
    stubProgressWords(makeWordsData([]))
    render(<WordsTabV2 lang="deu" />)
    await waitForDataLoad()
    await switchToStudyPill()
    expect(
      screen.queryByRole('button', { name: /practice study list/i }),
    ).toBeFalsy()
    expect(screen.getByText(/ask iris to add words/i)).toBeTruthy()
  })

  it('shows inline error when practice API returns 404 (no vocab match)', async () => {
    stubProgressWordsThenPractice(
      makeWordsData([{ lemma: 'unbekannt', gloss: 'unknown', pct: 0 }]),
      { ok: false, status: 404, body: { error: 'No vocab items found with glosses' } },
    )
    render(<WordsTabV2 lang="deu" />)
    await waitForDataLoad()
    await switchToStudyPill()
    const btn = screen.getByRole('button', { name: /practice study list/i })
    await act(async () => { fireEvent.click(btn) })
    await waitFor(() =>
      expect(screen.getByText(/aren't in the vocabulary database/i)).toBeTruthy(),
    )
    // Overlay must NOT have opened
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
  })

  it('shows inline error when practice API returns a widget with no items', async () => {
    stubProgressWordsThenPractice(
      makeWordsData([{ lemma: 'fahren', gloss: 'to drive', pct: 50 }]),
      {
        ok: true,
        body: {
          type: 'generated-quiz',
          widget_id: 'w0',
          title: 'Practice',
          cefr_level: 'A1',
          items: [],
        },
      },
    )
    render(<WordsTabV2 lang="deu" />)
    await waitForDataLoad()
    await switchToStudyPill()
    const btn = screen.getByRole('button', { name: /practice study list/i })
    await act(async () => { fireEvent.click(btn) })
    await waitFor(() =>
      expect(screen.getByText(/no practice items found/i)).toBeTruthy(),
    )
    expect(document.querySelector('[role="dialog"]')).toBeFalsy()
  })
})

// ---------------------------------------------------------------------------
// QuizFullScreen — empty-items guard
// ---------------------------------------------------------------------------

describe('QuizFullScreen — empty-items guard', () => {
  it('renders empty-state message rather than crashing when items is undefined', () => {
    const widget = makeQuizWidget({
      items: undefined as unknown as GeneratedQuizWidget['items'],
    })
    const onComplete = vi.fn()
    const onClose = vi.fn()
    // This would crash before the fix.
    render(
      <QuizFullScreen
        widget={widget}
        initialIndex={0}
        onComplete={onComplete}
        onClose={onClose}
      />,
    )
    expect(screen.getByText(/no practice items found/i)).toBeTruthy()
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('renders empty-state message when items is an empty array', () => {
    const widget = makeQuizWidget({ items: [] })
    render(
      <QuizFullScreen
        widget={widget}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText(/no practice items found/i)).toBeTruthy()
  })
})
