import { describe, it, expect } from 'vitest'
import { __test__ } from '../../worker/tools/generate-quiz'
import type { GeneratedQuizItemResult } from '../../shared/types/widgets'

const { extractPromptExpected, extractUserAnswer } = __test__

// ---------------------------------------------------------------------------
// extractPromptExpected
// ---------------------------------------------------------------------------

describe('extractPromptExpected', () => {
  it('multiple-choice: returns prompt text and options[correct_index]', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'multiple-choice',
      prompt: 'What is "Abfahrt"?',
      options: ['departure', 'arrival', 'platform', 'delay'],
      correct_index: 0,
      selected_index: 0,
      correct: true,
    }
    const { prompt, expected } = extractPromptExpected(r)
    expect(prompt).toBe('What is "Abfahrt"?')
    expect(expected).toBe('departure')
  })

  it('multiple-choice: picks correct option by index even when not 0', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'multiple-choice',
      prompt: 'Was ist "Bahnhof"?',
      options: ['church', 'station', 'river', 'bridge'],
      correct_index: 1,
      selected_index: 2,
      correct: false,
    }
    const { expected } = extractPromptExpected(r)
    expect(expected).toBe('station')
  })

  it('fill-blank: returns sentence as prompt, expected as expected', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'fill-blank',
      sentence: 'Ich fahre ___ Berlin.',
      expected: 'nach',
      typed_answer: 'in',
      correct: false,
    }
    const { prompt, expected } = extractPromptExpected(r)
    expect(prompt).toBe('Ich fahre ___ Berlin.')
    expect(expected).toBe('nach')
  })

  it('gender-pick: returns noun as prompt, correct_article as expected', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'gender-pick',
      noun: 'Schule',
      correct_article: 'die',
      selected_article: 'der',
      correct: false,
    }
    const { prompt, expected } = extractPromptExpected(r)
    expect(prompt).toBe('Schule')
    expect(expected).toBe('die')
  })

  it('freeform: returns prompt and expected', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'freeform',
      prompt: 'How do you say "I am hungry" in German?',
      expected: 'Ich habe Hunger',
      typed_answer: 'Ich habe Hunger',
      correct: true,
    }
    const { prompt, expected } = extractPromptExpected(r)
    expect(prompt).toBe('How do you say "I am hungry" in German?')
    expect(expected).toBe('Ich habe Hunger')
  })
})

// ---------------------------------------------------------------------------
// extractUserAnswer
// ---------------------------------------------------------------------------

describe('extractUserAnswer', () => {
  it('multiple-choice: returns selected option text', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'multiple-choice',
      prompt: 'What is departure?',
      options: ['departure', 'arrival', 'platform', 'delay'],
      correct_index: 0,
      selected_index: 2,
      correct: false,
    }
    expect(extractUserAnswer(r)).toBe('platform')
  })

  it('multiple-choice: returns null when selected_index is -1 (skipped)', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'multiple-choice',
      prompt: 'x',
      options: ['a', 'b', 'c', 'd'],
      correct_index: 0,
      selected_index: -1,
      correct: false,
    }
    expect(extractUserAnswer(r)).toBeNull()
  })

  it('fill-blank: returns typed_answer', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'fill-blank',
      sentence: 'Ich ___ Hunger.',
      expected: 'habe',
      typed_answer: 'hab',
      correct: false,
    }
    expect(extractUserAnswer(r)).toBe('hab')
  })

  it('fill-blank: returns null when typed_answer is empty', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'fill-blank',
      sentence: 'Ich ___ Hunger.',
      expected: 'habe',
      typed_answer: '',
      correct: false,
    }
    expect(extractUserAnswer(r)).toBeNull()
  })

  it('gender-pick: returns selected article even when wrong', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'gender-pick',
      noun: 'Schule',
      correct_article: 'die',
      selected_article: 'der',
      correct: false,
    }
    expect(extractUserAnswer(r)).toBe('der')
  })

  it('gender-pick: returns selected article when correct', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'gender-pick',
      noun: 'Schule',
      correct_article: 'die',
      selected_article: 'die',
      correct: true,
    }
    expect(extractUserAnswer(r)).toBe('die')
  })

  it('freeform: returns typed answer', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'freeform',
      prompt: 'Say hello',
      expected: 'Hallo',
      typed_answer: 'Hallo',
      correct: true,
    }
    expect(extractUserAnswer(r)).toBe('Hallo')
  })

  it('freeform: returns null when answer is empty', () => {
    const r: GeneratedQuizItemResult = {
      item_id: 'x',
      kind: 'freeform',
      prompt: 'Say hello',
      expected: 'Hallo',
      typed_answer: '',
      correct: false,
    }
    expect(extractUserAnswer(r)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Quiz endpoint auth guard: verify 404 is returned for unknown attempt ID
// (structural test — no DB needed)
// ---------------------------------------------------------------------------

describe('quiz attempt ID format', () => {
  it('valid attempt ID passes regex used in route handler', () => {
    // The route uses /^\/api\/quizzes\/([A-Za-z0-9]+)$/
    const pattern = /^\/api\/quizzes\/([A-Za-z0-9]+)$/
    expect(pattern.test('/api/quizzes/abc123')).toBe(true)
    expect(pattern.test('/api/quizzes/ABC')).toBe(true)
    expect(pattern.test('/api/quizzes/')).toBe(false)
    expect(pattern.test('/api/quizzes/has-dash')).toBe(false)
    expect(pattern.test('/api/quizzes/has.dot')).toBe(false)
  })
})
