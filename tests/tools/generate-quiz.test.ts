import { describe, it, expect } from 'vitest'
import { __test__ } from '../../worker/tools/generate-quiz'
import type {
  GeneratedQuizItemAnswer,
} from '../../shared/types/widgets'

const { parseItem, validateOne, gradeItems, normalizeGerman, matchesFreeform, sanitizeHint } = __test__

describe('generate_quiz: parseItem', () => {
  it('accepts a well-formed multiple-choice item', () => {
    const out = parseItem({
      kind: 'multiple-choice',
      prompt: 'What does "Abfahrt" mean?',
      options: ['departure', 'arrival', 'platform', 'delay'],
      correct_index: 0,
      explanation: 'Abfahrt = departure (from ab- + fahren).',
    })
    expect(out).toBeTruthy()
    expect(out!.kind).toBe('multiple-choice')
    if (out!.kind === 'multiple-choice') {
      expect(out!.options).toHaveLength(4)
      expect(out!.correct_index).toBe(0)
    }
  })

  it('rejects multiple-choice with out-of-range correct_index', () => {
    expect(
      parseItem({
        kind: 'multiple-choice',
        prompt: 'x',
        options: ['a', 'b'],
        correct_index: 5,
      }),
    ).toBeNull()
  })

  it('rejects multiple-choice with too few options', () => {
    expect(
      parseItem({
        kind: 'multiple-choice',
        prompt: 'x',
        options: ['only one'],
        correct_index: 0,
      }),
    ).toBeNull()
  })

  it('accepts a fill-blank item with ___', () => {
    const out = parseItem({
      kind: 'fill-blank',
      sentence: 'Ich fahre ___ Berlin.',
      expected: 'nach',
    })
    expect(out?.kind).toBe('fill-blank')
  })

  it('rejects a fill-blank item missing the blank marker', () => {
    expect(
      parseItem({
        kind: 'fill-blank',
        sentence: 'Ich fahre nach Berlin.',
        expected: 'nach',
      }),
    ).toBeNull()
  })

  it('normalises 5-underscore blank to ___ so the client split works', () => {
    const out = parseItem({
      kind: 'fill-blank',
      sentence: 'Er möchte das Haus _____ verkaufen.',
      expected: 'kaufen',
    })
    expect(out?.kind).toBe('fill-blank')
    if (out?.kind === 'fill-blank') {
      // After normalisation the sentence must contain exactly '___', no more.
      expect(out.sentence).toBe('Er möchte das Haus ___ verkaufen.')
      // Split must produce exactly two parts (no stray text after the gap).
      const parts = out.sentence.split('___')
      expect(parts).toHaveLength(2)
      expect(parts[1].trim()).not.toMatch(/^_+/)
    }
  })

  it('normalises 4-underscore blank to ___ (parseItem)', () => {
    // 4 underscores → normalised to ___ → parseItem accepts it
    const single = parseItem({
      kind: 'fill-blank',
      sentence: 'Ich ____ Hunger.',
      expected: 'habe',
    })
    expect(single?.kind).toBe('fill-blank')
    if (single?.kind === 'fill-blank') {
      expect(single.sentence).toBe('Ich ___ Hunger.')
    }
  })

  it('two-blank sentence is rejected by validateOne even after normalisation', async () => {
    // After normalisation, two separate blanks each become ___ → blankCount=2 → rejected
    const parsed = parseItem({
      kind: 'fill-blank',
      sentence: '___ möchte ___ kaufen.',
      expected: 'Ich',
    })
    // parseItem accepts it (just checks presence of ___)
    expect(parsed).not.toBeNull()
    // but validateOne rejects the two-blank item
    const valid = await validateOne(parsed!, null as any, 'de')
    expect(valid).toBe(false)
  })

  it('accepts gender-pick with valid article', () => {
    const out = parseItem({
      kind: 'gender-pick',
      noun: 'Schule',
      correct_article: 'die',
      target_lemma: 'schule',
    })
    expect(out?.kind).toBe('gender-pick')
  })

  it('rejects gender-pick with case-marked article (use fill-blank instead)', () => {
    expect(
      parseItem({
        kind: 'gender-pick',
        noun: 'Mann',
        correct_article: 'den',
      }),
    ).toBeNull()
  })

  it('accepts freeform with prompt and expected', () => {
    const out = parseItem({
      kind: 'freeform',
      prompt: 'How do you say "thank you" in German?',
      expected: 'danke',
    })
    expect(out?.kind).toBe('freeform')
  })

  it('rejects unknown kinds', () => {
    expect(parseItem({ kind: 'voice-record', prompt: 'x' })).toBeNull()
  })

  it('rejects non-objects', () => {
    expect(parseItem(null)).toBeNull()
    expect(parseItem('a string')).toBeNull()
    expect(parseItem(42)).toBeNull()
  })
})

describe('generate_quiz: normalizeGerman', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalizeGerman('Hallo!')).toBe('hallo')
  })

  it('expands umlauts', () => {
    expect(normalizeGerman('schön')).toBe(normalizeGerman('schoen'))
    expect(normalizeGerman('Größe')).toBe(normalizeGerman('groesse'))
  })

  it('replaces ß with ss', () => {
    expect(normalizeGerman('Straße')).toBe(normalizeGerman('strasse'))
  })
})

describe('generate_quiz: matchesFreeform', () => {
  it('exact match', () => {
    expect(matchesFreeform('danke', 'danke', true)).toBe(true)
  })

  it('umlaut-equivalent match', () => {
    expect(matchesFreeform('schoen', 'schön', true)).toBe(true)
  })

  it('substring match when accept_close', () => {
    expect(matchesFreeform('to go', 'go', true)).toBe(true)
    expect(matchesFreeform('go', 'to go', true)).toBe(true)
  })

  it('rejects mismatch', () => {
    expect(matchesFreeform('hallo', 'danke', true)).toBe(false)
  })

  it('rejects empty', () => {
    expect(matchesFreeform('', 'danke', true)).toBe(false)
  })

  it('strict mode rejects substring', () => {
    expect(matchesFreeform('to go', 'go', false)).toBe(false)
  })
})

describe('generate_quiz: gradeItems', () => {
  it('grades multiple-choice correctly', () => {
    const specs = [
      {
        item_id: 'a',
        kind: 'multiple-choice' as const,
        prompt: 'q',
        options: ['x', 'y', 'z'],
        correct_index: 1,
      },
    ]
    const answers: GeneratedQuizItemAnswer[] = [
      { item_id: 'a', kind: 'multiple-choice', selected_index: 1 },
    ]
    const results = gradeItems(specs, answers)
    expect(results[0].correct).toBe(true)
  })

  it('marks unanswered multiple-choice as incorrect', () => {
    const specs = [
      {
        item_id: 'a',
        kind: 'multiple-choice' as const,
        prompt: 'q',
        options: ['x', 'y'],
        correct_index: 0,
      },
    ]
    const results = gradeItems(specs, [])
    expect(results[0].correct).toBe(false)
    if (results[0].kind === 'multiple-choice') {
      expect(results[0].selected_index).toBe(-1)
    }
  })

  it('grades fill-blank with umlaut tolerance', () => {
    const specs = [
      {
        item_id: 'b',
        kind: 'fill-blank' as const,
        sentence: 'Wie ___ es dir?',
        expected: 'geht',
      },
    ]
    const results = gradeItems(specs, [
      { item_id: 'b', kind: 'fill-blank', typed_answer: 'GEHT' },
    ])
    expect(results[0].correct).toBe(true)
  })

  it('grades gender-pick by article match', () => {
    const specs = [
      {
        item_id: 'c',
        kind: 'gender-pick' as const,
        noun: 'Schule',
        correct_article: 'die' as const,
      },
    ]
    const results = gradeItems(specs, [
      { item_id: 'c', kind: 'gender-pick', selected_article: 'die' },
    ])
    expect(results[0].correct).toBe(true)
  })

  it('handles mismatched answer types gracefully', () => {
    // Answer kind doesn't match spec kind — should still be graded as wrong.
    const specs = [
      {
        item_id: 'd',
        kind: 'gender-pick' as const,
        noun: 'Mann',
        correct_article: 'der' as const,
      },
    ]
    const results = gradeItems(specs, [
      { item_id: 'd', kind: 'multiple-choice', selected_index: 0 } as GeneratedQuizItemAnswer,
    ])
    expect(results[0].correct).toBe(false)
  })

  it('grades freeform with accept_close on by default', () => {
    const specs = [
      {
        item_id: 'e',
        kind: 'freeform' as const,
        prompt: 'q',
        expected: 'gehen',
      },
    ]
    const results = gradeItems(specs, [
      { item_id: 'e', kind: 'freeform', typed_answer: 'to go gehen' },
    ])
    expect(results[0].correct).toBe(true) // substring match
  })

  it('preserves original prompts/answers in results for display', () => {
    const specs = [
      {
        item_id: 'f',
        kind: 'fill-blank' as const,
        sentence: 'Ich heiße ___.',
        expected: 'Anna',
      },
    ]
    const results = gradeItems(specs, [
      { item_id: 'f', kind: 'fill-blank', typed_answer: 'Maria' },
    ])
    expect(results[0].kind).toBe('fill-blank')
    if (results[0].kind === 'fill-blank') {
      expect(results[0].expected).toBe('Anna')
      expect(results[0].typed_answer).toBe('Maria')
      expect(results[0].correct).toBe(false)
    }
  })
})

describe('generate_quiz: base_word removed', () => {
  it('parseItem never returns base_word on a fill-blank item', () => {
    const out = parseItem({
      kind: 'fill-blank',
      sentence: 'Aura Bella ___ den Ball zurück.',
      expected: 'bringt',
      translation: 'Aura Bella brings the ball back.',
      base_word: 'bringen',  // LLM might still send it; must be dropped
    })
    expect(out?.kind).toBe('fill-blank')
    if (out?.kind === 'fill-blank') {
      expect((out as Record<string, unknown>)['base_word']).toBeUndefined()
    }
  })
})

describe('generate_quiz: sanitizeHint', () => {
  it('strips a "present tense of X" hint', () => {
    expect(sanitizeHint('present tense of bringen')).toBeUndefined()
  })

  it('strips a "past tense of X" hint', () => {
    expect(sanitizeHint('past tense of fahren')).toBeUndefined()
  })

  it('strips an "infinitive: X" hint', () => {
    expect(sanitizeHint('infinitive: haben')).toBeUndefined()
  })

  it('strips a "past participle of X" hint', () => {
    expect(sanitizeHint('past participle of gehen')).toBeUndefined()
  })

  it('strips a hint containing "conjugate"', () => {
    expect(sanitizeHint('conjugate the verb gehen')).toBeUndefined()
  })

  it('passes a contextual non-grammar hint through', () => {
    expect(sanitizeHint('a preposition used with motion verbs')).toBe('a preposition used with motion verbs')
  })

  it('passes a simple vocabulary hint through', () => {
    expect(sanitizeHint('the dog is happy')).toBe('the dog is happy')
  })
})

describe('generate_quiz: grammar-form hint stripped at parseItem', () => {
  it('strips a tense hint from fill-blank via parseItem', () => {
    const out = parseItem({
      kind: 'fill-blank',
      sentence: 'Er ___ das Buch.',
      expected: 'liest',
      hint: 'present tense of lesen',
      translation: 'He reads the book.',
    })
    expect(out?.kind).toBe('fill-blank')
    if (out?.kind === 'fill-blank') {
      expect(out.hint).toBeUndefined()
    }
  })

  it('keeps a valid contextual hint', () => {
    const out = parseItem({
      kind: 'fill-blank',
      sentence: 'Das Kind geht ___ Schule.',
      expected: 'zur',
      hint: 'motion toward a place',
      translation: 'The child goes to school.',
    })
    expect(out?.kind).toBe('fill-blank')
    if (out?.kind === 'fill-blank') {
      expect(out.hint).toBe('motion toward a place')
    }
  })
})
