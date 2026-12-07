/**
 * Tests for word-lookup.ts — specifically regenStaleWordDefinition.
 *
 * Uses better-sqlite3 as a D1 shim (same pattern as tests/billing/ledger.test.ts).
 * Mocks @anthropic-ai/sdk so no real Claude calls are made.
 *
 * Tests:
 *   - regenStaleWordDefinition updates the cache when Claude returns a second example
 *   - regenStaleWordDefinition stores '' sentinel when Claude returns no second example
 *   - regenStaleWordDefinition is a no-op when no API key is provided
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { regenStaleWordDefinition } from '../worker/word-lookup'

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

function createWordDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0013_word_definitions.sql',
    '0044_word_definitions_examples2.sql',
    '0054_word_defs_display_lemma.sql',
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  return wrapAsD1(raw)
}

function wrapAsD1(db: Database.Database): D1Database {
  const d1: any = {
    _raw: db,
    prepare(sql: string) {
      return new D1Stmt(db, sql)
    },
    batch(stmts: any[]) {
      return db.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) {
      db.exec(sql)
    },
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

// ---- Tests ----

let db: D1Database

beforeEach(() => {
  db = createWordDb()
  mockCreate.mockReset()
})

// Seed a stale entry (example_de_2 IS NULL = old shape)
function seedStaleEntry(d1: D1Database) {
  const raw = (d1 as any)._raw as Database.Database
  raw.prepare(
    `INSERT INTO word_definitions
       (lemma, target_lang_code, article, gloss, cefr_level,
        example_de, example_en, example_de_2, example_en_2, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('fahren', 'de', null, 'to drive', 'A2',
        'Ich fahre nach Berlin.', 'I drive to Berlin.',
        null, null, 'claude', 1_000_000)
}

describe('regenStaleWordDefinition', () => {
  it('updates example_de_2 when Claude returns a second example', async () => {
    seedStaleEntry(db)

    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          lemma: 'fahren',
          article: null,
          gloss: 'to drive',
          cefr_level: 'A2',
          example_de: 'Ich fahre nach Berlin.',
          example_en: 'I drive to Berlin.',
          example_de_2: 'Wir fahren jeden Tag zur Arbeit.',
          example_en_2: 'We drive to work every day.',
        }),
      }],
    })

    await regenStaleWordDefinition(db, 'mock-api-key', 'fahren', 'de')

    const row = await db.prepare(
      `SELECT example_de_2, example_en_2 FROM word_definitions WHERE lemma = ? AND target_lang_code = ?`,
    ).bind('fahren', 'de').first<{ example_de_2: string | null; example_en_2: string | null }>()

    expect(row?.example_de_2).toBe('Wir fahren jeden Tag zur Arbeit.')
    expect(row?.example_en_2).toBe('We drive to work every day.')
  })

  it('stores empty-string sentinel when Claude returns no second example', async () => {
    seedStaleEntry(db)

    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          lemma: 'fahren',
          article: null,
          gloss: 'to drive',
          cefr_level: 'A2',
          example_de: 'Ich fahre nach Berlin.',
          example_en: 'I drive to Berlin.',
          example_de_2: null,
          example_en_2: null,
        }),
      }],
    })

    await regenStaleWordDefinition(db, 'mock-api-key', 'fahren', 'de')

    const row = await db.prepare(
      `SELECT example_de_2, example_en_2 FROM word_definitions WHERE lemma = ? AND target_lang_code = ?`,
    ).bind('fahren', 'de').first<{ example_de_2: string | null; example_en_2: string | null }>()

    // '' sentinel — not NULL, so the lazy-regen branch won't fire again
    expect(row?.example_de_2).toBe('')
    expect(row?.example_en_2).toBe('')
  })

  it('is a no-op when no API key is provided', async () => {
    seedStaleEntry(db)

    await regenStaleWordDefinition(db, undefined, 'fahren', 'de')

    // DB entry unchanged (still NULL)
    const row = await db.prepare(
      `SELECT example_de_2 FROM word_definitions WHERE lemma = ? AND target_lang_code = ?`,
    ).bind('fahren', 'de').first<{ example_de_2: string | null }>()
    expect(row?.example_de_2).toBeNull()
    expect(mockCreate).not.toHaveBeenCalled()
  })
})
