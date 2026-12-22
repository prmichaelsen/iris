// @vitest-environment jsdom
/**
 * Closing a generated quiz partway and reopening it must keep the answers
 * already given, and an unanswered gender-pick must read "(no answer)".
 * Source: originator voice report 2026-12-22 (quiz graded 1/5 after a
 * close and reopen).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react'
import {
  QuizFullScreen,
  QuizResultsScreen,
  buildClientResults,
  computeQuizScore,
  loadProgress,
} from './widgets/GeneratedQuiz'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItemAnswer,
} from '../shared/types/widgets'

afterEach(cleanup)
beforeEach(() => { localStorage.clear() })

/** Five multiple-choice items; the correct option of item n is "ok<n>". */
function makeFiveItemWidget(): GeneratedQuizWidget {
  return {
    type: 'generated-quiz',
    widget_id: 'reopen-w1',
    title: 'Reopen Quiz',
    cefr_level: 'A2',
    items: [1, 2, 3, 4, 5].map((n) => ({
      kind: 'multiple-choice' as const,
      item_id: `q${n}`,
      prompt: `Question ${n}?`,
      options: [`ok${n}`, `bad${n}`],
      correct_index: 0,
    })),
  }
}

/** Tap the correct option twice: first tap answers, second tap advances. */
async function answerCorrect(n: number) {
  const btn = screen.getByRole('button', { name: new RegExp(`^ok${n}`) })
  await act(async () => { fireEvent.click(btn) })
  await act(async () => { fireEvent.click(btn) })
}

describe('QuizFullScreen close and reopen', () => {
  it('grades all five items from the answers given across both sessions', async () => {
    const widget = makeFiveItemWidget()

    // Session 1: answer items 1-3, advance to item 4, answer it, then close.
    const first = render(
      <QuizFullScreen widget={widget} initialIndex={0} onComplete={vi.fn()} onClose={vi.fn()} />,
    )
    await answerCorrect(1)
    await answerCorrect(2)
    await answerCorrect(3)
    await waitFor(() => expect(screen.getByText('Question 4?')).toBeTruthy())
    // Answer item 4 but do not advance: this is where the learner closed.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^ok4/ }))
    })
    first.unmount()

    // Session 2: reopen at the saved index (3), answer items 4 and 5.
    const savedIndex = loadProgress(widget.widget_id)
    expect(savedIndex).toBe(3)
    const onComplete = vi.fn()
    render(
      <QuizFullScreen
        widget={widget}
        initialIndex={savedIndex}
        onComplete={onComplete}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('Question 4?')).toBeTruthy()
    await answerCorrect(4)
    await waitFor(() => expect(screen.getByText('Question 5?')).toBeTruthy())
    await answerCorrect(5)

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    const answers = onComplete.mock.calls[0][0] as GeneratedQuizItemAnswer[]
    expect(answers.map((a) => a.item_id)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5'])

    const results = buildClientResults(widget, answers)
    expect(computeQuizScore(results)).toBe(5)
  })

  it('re-answering an item after reopen replaces the earlier answer', async () => {
    const widget = makeFiveItemWidget()
    const first = render(
      <QuizFullScreen widget={widget} initialIndex={0} onComplete={vi.fn()} onClose={vi.fn()} />,
    )
    // Wrong answer to item 1, then close without advancing.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^bad1/ }))
    })
    first.unmount()

    const onComplete = vi.fn()
    render(
      <QuizFullScreen
        widget={widget}
        initialIndex={loadProgress(widget.widget_id)}
        onComplete={onComplete}
        onClose={vi.fn()}
      />,
    )
    for (const n of [1, 2, 3, 4, 5]) {
      await answerCorrect(n)
    }
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    const answers = onComplete.mock.calls[0][0] as GeneratedQuizItemAnswer[]
    expect(computeQuizScore(buildClientResults(widget, answers))).toBe(5)
  })
})

describe('unanswered gender-pick', () => {
  const widget: GeneratedQuizWidget = {
    type: 'generated-quiz',
    widget_id: 'gp-w1',
    title: 'Hundepark und Dativ',
    cefr_level: 'A2',
    items: [
      { kind: 'gender-pick', item_id: 'g1', noun: 'Hundepark', correct_article: 'der' },
    ],
  }

  it('shows "(no answer)" and not a default article', () => {
    const items = buildClientResults(widget, [])
    expect(items[0]).toMatchObject({ kind: 'gender-pick', correct: false, selected_article: null })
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
    expect(screen.getByText('(no answer)')).toBeTruthy()
  })
})
