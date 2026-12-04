/**
 * Tests for flashcard option deduplication and synonym grading.
 *
 * Bug (before fix): distractor generation had no dedup, so the correct answer
 * could appear twice as an option (e.g. "conclusion" listed as both correct
 * answer and distractor for "der Schluss"); grading rejected valid synonyms
 * ("few" for "wenig/little", "wrong" for "falsch/false").
 *
 * Fix: distractors are deduped against correctAnswer and each other (case-
 * insensitive) during card build; correctMap stores valid_answers[] extended
 * by Haiku synonym validation; gradeWidgetItem accepts any valid_answer.
 */
import { describe, it, expect } from 'vitest'

// ---------------------------------------------------------------------------
// Dedup logic extracted from flashcard.ts for unit testing
// ---------------------------------------------------------------------------

function buildUniqueDistractors(
  correctAnswer: string,
  candidates: string[],
): string[] {
  const normalizedCorrect = correctAnswer.toLowerCase().trim()
  const seen = new Set([normalizedCorrect])
  const distractors: string[] = []
  for (const d of candidates) {
    if (distractors.length >= 3) break
    const nd = d.toLowerCase().trim()
    if (!seen.has(nd)) {
      seen.add(nd)
      distractors.push(d)
    }
  }
  return distractors
}

// ---------------------------------------------------------------------------
// Grading logic extracted from index.ts for unit testing
// ---------------------------------------------------------------------------

type CorrectMapEntry = {
  correct_index: number
  correct_answer?: string
  valid_answers?: string[]
}

function gradeFlashcard(
  options: string[],
  correctMap: CorrectMapEntry,
  selectedIndex: number,
): boolean {
  if (selectedIndex === (correctMap.correct_index ?? -2)) return true
  const validAnswers = correctMap.valid_answers
  if (validAnswers && validAnswers.length > 1) {
    const selectedOption = options[selectedIndex]
    if (selectedOption) {
      return validAnswers.some(
        (va) => va.toLowerCase().trim() === selectedOption.toLowerCase().trim()
      )
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// Tests — deduplication
// ---------------------------------------------------------------------------

describe('flashcard distractor deduplication', () => {
  it('removes distractor that equals correct answer (case-insensitive)', () => {
    // "der Schluss" → correct "conclusion"; DB returns "conclusion" as distractor
    const distractors = buildUniqueDistractors('conclusion', [
      'conclusion',  // exact duplicate of correct answer
      'beginning',
      'result',
    ])
    expect(distractors).not.toContain('conclusion')
    expect(distractors).toHaveLength(2)
    expect(distractors).toContain('beginning')
    expect(distractors).toContain('result')
  })

  it('removes duplicate with different casing', () => {
    const distractors = buildUniqueDistractors('departure', [
      'Departure',  // same word, different casing
      'arrival',
      'journey',
    ])
    expect(distractors).not.toContain('Departure')
    expect(distractors).toHaveLength(2)
  })

  it('removes duplicate distractors within the list', () => {
    const distractors = buildUniqueDistractors('little', [
      'big',
      'big',   // duplicate
      'small',
    ])
    expect(distractors).toHaveLength(2)
    expect(distractors.filter((d) => d === 'big')).toHaveLength(1)
  })

  it('accepts 3 unique distractors when no duplicates', () => {
    const distractors = buildUniqueDistractors('little', [
      'few',
      'big',
      'many',
    ])
    expect(distractors).toHaveLength(3)
  })
})

// ---------------------------------------------------------------------------
// Tests — synonym grading via valid_answers
// ---------------------------------------------------------------------------

describe('flashcard grading with valid_answers synonyms', () => {
  it('accepts primary correct_index (exact index match)', () => {
    const options = ['few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
      correct_answer: 'little',
      valid_answers: ['little'],
    }
    expect(gradeFlashcard(options, info, 2)).toBe(true)
  })

  it('rejects wrong index with no valid_answers synonym', () => {
    const options = ['few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
      correct_answer: 'little',
      valid_answers: ['little'],
    }
    expect(gradeFlashcard(options, info, 0)).toBe(false)  // 'few' not in valid_answers
  })

  it('accepts synonym distractor when valid_answers includes it', () => {
    // wenig: correct_answer='little', but 'few' is also valid
    const options = ['few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
      correct_answer: 'little',
      valid_answers: ['little', 'few'],  // Haiku identified 'few' as synonym
    }
    expect(gradeFlashcard(options, info, 0)).toBe(true)   // user picked 'few' → correct
  })

  it('accepts synonym with different casing', () => {
    const options = ['Few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
      correct_answer: 'little',
      valid_answers: ['little', 'few'],
    }
    expect(gradeFlashcard(options, info, 0)).toBe(true)   // 'Few' matches 'few' case-insensitively
  })

  it('rejects wrong answer even when valid_answers is present', () => {
    const options = ['few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
      correct_answer: 'little',
      valid_answers: ['little', 'few'],
    }
    expect(gradeFlashcard(options, info, 1)).toBe(false)  // 'big' is never correct
    expect(gradeFlashcard(options, info, 3)).toBe(false)  // 'many' is never correct
  })

  it('backward compat: works with no valid_answers field (old sessions)', () => {
    const options = ['few', 'big', 'little', 'many']
    const info: CorrectMapEntry = {
      correct_index: 2,
    }
    // Falls through to index comparison only
    expect(gradeFlashcard(options, info, 2)).toBe(true)
    expect(gradeFlashcard(options, info, 0)).toBe(false)
  })
})
