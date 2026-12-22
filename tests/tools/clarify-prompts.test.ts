/**
 * Tests for the task-naming rule in generate-quiz.ts: the generator
 * system prompt requires freeform / multiple-choice prompts to name the
 * kind of answer, and clarifyPrompts rewrites prompts that don't.
 *
 * Fixture: the live "Hundepark und Dativ" item 5, "'In dem' becomes ____
 * in one word" (expected "im"), where a learner typed "dative" because
 * nothing said a contraction was wanted. Mock Anthropic client, no real calls.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { clarifyPrompts, sanitizeHint } from '../../worker/tools/generate-quiz'
import type { QuizItemSpec } from '../../worker/tools/generate-quiz'
import Anthropic from '@anthropic-ai/sdk'

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate }
    constructor() {}
  },
}))

function makeAnthropic(): Anthropic {
  return new Anthropic({ apiKey: 'test' })
}

function mockRewrites(rewrites: { n: number; prompt: string }[]): void {
  mockCreate.mockResolvedValueOnce({
    content: [{ type: 'text', text: JSON.stringify({ rewrites }) }],
  })
}

const ambiguous: QuizItemSpec = {
  item_id: 'ff1',
  kind: 'freeform',
  prompt: "Complete the sentence: 'In dem' becomes ____ in one word.",
  expected: 'im',
  accept_close: true,
}

const clear: QuizItemSpec = {
  item_id: 'ff2',
  kind: 'freeform',
  prompt: 'Write the plural of "Hund".',
  expected: 'Hunde',
  accept_close: true,
}

const mc: QuizItemSpec = {
  item_id: 'mc1',
  kind: 'multiple-choice',
  prompt: 'Dativ?',
  options: ['dem', 'den', 'der', 'die'],
  correct_index: 0,
}

const fillBlank: QuizItemSpec = {
  item_id: 'fb1',
  kind: 'fill-blank',
  sentence: 'Ich gehe mit ___ Hund.',
  expected: 'dem',
}

beforeEach(() => mockCreate.mockReset())

describe('clarifyPrompts', () => {
  it("rewrites the 'In dem' prompt to name the contraction task, keeping the answer", async () => {
    mockRewrites([{ n: 1, prompt: "Write the contraction of 'in dem' as one word." }])
    const out = await clarifyPrompts([ambiguous, clear], makeAnthropic())
    const first = out[0] as Extract<QuizItemSpec, { kind: 'freeform' }>
    expect(first.prompt).toBe("Write the contraction of 'in dem' as one word.")
    expect(first.prompt).toMatch(/contraction/i)
    expect(first.expected).toBe('im')
    expect(first.item_id).toBe('ff1')
    expect(out[1]).toEqual(clear)
  })

  it('sends only freeform and multiple-choice prompts to the model', async () => {
    mockRewrites([])
    await clarifyPrompts([ambiguous, fillBlank, mc], makeAnthropic())
    const sent = mockCreate.mock.calls[0][0].messages[0].content as string
    expect(sent).toContain('In dem')
    expect(sent).toContain('Dativ?')
    expect(sent).not.toContain('Ich gehe mit')
  })

  it('rewrites a multiple-choice prompt too', async () => {
    mockRewrites([{ n: 2, prompt: 'Which article completes "mit ___ Hund" (dative)?' }])
    const out = await clarifyPrompts([ambiguous, mc], makeAnthropic())
    expect((out[1] as Extract<QuizItemSpec, { kind: 'multiple-choice' }>).prompt).toMatch(/Which article/)
  })

  it('skips the model call when there are no freeform or multiple-choice items', async () => {
    const out = await clarifyPrompts([fillBlank], makeAnthropic())
    expect(out).toEqual([fillBlank])
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('ignores a rewrite that gives away the expected answer', async () => {
    mockRewrites([{ n: 1, prompt: "Write 'im', the contraction of 'in dem'." }])
    const out = await clarifyPrompts([ambiguous], makeAnthropic())
    expect(out[0]).toEqual(ambiguous)
  })

  it('does not treat "im" inside another word as a leak', async () => {
    mockRewrites([{ n: 1, prompt: "Write the contraction of 'in dem' as one word (a simple, improvable form)." }])
    const out = await clarifyPrompts([ambiguous], makeAnthropic())
    expect((out[0] as Extract<QuizItemSpec, { kind: 'freeform' }>).prompt).toMatch(/^Write the contraction/)
  })

  it('leaves everything unchanged when the model passes all prompts', async () => {
    mockRewrites([])
    const out = await clarifyPrompts([clear], makeAnthropic())
    expect(out).toEqual([clear])
  })

  it('fails safe when the model call throws', async () => {
    mockCreate.mockRejectedValueOnce(new Error('API error'))
    const out = await clarifyPrompts([ambiguous], makeAnthropic())
    expect(out).toEqual([ambiguous])
  })

  it('fails safe when the model returns non-JSON', async () => {
    mockCreate.mockResolvedValueOnce({ content: [{ type: 'text', text: 'not json' }] })
    const out = await clarifyPrompts([ambiguous], makeAnthropic())
    expect(out).toEqual([ambiguous])
  })
})

describe('task-naming stays consistent with sanitizeHint', () => {
  it('a task-naming hint for a contraction is kept', () => {
    expect(sanitizeHint('the two words merge into one')).toBe('the two words merge into one')
  })
  it('a hint naming a grammar form is still stripped', () => {
    expect(sanitizeHint('past participle')).toBeUndefined()
  })
})

describe('generator system prompt', () => {
  it('carries the task-naming rule', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('worker/tools/generate-quiz.ts', 'utf8')
    expect(src).toContain('TASK-NAMING RULE')
    expect(src).toContain("Write the contraction of 'in dem' as one word")
  })
})
