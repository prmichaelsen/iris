import { describe, it, expect, vi } from 'vitest'
import { __test__, isValidForms } from '../../worker/tools/conjugation'

const { generateVerbTable, fetchOrGenerateVerb, pickDefaultVerbs } = __test__

// ---- Helpers ----------------------------------------------------------------

/** Minimal Anthropic mock that returns a fixed text response. */
function mockAnthropic(responseText: string): any {
  return {
    messages: {
      create: vi.fn().mockResolvedValue({
        content: [{ type: 'text', text: responseText }],
      }),
    },
  }
}

/** Minimal D1 mock.
 *  `verbRows`: rows the verb-filter query should return when pos='verb'.
 *  `cachedForms`: optionally return a cached entry for a specific infinitive.
 *  `writeLog`: records every INSERT/UPSERT call so tests can assert no-write.
 */
function mockDb(opts: {
  verbRows?: { lemma: string }[]
  cachedForms?: { infinitive: string; forms_json: string; english: string } | null
  writeLog?: string[]
}): any {
  const { verbRows = [], cachedForms = null, writeLog = [] } = opts

  return {
    prepare: (sql: string) => ({
      bind: (..._args: any[]) => ({
        all: async () => ({
          results:
            sql.includes("v.pos = 'verb'") ? verbRows : [],
        }),
        first: async () => {
          if (cachedForms && sql.includes('conjugation_tables')) {
            const { forms_json, english } = cachedForms
            return { forms_json, english }
          }
          return null
        },
        run: async () => {
          writeLog.push(sql)
          return { success: true }
        },
      }),
    }),
  }
}

// ---- isValidForms -----------------------------------------------------------

describe('conjugation: isValidForms', () => {
  const ALL_PERSONS = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie'] as const

  const validForms = {
    ich: 'fahre',
    du: 'fährst',
    'er/sie/es': 'fährt',
    wir: 'fahren',
    ihr: 'fahrt',
    'sie/Sie': 'fahren',
  }

  it('accepts well-formed forms', () => {
    expect(isValidForms(validForms)).toBe(true)
  })

  it('rejects "N/A" forms (case-insensitive)', () => {
    for (const p of ALL_PERSONS) {
      const bad = { ...validForms, [p]: 'N/A' }
      expect(isValidForms(bad), `should reject N/A for ${p}`).toBe(false)

      const badLower = { ...validForms, [p]: 'n/a' }
      expect(isValidForms(badLower), `should reject n/a for ${p}`).toBe(false)
    }
  })

  it('rejects empty string forms', () => {
    const bad = { ...validForms, ich: '' }
    expect(isValidForms(bad)).toBe(false)
  })

  it('rejects whitespace-only forms', () => {
    const bad = { ...validForms, du: '   ' }
    expect(isValidForms(bad)).toBe(false)
  })

  it('rejects when a person is missing', () => {
    const bad: Record<string, string> = { ...validForms }
    delete bad['wir']
    expect(isValidForms(bad)).toBe(false)
  })
})

// ---- pickDefaultVerbs SQL filter --------------------------------------------

describe('conjugation: pickDefaultVerbs', () => {
  it('never returns a NULL-pos item from user vocab (vielleicht, nützlich)', async () => {
    // DB returns no verb-pos rows (simulates goethe seed where verbs have pos=NULL)
    const db = mockDb({ verbRows: [] })
    const env = { DB: db }

    const result = await pickDefaultVerbs(env, 'user-1', 3)

    // All results must come from the curated fallback — none from user vocab
    const curated = [
      'sein', 'haben', 'werden', 'können', 'müssen', 'wollen', 'sollen',
      'machen', 'sagen', 'gehen', 'kommen', 'nehmen', 'wissen', 'sehen',
      'fahren', 'sprechen', 'schreiben', 'lesen', 'essen', 'trinken',
      'wohnen', 'heißen', 'arbeiten', 'spielen', 'lernen', 'kaufen',
    ]
    expect(result).toHaveLength(3)
    for (const v of result) {
      expect(curated).toContain(v)
    }
  })

  it('returns pos=verb user vocab items when they exist', async () => {
    const db = mockDb({ verbRows: [{ lemma: 'gehen' }, { lemma: 'kommen' }, { lemma: 'fahren' }] })
    const result = await pickDefaultVerbs({ DB: db }, 'user-1', 3)
    expect(result).toEqual(['gehen', 'kommen', 'fahren'])
  })

  it('tops up from curated list when user vocab yields fewer than count', async () => {
    // User has 1 verb; request 3 — should get user verb + 2 from curated
    const db = mockDb({ verbRows: [{ lemma: 'gehen' }] })
    const result = await pickDefaultVerbs({ DB: db }, 'user-1', 3)
    expect(result).toHaveLength(3)
    expect(result[0]).toBe('gehen')
    // Remaining 2 must be from curated and not duplicate 'gehen'
    expect(result[1]).not.toBe('gehen')
    expect(result[2]).not.toBe('gehen')
  })

  it('curated top-up does not duplicate user vocab verbs', async () => {
    // 'gehen' is in both user vocab AND curated list; must appear only once
    const db = mockDb({ verbRows: [{ lemma: 'gehen' }] })
    const result = await pickDefaultVerbs({ DB: db }, 'user-1', 3)
    const count = result.filter((v) => v === 'gehen').length
    expect(count).toBe(1)
  })
})

// ---- generateVerbTable non-verb detection -----------------------------------

describe('conjugation: generateVerbTable', () => {
  it('returns not_a_verb when Haiku responds {"not_a_verb": true}', async () => {
    const anthropic = mockAnthropic('{"not_a_verb": true}')
    const result = await generateVerbTable(anthropic, 'vielleicht')
    expect(result).toBe('not_a_verb')
  })

  it('returns null for a valid verb with bad/N/A forms (parse failure)', async () => {
    const badResponse = JSON.stringify({
      english: 'not a verb gloss',
      forms: {
        ich: 'N/A', du: 'N/A', 'er/sie/es': 'N/A',
        wir: 'N/A', ihr: 'N/A', 'sie/Sie': 'N/A',
      },
    })
    const anthropic = mockAnthropic(badResponse)
    const result = await generateVerbTable(anthropic, 'nützlich')
    // N/A forms fail isValidForms → result is null (not not_a_verb, since the
    // model didn't set not_a_verb — it just returned bad forms)
    expect(result).toBeNull()
  })

  it('returns a valid table for a real verb', async () => {
    const goodResponse = JSON.stringify({
      english: 'to drive',
      forms: {
        ich: 'fahre', du: 'fährst', 'er/sie/es': 'fährt',
        wir: 'fahren', ihr: 'fahrt', 'sie/Sie': 'fahren',
      },
    })
    const anthropic = mockAnthropic(goodResponse)
    const result = await generateVerbTable(anthropic, 'fahren')
    expect(result).not.toBeNull()
    expect(result).not.toBe('not_a_verb')
    if (result && result !== 'not_a_verb') {
      expect(result.english).toBe('to drive')
      expect(result.forms.ich).toBe('fahre')
    }
  })
})

// ---- fetchOrGenerateVerb — no cache write on non-verb ----------------------

describe('conjugation: fetchOrGenerateVerb', () => {
  it('returns not_a_verb and writes nothing when generator rejects the word', async () => {
    const writeLog: string[] = []
    const db = mockDb({ cachedForms: null, writeLog })
    const anthropic = mockAnthropic('{"not_a_verb": true}')

    const result = await fetchOrGenerateVerb(db, anthropic, 'vielleicht')

    expect(result).toBe('not_a_verb')
    // No INSERT/UPSERT should have been called
    const writes = writeLog.filter(
      (sql) => sql.toLowerCase().includes('insert') || sql.toLowerCase().includes('update'),
    )
    expect(writes).toHaveLength(0)
  })

  it('caches a valid verb table on first generation', async () => {
    const writeLog: string[] = []
    const db = mockDb({ cachedForms: null, writeLog })
    const anthropic = mockAnthropic(
      JSON.stringify({
        english: 'to go',
        forms: {
          ich: 'gehe', du: 'gehst', 'er/sie/es': 'geht',
          wir: 'gehen', ihr: 'geht', 'sie/Sie': 'gehen',
        },
      }),
    )

    const result = await fetchOrGenerateVerb(db, anthropic, 'gehen')

    expect(result).not.toBeNull()
    expect(result).not.toBe('not_a_verb')
    // A cache write (INSERT … ON CONFLICT) must have fired
    const writes = writeLog.filter((sql) => sql.toLowerCase().includes('insert'))
    expect(writes.length).toBeGreaterThan(0)
  })

  it('serves valid cached forms without calling Anthropic', async () => {
    const validFormsJson = JSON.stringify({
      ich: 'gehe', du: 'gehst', 'er/sie/es': 'geht',
      wir: 'gehen', ihr: 'geht', 'sie/Sie': 'gehen',
    })
    const db = mockDb({
      cachedForms: { infinitive: 'gehen', forms_json: validFormsJson, english: 'to go' },
    })
    const anthropic = mockAnthropic('should not be called')
    const createSpy = vi.spyOn(anthropic.messages, 'create')

    const result = await fetchOrGenerateVerb(db, anthropic, 'gehen')

    expect(result).not.toBeNull()
    expect(result).not.toBe('not_a_verb')
    expect(createSpy).not.toHaveBeenCalled()
  })

  it('falls through to generator when cached forms contain N/A', async () => {
    const badJson = JSON.stringify({
      ich: 'N/A', du: 'N/A', 'er/sie/es': 'N/A',
      wir: 'N/A', ihr: 'N/A', 'sie/Sie': 'N/A',
    })
    const db = mockDb({
      cachedForms: { infinitive: 'vielleicht', forms_json: badJson, english: '' },
    })
    // Generator reports not-a-verb
    const anthropic = mockAnthropic('{"not_a_verb": true}')
    const createSpy = vi.spyOn(anthropic.messages, 'create')

    const result = await fetchOrGenerateVerb(db, anthropic, 'vielleicht')

    expect(result).toBe('not_a_verb')
    // Generator was called because cached forms were invalid
    expect(createSpy).toHaveBeenCalled()
  })
})
