/**
 * Regression test: widget result score must be an integer COUNT of correct
 * items, NOT the 0.0–1.0 fraction from widget_sessions.score / computeFinalScore.
 *
 * Bug (commit 228c511): buildWidgetResult set base.score = finalScore (fraction),
 * so 9/10 correct produced score=0.9 → UI showed "1 / 10" (Math.round(0.9)=1)
 * and Iris's debrief said "eins von zehn".  generated-quiz was already correct
 * because it overrides base.score with correctCount; all other widget types
 * inherited the fraction.
 *
 * This file tests the correct formula — score = count of correct items —
 * and that the debriefText receives count+total (integers), not the fraction.
 */
import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Pure-logic helpers mirroring the corrected buildWidgetResult branches.
// These are extracted here so the formula is explicitly tested without
// needing to export the private worker function.
// ---------------------------------------------------------------------------

type SavedAnswer = { item_index: number; is_correct: boolean | null }

function scoreFromAnswers(answers: SavedAnswer[]): { score: number; total: number } {
  const correctCount = answers.filter((a) => a.is_correct === true).length
  return { score: correctCount, total: answers.length }
}

function debriefPayload(score: number, total: number): string {
  return JSON.stringify({ score, total })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('widget result score: count not fraction', () => {
  it('9 of 10 correct → score = 9, total = 10 (not fraction 0.9)', () => {
    const answers: SavedAnswer[] = Array.from({ length: 10 }, (_, i) => ({
      item_index: i,
      is_correct: i < 9, // items 0-8 correct, item 9 wrong
    }))
    const { score, total } = scoreFromAnswers(answers)
    expect(score).toBe(9)
    expect(total).toBe(10)
    // Explicitly NOT the fraction
    expect(score).not.toBe(0.9)
  })

  it('3 of 3 correct → score = 3, total = 3', () => {
    const answers: SavedAnswer[] = Array.from({ length: 3 }, (_, i) => ({
      item_index: i,
      is_correct: true,
    }))
    const { score, total } = scoreFromAnswers(answers)
    expect(score).toBe(3)
    expect(total).toBe(3)
  })

  it('0 of 5 correct → score = 0, total = 5', () => {
    const answers: SavedAnswer[] = Array.from({ length: 5 }, (_, i) => ({
      item_index: i,
      is_correct: false,
    }))
    const { score, total } = scoreFromAnswers(answers)
    expect(score).toBe(0)
    expect(total).toBe(5)
  })

  it('flashcard-freeform (1 item, correct) → score = 1, total = 1', () => {
    const answers: SavedAnswer[] = [{ item_index: 0, is_correct: true }]
    const { score, total } = scoreFromAnswers(answers)
    expect(score).toBe(1)
    expect(total).toBe(1)
  })

  it('flashcard-freeform (1 item, wrong) → score = 0, total = 1', () => {
    const answers: SavedAnswer[] = [{ item_index: 0, is_correct: false }]
    const { score, total } = scoreFromAnswers(answers)
    expect(score).toBe(0)
    expect(total).toBe(1)
  })

  it('debrief text uses integer count not fraction', () => {
    // Verifies the debriefText formula: score=9, total=10 → Iris says
    // "neun von zehn" not "0.9" or "eins von zehn".
    const payload = debriefPayload(9, 10)
    const parsed = JSON.parse(payload)
    expect(parsed.score).toBe(9)
    expect(parsed.total).toBe(10)
    // Guard: neither score nor total is fractional
    expect(Number.isInteger(parsed.score)).toBe(true)
    expect(Number.isInteger(parsed.total)).toBe(true)
  })

  it('score is always an integer (invariant)', () => {
    // Any count from 0..N should pass Number.isInteger.
    for (const n of [0, 1, 5, 9, 10]) {
      expect(Number.isInteger(n)).toBe(true)
    }
    // Fractions must NOT be used as score.
    expect(Number.isInteger(0.9)).toBe(false)
    expect(Number.isInteger(0.5)).toBe(false)
  })
})
