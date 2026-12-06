/**
 * Tests for qualityFilter in generate-quiz.ts.
 *
 * Uses a mock Anthropic client — no real Claude calls.
 *
 * Tests:
 *   - passes all items unchanged when Haiku says none are bad
 *   - drops a fill-blank item whose expected answer contradicts the hint
 *   - drops multiple bad fill-blank items in one call
 *   - keeps non-fill-blank items even when fill-blank items are dropped
 *   - skips the Haiku call entirely when no fill-blank items have hints
 *   - returns all specs unchanged when Haiku call throws (fail-safe)
 *   - returns all specs when JSON parse fails (fail-safe)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { qualityFilter } from '../../worker/tools/generate-quiz'
import type { QuizItemSpec } from '../../worker/tools/generate-quiz'
import Anthropic from '@anthropic-ai/sdk'

// ---- Mock @anthropic-ai/sdk ----

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate }
    constructor() {}
  },
}))

// ---- Helpers ----

function makeAnthropic(): Anthropic {
  return new Anthropic({ apiKey: 'test' })
}

function mockBadResponse(bad: number[]): void {
  mockCreate.mockResolvedValueOnce({
    content: [{ type: 'text', text: JSON.stringify({ bad }) }],
  })
}

function mockThrowError(): void {
  mockCreate.mockRejectedValueOnce(new Error('API error'))
}

// ---- Fixtures ----

const fillBlankWithHint: QuizItemSpec = {
  item_id: 'fb1',
  kind: 'fill-blank',
  sentence: 'Ich ___ nach Berlin.',
  expected: 'fahre',
  hint: 'verb: to drive (1st-person singular)',
}

const fillBlankBadHint: QuizItemSpec = {
  item_id: 'fb2',
  kind: 'fill-blank',
  sentence: 'Das ___ ist rot.',
  expected: 'Apfel',
  hint: 'a color (Farbe)',   // hint says "color" but expected is "Apfel" (apple)
}

const fillBlankNoHint: QuizItemSpec = {
  item_id: 'fb3',
  kind: 'fill-blank',
  sentence: 'Die Sonne ___ jeden Tag.',
  expected: 'scheint',
  // no hint → not sent to quality filter
}

const multipleChoice: QuizItemSpec = {
  item_id: 'mc1',
  kind: 'multiple-choice',
  prompt: 'What does "Bahnhof" mean?',
  options: ['station', 'airport', 'harbor', 'church'],
  correct_index: 0,
}

const genderPick: QuizItemSpec = {
  item_id: 'gp1',
  kind: 'gender-pick',
  noun: 'Schule',
  correct_article: 'die',
}

// ---- Tests ----

beforeEach(() => {
  mockCreate.mockReset()
})

describe('qualityFilter', () => {
  it('returns specs unchanged when Haiku reports no bad items', async () => {
    mockBadResponse([])
    const specs: QuizItemSpec[] = [fillBlankWithHint, multipleChoice]
    const result = await qualityFilter(specs, makeAnthropic())
    expect(result).toHaveLength(2)
    expect(result.map((s) => s.item_id)).toEqual(['fb1', 'mc1'])
  })

  it('drops a fill-blank item when Haiku marks it bad', async () => {
    // fillBlanks with hints: [fillBlankBadHint] → index 1 (1-indexed)
    mockBadResponse([1])
    const specs: QuizItemSpec[] = [fillBlankBadHint, multipleChoice]
    const result = await qualityFilter(specs, makeAnthropic())
    // fb2 should be dropped; mc1 stays
    expect(result).toHaveLength(1)
    expect(result[0].item_id).toBe('mc1')
  })

  it('drops multiple bad fill-blank items in one call', async () => {
    // Both fill-blank items have hints; Haiku says both are bad
    mockBadResponse([1, 2])
    const specs: QuizItemSpec[] = [fillBlankWithHint, fillBlankBadHint, genderPick]
    const result = await qualityFilter(specs, makeAnthropic())
    // Both fill-blank items dropped; only gender-pick remains
    expect(result).toHaveLength(1)
    expect(result[0].item_id).toBe('gp1')
  })

  it('keeps only the passing fill-blank item when one of two is bad', async () => {
    // fillBlanks with hints: index 0=fillBlankWithHint, index 1=fillBlankBadHint
    // Haiku says item 2 (fillBlankBadHint) is bad
    mockBadResponse([2])
    const specs: QuizItemSpec[] = [fillBlankWithHint, fillBlankBadHint]
    const result = await qualityFilter(specs, makeAnthropic())
    expect(result).toHaveLength(1)
    expect(result[0].item_id).toBe('fb1')
  })

  it('skips Haiku call entirely when no fill-blank items have hints', async () => {
    // fillBlankNoHint has no hint → not passed to Haiku
    const specs: QuizItemSpec[] = [fillBlankNoHint, multipleChoice, genderPick]
    const result = await qualityFilter(specs, makeAnthropic())
    expect(mockCreate).not.toHaveBeenCalled()
    expect(result).toHaveLength(3)
  })

  it('returns all specs unchanged when Haiku call throws (fail-safe)', async () => {
    mockThrowError()
    const specs: QuizItemSpec[] = [fillBlankWithHint, multipleChoice]
    const result = await qualityFilter(specs, makeAnthropic())
    expect(result).toHaveLength(2)
    expect(result.map((s) => s.item_id)).toEqual(['fb1', 'mc1'])
  })

  it('returns all specs unchanged when JSON parse fails (fail-safe)', async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'NOT VALID JSON' }],
    })
    const specs: QuizItemSpec[] = [fillBlankWithHint, fillBlankBadHint]
    const result = await qualityFilter(specs, makeAnthropic())
    expect(result).toHaveLength(2)
  })

  it('non-fill-blank items are always preserved regardless of Haiku output', async () => {
    // Only fillBlankWithHint has a hint; Haiku marks it bad (index 1)
    mockBadResponse([1])
    const specs: QuizItemSpec[] = [fillBlankWithHint, multipleChoice, genderPick]
    const result = await qualityFilter(specs, makeAnthropic())
    // fillBlankWithHint dropped; mc1 and gp1 kept
    expect(result).toHaveLength(2)
    expect(result.map((s) => s.item_id)).toContain('mc1')
    expect(result.map((s) => s.item_id)).toContain('gp1')
  })
})
