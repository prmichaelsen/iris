import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startGrammarLessonTool } from '../../worker/tools/grammar-lesson'
import { __test__ } from '../../worker/tools/grammar-lesson'

const { TOPIC_SLUGS, DRILL_GUIDANCE, COMPLETION_THRESHOLD } = __test__

// ---- Tool descriptor -------------------------------------------------------

describe('start_grammar_lesson: tool descriptor', () => {
  const { tool } = startGrammarLessonTool

  it('has the correct tool name', () => {
    expect(tool.name).toBe('start_grammar_lesson')
  })

  it('requires topic_slug', () => {
    expect(tool.input_schema.required).toContain('topic_slug')
  })

  it('topic_slug enum contains all 10 A1 slugs', () => {
    const enumValues = (tool.input_schema.properties as Record<string, { enum?: string[] }>)
      .topic_slug.enum ?? []
    const expected = [
      'praesens-regular',
      'praesens-sein-haben',
      'gender-articles-nom',
      'v2-word-order',
      'accusative',
      'negation',
      'modal-verbs',
      'separable-verbs',
      'dative-prepositions',
      'perfekt',
    ]
    for (const slug of expected) {
      expect(enumValues).toContain(slug)
    }
    expect(enumValues).toHaveLength(10)
  })

  it('action enum has start and complete', () => {
    const enumValues = (tool.input_schema.properties as Record<string, { enum?: string[] }>)
      .action.enum ?? []
    expect(enumValues).toContain('start')
    expect(enumValues).toContain('complete')
  })
})

// ---- TOPIC_SLUGS + DRILL_GUIDANCE ------------------------------------------

describe('start_grammar_lesson: TOPIC_SLUGS coverage', () => {
  it('has exactly 10 slugs', () => {
    expect(TOPIC_SLUGS).toHaveLength(10)
  })

  it('covers all expected A1 grammar topics', () => {
    const expected = [
      'praesens-regular',
      'praesens-sein-haben',
      'gender-articles-nom',
      'v2-word-order',
      'accusative',
      'negation',
      'modal-verbs',
      'separable-verbs',
      'dative-prepositions',
      'perfekt',
    ] as const
    for (const slug of expected) {
      expect(TOPIC_SLUGS as readonly string[]).toContain(slug)
    }
  })

  it('every slug has a DRILL_GUIDANCE entry', () => {
    for (const slug of TOPIC_SLUGS) {
      expect(DRILL_GUIDANCE).toHaveProperty(slug)
      expect(DRILL_GUIDANCE[slug]).toBeTruthy()
    }
  })
})

describe('start_grammar_lesson: DRILL_GUIDANCE drill types', () => {
  // D1 — conjugation fill-in topics
  const fillInTopics = ['praesens-regular', 'praesens-sein-haben', 'modal-verbs', 'perfekt'] as const
  for (const slug of fillInTopics) {
    it(`${slug} guidance references fill-in-the-blank (D1)`, () => {
      expect(DRILL_GUIDANCE[slug].toLowerCase()).toContain('fill-in')
    })
  }

  // D2 — article/case pick topics
  const articlePickTopics = ['gender-articles-nom', 'accusative', 'dative-prepositions'] as const
  for (const slug of articlePickTopics) {
    it(`${slug} guidance references article/case pick (D2)`, () => {
      const text = DRILL_GUIDANCE[slug].toLowerCase()
      expect(text.includes('picks') || text.includes('correct article') || text.includes('correct dative')).toBe(true)
    })
  }

  // D3 — sentence word order topics
  const wordOrderTopics = ['v2-word-order', 'separable-verbs'] as const
  for (const slug of wordOrderTopics) {
    it(`${slug} guidance references word order (D3)`, () => {
      const text = DRILL_GUIDANCE[slug].toLowerCase()
      expect(text.includes('multiple-choice') || text.includes('word order')).toBe(true)
    })
  }

  // D2-N — negation
  it('negation guidance covers nicht/kein/keine/keinen (D2-N)', () => {
    const text = DRILL_GUIDANCE['negation']
    expect(text).toContain('nicht')
    expect(text).toContain('kein')
    expect(text).toContain('keine')
    expect(text).toContain('keinen')
  })
})

describe('start_grammar_lesson: completion threshold', () => {
  it('is 0.6 (60%)', () => {
    expect(COMPLETION_THRESHOLD).toBe(0.6)
  })
})

// ---- Migration 0082 content ------------------------------------------------

const MIGRATION_SQL = readFileSync(
  join(import.meta.dirname, '../../migrations/0082_grammar_lessons_a1.sql'),
  'utf8',
)

/** Extract all pre-authored drills_json arrays from the migration SQL. */
function extractDrillsJson(sql: string): Array<Array<Record<string, unknown>>> {
  const results: Array<Array<Record<string, unknown>>> = []
  // The drills_json column is a JSON literal embedded in the INSERT values.
  // Each is a JSON array of drill items. Match `'[{...}]'` patterns.
  const regex = /'\[(\{.+?\}(?:,\{.+?\})*)\]'/g
  let m: RegExpExecArray | null
  while ((m = regex.exec(sql)) !== null) {
    try {
      const parsed = JSON.parse(`[${m[1]}]`) as Array<Record<string, unknown>>
      // Only keep arrays that look like drill items (have item_id).
      if (Array.isArray(parsed) && parsed.length > 0 && 'item_id' in parsed[0]) {
        results.push(parsed)
      }
    } catch {
      // skip malformed JSON fragments
    }
  }
  return results
}

describe('migration 0082: grammar_topics seed', () => {
  const EXPECTED_SLUGS = [
    'praesens-regular',
    'praesens-sein-haben',
    'gender-articles-nom',
    'v2-word-order',
    'accusative',
    'negation',
    'modal-verbs',
    'separable-verbs',
    'dative-prepositions',
    'perfekt',
  ]

  it('inserts all 10 expected topic slugs', () => {
    for (const slug of EXPECTED_SLUGS) {
      expect(MIGRATION_SQL).toContain(`'${slug}'`)
    }
  })

  it('all 10 topics are inserted with is_published = 1', () => {
    // Each grammar_topics INSERT row ends with ", 1, unixepoch()" where the
    // second-to-last column is is_published.
    const rows = MIGRATION_SQL.match(/\('gt_[^']+',\s*'[^']+',\s*'[^']+',\s*'A1',\s*\d+,\s*(\d),/g) ?? []
    expect(rows).toHaveLength(10)
    for (const row of rows) {
      // is_published is the 6th positional column; check it is 1
      const match = row.match(/,\s*(\d),\s*$/)
      if (match) {
        expect(match[1]).toBe('1')
      }
    }
  })

  it('grammar_topics table is created in the migration', () => {
    expect(MIGRATION_SQL).toContain('CREATE TABLE IF NOT EXISTS grammar_topics')
  })

  it('grammar_lessons table is created in the migration', () => {
    expect(MIGRATION_SQL).toContain('CREATE TABLE IF NOT EXISTS grammar_lessons')
  })

  it('grammar_progress table is created in the migration', () => {
    expect(MIGRATION_SQL).toContain('CREATE TABLE IF NOT EXISTS grammar_progress')
  })
})

describe('migration 0082: drills_json answer keys', () => {
  const drills = extractDrillsJson(MIGRATION_SQL)

  it('extracts 10 drill sets (one per topic)', () => {
    expect(drills).toHaveLength(10)
  })

  it('each drill set has exactly 5 items', () => {
    for (const set of drills) {
      expect(set).toHaveLength(5)
    }
  })

  it('multiple-choice items have correct_index within options bounds', () => {
    for (const set of drills) {
      for (const item of set) {
        if (item.kind === 'multiple-choice') {
          const opts = item.options as unknown[]
          const idx = item.correct_index as number
          expect(idx).toBeGreaterThanOrEqual(0)
          expect(idx).toBeLessThan(opts.length)
        }
      }
    }
  })

  it('fill-blank items have non-empty expected answers', () => {
    for (const set of drills) {
      for (const item of set) {
        if (item.kind === 'fill-blank') {
          expect(typeof item.expected).toBe('string')
          expect((item.expected as string).trim()).not.toBe('')
        }
      }
    }
  })

  it('every drill item has a unique item_id within its set', () => {
    for (const set of drills) {
      const ids = set.map((item) => item.item_id as string)
      const unique = new Set(ids)
      expect(unique.size).toBe(ids.length)
    }
  })
})

// ---------------------------------------------------------------------------
// Grammar path system-prompt block (V2 feedback 2026-12-15): Iris must know
// the grammar path and the learner's status so it offers the lesson the
// first time a rule comes up, and refers back to it once taken.
// ---------------------------------------------------------------------------
import { formatGrammarLessonsBlock } from '../../worker/tools/grammar-lesson'

describe('formatGrammarLessonsBlock', () => {
  const rows = [
    { slug: 'v2-word-order', title_en: 'V2 Word Order and Questions', sort_order: 4, status: null },
    { slug: 'praesens-regular', title_en: 'Present Tense', sort_order: 1, status: 'completed' },
    { slug: 'accusative', title_en: 'Accusative', sort_order: 5, status: 'in_progress' },
  ]

  it('returns empty string when there are no topics', () => {
    expect(formatGrammarLessonsBlock([])).toBe('')
  })

  it('lists topics in sort order with learner status', () => {
    const block = formatGrammarLessonsBlock(rows)
    const i1 = block.indexOf('1. praesens-regular')
    const i4 = block.indexOf('4. v2-word-order')
    const i5 = block.indexOf('5. accusative')
    expect(i1).toBeGreaterThan(-1)
    expect(i1).toBeLessThan(i4)
    expect(i4).toBeLessThan(i5)
    expect(block).toContain('praesens-regular — Present Tense — done')
    expect(block).toContain('v2-word-order — V2 Word Order and Questions — not yet taken')
    expect(block).toContain('accusative — Accusative — started')
  })

  it('tells Iris to offer an untaken lesson and refer back to a taken one', () => {
    const block = formatGrammarLessonsBlock(rows)
    expect(block).toContain('start_grammar_lesson')
    expect(block).toMatch(/offer the lesson once/i)
    expect(block).toMatch(/refer back to it/i)
  })
})

describe('DRILL_GUIDANCE v2-word-order', () => {
  it('covers fronted time phrase, fronted object, W-question and yes/no question', () => {
    const g = __test__.DRILL_GUIDANCE['v2-word-order']
    expect(g).toMatch(/time phrase/)
    expect(g).toMatch(/starts with an object/)
    expect(g).toMatch(/W-question/)
    expect(g).toMatch(/yes\/no question/)
  })

  it('forbids a correct subject-first sentence as a wrong option', () => {
    // Live 2026-12-16: generated item offered "Ich gehe heute ins Kino." as
    // wrong next to "Heute gehe ich ins Kino." (both correct).
    expect(__test__.DRILL_GUIDANCE['v2-word-order']).toMatch(/Never offer a subject-first statement/)
  })
})
