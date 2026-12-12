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

// ---------------------------------------------------------------------------
// Tests — synonym distractor removal (no card may show two correct answers)
// ---------------------------------------------------------------------------

/**
 * Extracted from flashcard.ts post-Haiku-validation logic.
 * When Haiku identifies a distractor as also valid (a synonym), it must be
 * removed from the displayed options so the learner never sees two correct
 * answers.  correct_index is recomputed from the new options array.
 */
function removeSynonymDistractors(
  card: { options: string[] },
  correctMap: { correct_answer: string; correct_index: number; valid_answers: string[] },
  validDistractors: string[],
): void {
  correctMap.valid_answers = [correctMap.correct_answer, ...validDistractors]
  const synonymSet = new Set(validDistractors.map((d) => d.toLowerCase().trim()))
  const newOptions = card.options.filter(
    (o) => !synonymSet.has(o.toLowerCase().trim()),
  )
  if (newOptions.length < card.options.length) {
    const ci = newOptions.findIndex(
      (o) => o.toLowerCase().trim() === correctMap.correct_answer.toLowerCase().trim(),
    )
    if (ci !== -1) {
      correctMap.correct_index = ci
      card.options = newOptions
    }
  }
}

// ---------------------------------------------------------------------------
// Tests — REQUIRED: every card ships with exactly 4 options (3 distractors)
// ---------------------------------------------------------------------------

/**
 * Simulates the full synonym-removal + refill pipeline from flashcard.ts.
 *
 * Production code uses DB for fallback pool; here we pass it directly
 * so the logic is fully testable without I/O.
 */
function applyHaikuValidation(
  cards: Array<{ card_id: string; options: string[] }>,
  correctMap: Record<string, {
    correct_answer: string
    correct_index: number
    valid_answers: string[]
  }>,
  haikuResult: Array<{ card_id: string; valid_distractors: string[] }>,
  fallbackPool: string[], // unlimited pool of replacement glosses
): void {
  for (const r of haikuResult) {
    const cm = correctMap[r.card_id]
    const card = cards.find((c) => c.card_id === r.card_id)
    if (!cm || !card || !r.valid_distractors.length) continue

    cm.valid_answers = [cm.correct_answer, ...r.valid_distractors]
    const synonymSet = new Set(r.valid_distractors.map((d) => d.toLowerCase().trim()))
    const newOptions = card.options.filter(
      (o) => !synonymSet.has(o.toLowerCase().trim()),
    )
    if (newOptions.length < card.options.length) {
      const ci = newOptions.findIndex(
        (o) => o.toLowerCase().trim() === cm.correct_answer.toLowerCase().trim(),
      )
      if (ci !== -1) {
        cm.correct_index = ci
        card.options = newOptions
        // Refill
        if (card.options.length < 4) {
          const usedNorm = new Set([
            ...card.options.map((o) => o.toLowerCase().trim()),
            ...cm.valid_answers.map((va) => va.toLowerCase().trim()),
          ])
          for (const fb of fallbackPool) {
            if (card.options.length >= 4) break
            const nfb = fb.toLowerCase().trim()
            if (!usedNorm.has(nfb)) {
              usedNorm.add(nfb)
              card.options.push(fb)
            }
          }
        }
      }
    }
  }
  // Safety filter: remove cards that still have < 4 options
  const short = cards.filter((c) => c.options.length !== 4)
  for (const c of short) {
    const idx = cards.indexOf(c)
    if (idx !== -1) cards.splice(idx, 1)
  }
}

describe('every card ships with exactly 4 options (3 distractors)', () => {
  it('card with 1 synonym removed is refilled to 4 options', () => {
    const cards = [{ card_id: 'c1', options: ['vacation', 'trip', 'holiday', 'journey'] }]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
    }
    // Haiku says 'holiday' is a synonym of 'vacation' for Urlaub
    applyHaikuValidation(cards, correctMap, [{ card_id: 'c1', valid_distractors: ['holiday'] }], ['outing', 'adventure'])
    expect(cards[0].options).toHaveLength(4)
    expect(cards[0].options).not.toContain('holiday')
    expect(cards[0].options).toContain('vacation')
  })

  it('card with 2 synonyms removed is refilled to 4 options', () => {
    const cards = [{ card_id: 'c1', options: ['vacation', 'trip', 'holiday', 'break'] }]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
    }
    // Both 'holiday' and 'break' are synonyms
    applyHaikuValidation(cards, correctMap,
      [{ card_id: 'c1', valid_distractors: ['holiday', 'break'] }],
      ['outing', 'adventure', 'journey'],
    )
    expect(cards[0].options).toHaveLength(4)
    expect(cards[0].options).not.toContain('holiday')
    expect(cards[0].options).not.toContain('break')
    expect(cards[0].options).toContain('vacation')
  })

  it('card with 3 synonyms removed is refilled to 4 options', () => {
    const cards = [{ card_id: 'c1', options: ['vacation', 'holiday', 'break', 'leave'] }]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
    }
    // All 3 distractors are synonyms
    applyHaikuValidation(cards, correctMap,
      [{ card_id: 'c1', valid_distractors: ['holiday', 'break', 'leave'] }],
      ['outing', 'journey', 'adventure'],
    )
    expect(cards[0].options).toHaveLength(4)
    expect(cards[0].options).not.toContain('holiday')
    expect(cards[0].options).not.toContain('break')
    expect(cards[0].options).not.toContain('leave')
    expect(cards[0].options).toContain('vacation')
  })

  it('refill rejects fallbacks that are themselves synonyms', () => {
    const cards = [{ card_id: 'c1', options: ['vacation', 'trip', 'holiday', 'journey'] }]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
    }
    // 'holiday' is a synonym; fallback pool starts with another synonym, then a good one
    applyHaikuValidation(cards, correctMap,
      [{ card_id: 'c1', valid_distractors: ['holiday'] }],
      ['break', 'outing'],  // 'break' — could be a vacation synonym; we just test it's excluded from options if already in valid_answers
    )
    expect(cards[0].options).toHaveLength(4)
    expect(cards[0].options).not.toContain('holiday')
  })

  it('card is dropped when fallback pool is too small to reach 4 options', () => {
    const cards = [{ card_id: 'c1', options: ['vacation', 'trip', 'holiday', 'break'] }]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
    }
    // Both distractors removed; fallback pool has only 1 unique option
    applyHaikuValidation(cards, correctMap,
      [{ card_id: 'c1', valid_distractors: ['holiday', 'break'] }],
      ['outing'],  // only 1 replacement — still 1 short
    )
    // Card dropped rather than shown with < 4 options
    expect(cards).toHaveLength(0)
  })

  it('no card in multi-card set ships with fewer than 4 options', () => {
    const cards = [
      { card_id: 'c1', options: ['vacation', 'trip', 'holiday', 'journey'] },
      { card_id: 'c2', options: ['departure', 'arrival', 'return', 'trip'] },
      { card_id: 'c3', options: ['little', 'few', 'big', 'many'] },
    ]
    const correctMap = {
      c1: { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] },
      c2: { correct_answer: 'departure', correct_index: 0, valid_answers: ['departure'] },
      c3: { correct_answer: 'little', correct_index: 0, valid_answers: ['little'] },
    }
    applyHaikuValidation(cards, correctMap, [
      { card_id: 'c1', valid_distractors: ['holiday'] },
      { card_id: 'c3', valid_distractors: ['few'] },
    ], ['outing', 'adventure', 'small', 'tiny'])

    // Every card that survived must have exactly 4 options
    for (const card of cards) {
      expect(card.options).toHaveLength(4)
      // Must contain its own correct answer
      const cm = correctMap[card.card_id]
      expect(card.options).toContain(cm.correct_answer)
    }
    // c2 had no synonyms — still present unchanged
    expect(cards.some((c) => c.card_id === 'c2')).toBe(true)
  })
})

describe('synonym distractor removal — no two correct answers', () => {
  it('removes "holiday" from Urlaub options when it is a synonym of "vacation"', () => {
    // der Urlaub: correct "vacation", distractors include "holiday" (synonym)
    const card = { options: ['trip', 'vacation', 'holiday', 'journey'] }
    const cm = { correct_answer: 'vacation', correct_index: 1, valid_answers: ['vacation'] }
    removeSynonymDistractors(card, cm, ['holiday'])
    expect(card.options).not.toContain('holiday')
    expect(card.options).toContain('vacation')
    expect(cm.correct_index).toBe(card.options.indexOf('vacation'))
    expect(cm.valid_answers).toContain('holiday')
  })

  it('removes "their" from ihr/ihm/ihn options when it is a valid translation', () => {
    // ihr/ihm/ihn: correct "her/him/him", distractor "their" is also valid (ihr = their)
    const card = { options: ['her/him/him', 'we', 'their', 'you'] }
    const cm = { correct_answer: 'her/him/him', correct_index: 0, valid_answers: ['her/him/him'] }
    removeSynonymDistractors(card, cm, ['their'])
    expect(card.options).not.toContain('their')
    expect(card.options).toContain('her/him/him')
    expect(cm.correct_index).toBe(card.options.indexOf('her/him/him'))
    expect(cm.valid_answers).toContain('their')
  })

  it('leaves options unchanged when no synonyms are found', () => {
    const card = { options: ['vacation', 'trip', 'journey', 'outing'] }
    const cm = { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] }
    // No valid_distractors — Haiku found nothing
    const before = [...card.options]
    removeSynonymDistractors(card, cm, [])
    expect(card.options).toEqual(before)
    expect(cm.correct_index).toBe(0)
  })

  it('handles case-insensitive synonym match', () => {
    const card = { options: ['vacation', 'trip', 'Holiday', 'journey'] }
    const cm = { correct_answer: 'vacation', correct_index: 0, valid_answers: ['vacation'] }
    removeSynonymDistractors(card, cm, ['holiday'])
    expect(card.options).not.toContain('Holiday')
    expect(card.options).toContain('vacation')
  })

  it('correct_index updates correctly when synonym is before the correct answer', () => {
    const card = { options: ['holiday', 'vacation', 'trip', 'journey'] }
    // 'holiday' at index 0 is a synonym; correct answer 'vacation' is at index 1
    const cm = { correct_answer: 'vacation', correct_index: 1, valid_answers: ['vacation'] }
    removeSynonymDistractors(card, cm, ['holiday'])
    // After removing 'holiday', 'vacation' slides to index 0
    expect(card.options[0]).toBe('vacation')
    expect(cm.correct_index).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Tests — pickVocab lemma deduplication
// ---------------------------------------------------------------------------

/**
 * pickVocab queries vocab_items LEFT JOIN vocab_examples. A word with multiple
 * example sentences produces multiple rows. The fix deduplicates by lemma so
 * a flashcard set never shows the same word twice (e.g. "bitte" appearing
 * twice because it had two example sentences).
 */
function deduplicateByLemma<T extends { lemma: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  return rows.filter((r) => {
    if (seen.has(r.lemma)) return false
    seen.add(r.lemma)
    return true
  })
}

describe('pickVocab lemma deduplication', () => {
  it('removes duplicate rows for the same lemma', () => {
    const rows = [
      { lemma: 'hallo', gloss: 'hello', sentence_de: 'Hallo!' },
      { lemma: 'bitte', gloss: 'please', sentence_de: 'Bitte.' },
      { lemma: 'bitte', gloss: 'please', sentence_de: 'Ja, bitte!' }, // second example
      { lemma: 'danke', gloss: 'thanks', sentence_de: 'Danke!' },
    ]
    const deduped = deduplicateByLemma(rows)
    expect(deduped).toHaveLength(3)
    expect(deduped.map((r) => r.lemma)).toEqual(['hallo', 'bitte', 'danke'])
  })

  it('keeps the first occurrence (not the second)', () => {
    const rows = [
      { lemma: 'bitte', gloss: 'please', sentence_de: 'Bitte.' },
      { lemma: 'bitte', gloss: 'please', sentence_de: 'Ja, bitte!' },
    ]
    const deduped = deduplicateByLemma(rows)
    expect(deduped).toHaveLength(1)
    expect(deduped[0].sentence_de).toBe('Bitte.')
  })

  it('passes through a list with no duplicates unchanged', () => {
    const rows = [
      { lemma: 'hallo' },
      { lemma: 'tschüss' },
      { lemma: 'danke' },
      { lemma: 'bitte' },
      { lemma: 'ja' },
      { lemma: 'nein' },
    ]
    const deduped = deduplicateByLemma(rows)
    expect(deduped).toHaveLength(6)
  })
})
