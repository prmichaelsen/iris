/**
 * Tests for worker/word-forms.ts — validator and cache contract.
 *
 * Uses better-sqlite3 as a D1 shim.
 * Mocks @anthropic-ai/sdk so no real Claude calls are made.
 *
 * Key invariants:
 *   - validateWordForms rejects verbs with < 6 persons per tense tab
 *   - validateWordForms rejects verbs with missing tense tabs
 *   - validateWordForms rejects forms with empty or "N/A" values
 *   - getWordForms treats an invalid cached row as a miss, deletes it,
 *     and regenerates
 *   - getWordForms does not cache an invalid fresh result
 *   - getWordForms retries once if the first generation fails validation
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validateWordForms, getWordForms, type WordForms } from '../worker/word-forms'

// ---- Mock @anthropic-ai/sdk ----

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: class Anthropic {
    messages = { create: mockCreate }
    constructor() {}
  },
}))

// ---- D1 shim ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

function createWordFormsDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  const sql = readFileSync(join(MIGRATIONS_DIR, '0042_word_forms_wikt.sql'), 'utf-8')
  raw.exec(sql)
  return wrapAsD1(raw)
}

function wrapAsD1(raw: Database.Database): D1Database {
  const d1: any = {
    _raw: raw,
    prepare(sql: string) { return new D1Stmt(raw, sql) },
    batch(stmts: any[]) {
      return raw.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) { raw.exec(sql) },
  }
  return d1 as D1Database
}

class D1Stmt {
  private params: any[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: any[]) { this.params = p; return this }
  async first<T = any>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = any>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
  _run() { return this.run() }
}

// ---- Fixtures ----

function makeVerbForms(overrides?: Partial<WordForms>): WordForms {
  return {
    pos: 'verb',
    tabs: [
      {
        name: 'Present',
        rows: [
          { label: 'ich',           form: 'fahre' },
          { label: 'du',            form: '*fährst' },
          { label: 'er / sie / es', form: '*fährt' },
          { label: 'wir',           form: 'fahren' },
          { label: 'ihr',           form: 'fahrt' },
          { label: 'sie / Sie',     form: 'fahren' },
        ],
        tip: '',
      },
      {
        name: 'Simple past',
        rows: [
          { label: 'ich',           form: '*fuhr' },
          { label: 'du',            form: '*fuhrst' },
          { label: 'er / sie / es', form: '*fuhr' },
          { label: 'wir',           form: '*fuhren' },
          { label: 'ihr',           form: '*fuhrt' },
          { label: 'sie / Sie',     form: '*fuhren' },
        ],
        tip: '',
      },
      {
        name: 'Perfect',
        rows: [
          { label: 'ich',           form: '**bin** gefahren' },
          { label: 'du',            form: '**bist** gefahren' },
          { label: 'er / sie / es', form: '**ist** gefahren' },
          { label: 'wir',           form: '**sind** gefahren' },
          { label: 'ihr',           form: '**seid** gefahren' },
          { label: 'sie / Sie',     form: '**sind** gefahren' },
        ],
        tip: '',
      },
    ],
    tags: [{ text: 'verb', warn: false }],
    ...overrides,
  }
}

function makeNounForms(overrides?: Partial<WordForms>): WordForms {
  return {
    pos: 'noun',
    tabs: [
      {
        name: 'Singular',
        rows: [
          { label: 'Nominative', form: 'der Mann' },
          { label: 'Genitive',   form: '*des Mannes' },
          { label: 'Dative',     form: '*dem Mann' },
          { label: 'Accusative', form: '*den Mann' },
        ],
        tip: '',
      },
      {
        name: 'Plural',
        rows: [
          { label: 'Nominative', form: 'die Männer' },
          { label: 'Genitive',   form: 'der Männer' },
          { label: 'Dative',     form: 'den Männern' },
          { label: 'Accusative', form: 'die Männer' },
        ],
        tip: '',
      },
    ],
    tags: [{ text: 'noun', warn: false }],
    ...overrides,
  }
}

/** Build a Claude API response stub that returns the given JSON text. */
function claudeResponse(text: string) {
  return { content: [{ type: 'text', text }] }
}

// ---- validateWordForms tests ----

describe('validateWordForms', () => {
  it('accepts a complete verb', () => {
    expect(validateWordForms(makeVerbForms())).toBe(true)
  })

  it('accepts a complete noun', () => {
    expect(validateWordForms(makeNounForms())).toBe(true)
  })

  it('rejects a verb Present tab with only 3 persons (fangen bug)', () => {
    const forms = makeVerbForms()
    forms.tabs[0].rows = forms.tabs[0].rows.slice(0, 3) // only ich / du / er
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects a verb missing the Simple past tab', () => {
    const forms = makeVerbForms()
    forms.tabs = forms.tabs.filter(t => t.name !== 'Simple past')
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects a verb with an N/A form', () => {
    const forms = makeVerbForms()
    forms.tabs[0].rows[2].form = 'N/A'
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects a verb with an empty form', () => {
    const forms = makeVerbForms()
    forms.tabs[1].rows[0].form = ''
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects a noun with only 3 Singular rows', () => {
    const forms = makeNounForms()
    forms.tabs[0].rows = forms.tabs[0].rows.slice(0, 3)
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects a noun missing the Plural tab', () => {
    const forms = makeNounForms()
    forms.tabs = forms.tabs.filter(t => t.name !== 'Plural')
    expect(validateWordForms(forms)).toBe(false)
  })

  it('rejects null / undefined / non-object', () => {
    expect(validateWordForms(null as any)).toBe(false)
    expect(validateWordForms(undefined as any)).toBe(false)
    expect(validateWordForms('string' as any)).toBe(false)
  })
})

// ---- getWordForms tests ----

describe('getWordForms — cache contract', () => {
  let db: D1Database

  beforeEach(() => {
    db = createWordFormsDb()
    mockCreate.mockReset()
  })

  function rawDb(): Database.Database {
    return (db as any)._raw as Database.Database
  }

  function insertCachedRow(lemma: string, forms: unknown) {
    rawDb().prepare(
      `INSERT INTO word_forms_wikt (lemma, lang_code, pos, forms_json, source, created_at)
       VALUES (?, 'de', 'verb', ?, 'claude_generated', 0)`,
    ).run(lemma, JSON.stringify(forms))
  }

  function readCachedRow(lemma: string): string | null {
    const row = rawDb().prepare(
      `SELECT forms_json FROM word_forms_wikt WHERE lemma = ? AND lang_code = 'de'`,
    ).get(lemma) as { forms_json: string } | undefined
    return row?.forms_json ?? null
  }

  it('serves a valid cached row without calling Claude', async () => {
    const forms = makeVerbForms()
    insertCachedRow('fahren', forms)
    const result = await getWordForms(db, 'api-key', 'fahren')
    expect(result).toBeTruthy()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('treats an invalid cached row as a miss, deletes it, and regenerates', async () => {
    const badForms = makeVerbForms()
    badForms.tabs[0].rows = badForms.tabs[0].rows.slice(0, 3) // only 3 persons
    insertCachedRow('fangen', badForms)

    const goodForms = makeVerbForms()
    mockCreate.mockResolvedValueOnce(claudeResponse(JSON.stringify(goodForms)))

    const result = await getWordForms(db, 'api-key', 'fangen')
    expect(result).toBeTruthy()
    expect(mockCreate).toHaveBeenCalledOnce()
    // Old bad row should be overwritten with good data
    const cached = readCachedRow('fangen')
    expect(cached).not.toBeNull()
    expect(validateWordForms(JSON.parse(cached!))).toBe(true)
  })

  it('does not cache an invalid fresh result', async () => {
    const badForms = makeVerbForms()
    badForms.tabs[0].rows = badForms.tabs[0].rows.slice(0, 3)
    // Both attempts return bad data
    mockCreate
      .mockResolvedValueOnce(claudeResponse(JSON.stringify(badForms)))
      .mockResolvedValueOnce(claudeResponse(JSON.stringify(badForms)))

    const result = await getWordForms(db, 'api-key', 'fangen')
    expect(result).toBeNull()
    expect(readCachedRow('fangen')).toBeNull()
  })

  it('retries once when the first generation fails validation, caches on second success', async () => {
    const badForms = makeVerbForms()
    badForms.tabs[0].rows = badForms.tabs[0].rows.slice(0, 3)
    const goodForms = makeVerbForms()

    mockCreate
      .mockResolvedValueOnce(claudeResponse(JSON.stringify(badForms)))
      .mockResolvedValueOnce(claudeResponse(JSON.stringify(goodForms)))

    const result = await getWordForms(db, 'api-key', 'fahren')
    expect(result).toBeTruthy()
    expect(mockCreate).toHaveBeenCalledTimes(2)
    const cached = readCachedRow('fahren')
    expect(cached).not.toBeNull()
    expect(validateWordForms(JSON.parse(cached!))).toBe(true)
  })
})
