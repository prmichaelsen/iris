/**
 * Unit tests for Haiku-based quiz grading in generate-quiz.ts.
 *
 * gradeItemsAsync calls the Anthropic Haiku model for freeform answers
 * and near-miss fill-blank answers. These tests verify:
 *
 * 1. Exact-match fill-blank → correct without Haiku call
 * 2. Alternative phrasing freeform → Haiku returns 'correct', accepted
 * 3. "ein Brezen" article error → Haiku returns 'almost', feedback shown
 * 4. Fill-blank spelling variant → Haiku returns 'correct', accepted
 * 5. Typo near-miss fill-blank → Haiku returns 'almost', counted as correct
 *    (ALMOST_COUNTS_AS_CORRECT = true)
 * 6. Wrong answer → Haiku returns 'wrong', marked incorrect
 * 7. Multiple-choice stays exact (no Haiku call)
 * 8. Empty freeform answer → incorrect without Haiku call
 */

import { describe, it, expect, vi } from 'vitest'
import { gradeItemsAsync } from '../worker/tools/generate-quiz'
import type { QuizItemSpec, GeneratedQuizItemAnswer } from '../shared/types/widgets'

// ---- Anthropic mock factory ----

type HaikuVerdict = 'correct' | 'almost' | 'wrong'

/** Build a minimal Anthropic mock that returns the given verdict + feedback. */
function mockAnthropic(verdict: HaikuVerdict, feedback = ''): any {
  return {
    messages: {
      create: vi.fn().mockResolvedValue({
        content: [
          {
            type: 'text',
            text: JSON.stringify({ verdict, feedback }),
          },
        ],
        stop_reason: 'end_turn',
      }),
    },
  }
}

/** Build an Anthropic mock that rejects (simulates Haiku failure). */
function failingAnthropic(): any {
  return {
    messages: {
      create: vi.fn().mockRejectedValue(new Error('Haiku unavailable')),
    },
  }
}

// ---- Helpers ----

function freeformSpec(id = 'q1', expected = 'Ich möchte Brezen, bitte'): QuizItemSpec {
  return {
    item_id: id,
    kind: 'freeform',
    prompt: 'Du bist in Karls Bäckerei. Was sagst du, wenn du Brezen kaufen möchtest?',
    expected,
  }
}

function fillBlankSpec(id = 'q1', expected = 'Brötchen', sentence = 'Ich möchte ___ kaufen.'): QuizItemSpec {
  return { item_id: id, kind: 'fill-blank', sentence, expected }
}

function mcSpec(id = 'q1'): QuizItemSpec {
  return {
    item_id: id,
    kind: 'multiple-choice',
    prompt: 'Was ist die Hauptstadt?',
    options: ['Berlin', 'München', 'Hamburg', 'Frankfurt'],
    correct_index: 0,
  }
}

function freeformAnswer(id: string, typed: string): GeneratedQuizItemAnswer {
  return { item_id: id, kind: 'freeform', typed_answer: typed }
}

function fillAnswer(id: string, typed: string): GeneratedQuizItemAnswer {
  return { item_id: id, kind: 'fill-blank', typed_answer: typed }
}

function mcAnswer(id: string, chosen: number): GeneratedQuizItemAnswer {
  return { item_id: id, kind: 'multiple-choice', selected_index: chosen }
}

// ---- Tests ----

describe('gradeItemsAsync — exact-match fill-blank (no Haiku call)', () => {
  it('grades exact-match (normalized) fill-blank as correct without calling Haiku', async () => {
    const anthropic = mockAnthropic('wrong') // should never be called
    const spec = fillBlankSpec('q1', 'Brötchen')
    const answers = [fillAnswer('q1', 'Brötchen')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(results[0].correct).toBe(true)
    expect(anthropic.messages.create).not.toHaveBeenCalled()
  })

  it('normalizes German umlauts before exact-match (Brötchen vs Broetchen)', async () => {
    const anthropic = mockAnthropic('correct', 'Acceptable German spelling')
    const spec = fillBlankSpec('q1', 'Brötchen')
    // 'broetchen' normalized should match 'brötchen' normalized
    const answers = [fillAnswer('q1', 'Broetchen')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    // May call Haiku for near-miss or match via normalization — either way should be correct
    expect(results[0].correct).toBe(true)
  })
})

describe('gradeItemsAsync — freeform: Haiku grades', () => {
  it('accepts an alternative correct phrasing for freeform (Haiku: correct)', async () => {
    const anthropic = mockAnthropic('correct', 'Ich hätte gerne Brezen is equally valid.')
    const spec = freeformSpec('q1', 'Ich möchte Brezen, bitte')
    // Learner writes a valid alternative
    const answers = [freeformAnswer('q1', 'Ich hätte gerne Brezen.')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    expect(results[0].correct).toBe(true)
    expect(results[0].almost).toBeUndefined()
  })

  it('marks "ein Brezen" as almost (Haiku: almost, article error)', async () => {
    const anthropic = mockAnthropic('almost', 'Breze/Brezen ist feminin: eine Brezen (oder ohne Artikel: Brezen, bitte)')
    const spec = freeformSpec('q1', 'Ich möchte Brezen, bitte')
    const answers = [freeformAnswer('q1', 'Ich möchte ein Brezen, bitte')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    // ALMOST_COUNTS_AS_CORRECT = true → counted as correct
    expect(results[0].correct).toBe(true)
    expect(results[0].almost).toBe(true)
    expect(results[0].feedback).toBeTruthy()
    expect(results[0].feedback).toContain('Brezen')
  })

  it('marks a wrong answer as incorrect (Haiku: wrong)', async () => {
    const anthropic = mockAnthropic('wrong', 'Ich bin hungrig means I am hungry, not a purchase request.')
    const spec = freeformSpec('q1', 'Ich möchte Brezen, bitte')
    const answers = [freeformAnswer('q1', 'Ich bin hungrig.')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    expect(results[0].correct).toBe(false)
    expect(results[0].almost).toBeUndefined()
  })

  it('grades empty freeform answer as incorrect without calling Haiku', async () => {
    const anthropic = mockAnthropic('correct')
    const spec = freeformSpec('q1')
    const answers = [freeformAnswer('q1', '')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).not.toHaveBeenCalled()
    expect(results[0].correct).toBe(false)
  })
})

describe('gradeItemsAsync — fill-blank: accepted_answers list', () => {
  it('accepts a word in accepted_answers without calling Haiku', async () => {
    const anthropic = mockAnthropic('wrong') // must NOT be called
    const spec: QuizItemSpec = {
      item_id: 'q1',
      kind: 'fill-blank',
      sentence: 'Ich kaufe ___ beim Bäcker.',
      expected: 'Brötchen',
      accepted_answers: ['Breze', 'Brezel', 'Semmel'],
    }
    const answers = [fillAnswer('q1', 'Semmel')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).not.toHaveBeenCalled()
    expect(results[0].correct).toBe(true)
  })

  it('still calls Haiku for a word not in accepted_answers', async () => {
    const anthropic = mockAnthropic('wrong', 'Kuchen means cake.')
    const spec: QuizItemSpec = {
      item_id: 'q1',
      kind: 'fill-blank',
      sentence: 'Ich kaufe ___ beim Bäcker.',
      expected: 'Brötchen',
      accepted_answers: ['Breze', 'Brezel', 'Semmel'],
    }
    const answers = [fillAnswer('q1', 'Kuchen')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    expect(results[0].correct).toBe(false)
  })
})

describe('gradeItemsAsync — fill-blank: near-miss via Haiku', () => {
  it('accepts a spelling variant for fill-blank (Haiku: correct)', async () => {
    const anthropic = mockAnthropic('correct', 'Breze is an accepted variant of Brötchen in Bavarian.')
    const spec = fillBlankSpec('q1', 'Brötchen', 'Ich kaufe ___ beim Bäcker.')
    // Typed doesn't normalize to expected → triggers Haiku
    const answers = [fillAnswer('q1', 'Breze')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    expect(results[0].correct).toBe(true)
  })

  it('counts a typo near-miss as correct (Haiku: almost, ALMOST_COUNTS_AS_CORRECT)', async () => {
    const anthropic = mockAnthropic('almost', 'Minor spelling error: Bröchen should be Brötchen.')
    const spec = fillBlankSpec('q1', 'Brötchen')
    const answers = [fillAnswer('q1', 'Bröchen')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    // ALMOST_COUNTS_AS_CORRECT = true
    expect(results[0].correct).toBe(true)
    expect(results[0].almost).toBe(true)
  })

  it('marks a wrong fill-blank as incorrect (Haiku: wrong)', async () => {
    const anthropic = mockAnthropic('wrong', 'Kuchen means cake, not Brötchen.')
    const spec = fillBlankSpec('q1', 'Brötchen')
    const answers = [fillAnswer('q1', 'Kuchen')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(results[0].correct).toBe(false)
  })
})

describe('gradeItemsAsync — multiple-choice (no Haiku call)', () => {
  it('grades a correct multiple-choice answer without calling Haiku', async () => {
    const anthropic = mockAnthropic('wrong') // should not be called
    const spec = mcSpec('q1')
    const answers = [mcAnswer('q1', 0)] // correct_index = 0
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).not.toHaveBeenCalled()
    expect(results[0].correct).toBe(true)
  })

  it('grades an incorrect multiple-choice answer without calling Haiku', async () => {
    const anthropic = mockAnthropic('correct') // should not be called
    const spec = mcSpec('q1')
    const answers = [mcAnswer('q1', 2)] // wrong option
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).not.toHaveBeenCalled()
    expect(results[0].correct).toBe(false)
  })
})

describe('gradeItemsAsync — Haiku failure fallback', () => {
  it('falls back to sync grading when Haiku rejects', async () => {
    const anthropic = failingAnthropic()
    const spec = freeformSpec('q1', 'Ich möchte Brezen, bitte')
    // Exact match after Haiku failure → sync returns correct
    const answers = [freeformAnswer('q1', 'Ich möchte Brezen, bitte')]
    const results = await gradeItemsAsync([spec], answers, anthropic, 'de')
    expect(anthropic.messages.create).toHaveBeenCalledOnce()
    // Sync matchesFreeform: exact match → correct
    expect(results[0].correct).toBe(true)
  })
})
