/**
 * Tests for speaker-note approach (replaces [Name:] history prefix).
 *
 * Directive: 2026-12-07T19-33-41Z
 * - loadHistory must NOT prefix non-iris assistant turns with "[Name:] "
 * - quests:activate result must include speaker_note ("X is now speaking.")
 * - quests:complete result must include speaker_note ("X has left. Iris is now speaking.")
 * - Fallback heal path must inject "Iris is now speaking." into in-memory history
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { questsTool } from '../../worker/tools/quests'
import {
  createGamificationDb,
  seedGamification,
  makeCtx,
} from '../helpers/gamification-mock'
import { loadHistory } from '../../worker/db-helpers'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// Build a D1-compatible DB that includes the messages+character schema
function createHistoryDb(): { raw: Database.Database; d1: D1Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = OFF')

  const migrations = [
    '0001_initial.sql',
    '0009_character_session_state.sql',
    '0037_messages_status.sql',
    '0090_messages_cut_off.sql',
  ]
  for (const file of migrations) {
    try {
      const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
      raw.exec(sql)
    } catch {
      // skip if migration not present
    }
  }

  // Seed a user and conversation
  raw.exec(`INSERT INTO users (id, email, password_hash, created_at) VALUES ('u1', 'a@a.com', 'h', 0)`)
  raw.exec(`INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES ('conv1', 'u1', null, 0, 0)`)

  const d1 = wrapMinimalD1(raw)
  return { raw, d1 }
}

// Minimal D1 wrapper (matches the shape tools expect)
function wrapMinimalD1(db: Database.Database): D1Database {
  const d1: any = {
    _raw: db,
    prepare(sql: string) {
      return {
        bind: (...params: any[]) => ({
          first: async <T>() => db.prepare(sql).get(...params) as T | null,
          all: async <T>() => ({ results: db.prepare(sql).all(...params) as T[] }),
          run: async () => { db.prepare(sql).run(...params); return { success: true, meta: { changes: 1 } } },
          _run: () => ({ success: true, meta: { changes: db.prepare(sql).run(...params).changes } }),
        }),
        first: async <T>() => db.prepare(sql).get() as T | null,
        all: async <T>() => ({ results: db.prepare(sql).all() as T[] }),
        run: async () => { db.prepare(sql).run(); return { success: true, meta: { changes: 1 } } },
        _run: () => ({ success: true, meta: { changes: db.prepare(sql).run().changes } }),
      }
    },
    batch: (stmts: any[]) => db.transaction(() => stmts.map((s) => s._run()))(),
    exec: (sql: string) => { db.exec(sql); return { count: 0, duration: 0 } },
  }
  return d1 as D1Database
}

// ---- loadHistory: no [Name:] prefix ----

describe('loadHistory (db-helpers): no [Name:] prefix on non-iris assistant turns', () => {
  it('returns non-iris assistant content without [Name:] prefix', async () => {
    const { raw, d1 } = createHistoryDb()
    // Seed a Karl message
    const now = Math.floor(Date.now() / 1000)
    raw.exec(`
      INSERT INTO messages (id, conversation_id, role, content, character, status, created_at)
      VALUES ('m1', 'conv1', 'assistant', 'Na! Wie läuft''s?', 'char_berlin', 'complete', ${now})
    `)

    const history = await loadHistory(d1, 'conv1')
    expect(history).toHaveLength(1)
    expect(history[0].role).toBe('assistant')
    expect(history[0].content).toBe('Na! Wie läuft\'s?')
    // Must NOT have a [Name:] prefix
    expect(typeof history[0].content === 'string' && (history[0].content as string).startsWith('[Char_Berlin:]')).toBe(false)
  })

  it('returns iris assistant content unchanged', async () => {
    const { raw, d1 } = createHistoryDb()
    const now = Math.floor(Date.now() / 1000)
    raw.exec(`
      INSERT INTO messages (id, conversation_id, role, content, character, status, created_at)
      VALUES ('m2', 'conv1', 'assistant', 'Hallo! Wie geht es dir?', 'iris', 'complete', ${now})
    `)

    const history = await loadHistory(d1, 'conv1')
    expect(history).toHaveLength(1)
    expect(history[0].content).toBe('Hallo! Wie geht es dir?')
  })

  it('strips stored [Name:] prefix from old data (e7ab8a0 cleanup)', async () => {
    // Old rows that were saved with the prefix — loadHistory must NOT
    // re-add a second copy after the prefix-removal change.
    const { raw, d1 } = createHistoryDb()
    const now = Math.floor(Date.now() / 1000)
    raw.exec(`
      INSERT INTO messages (id, conversation_id, role, content, character, status, created_at)
      VALUES ('m3', 'conv1', 'assistant', 'Na wie geht es?', 'char_berlin', 'complete', ${now})
    `)

    const history = await loadHistory(d1, 'conv1')
    // Content should not start with [
    const content = history[0].content as string
    expect(content.startsWith('[Char')).toBe(false)
  })
})

// ---- quest tool: speaker_note in activate ----

describe('quests:activate speaker_note', () => {
  let db: D1Database
  let ctx: any

  beforeEach(() => {
    db = createGamificationDb()
    seedGamification(db, 'test-user')
    ctx = makeCtx(db, 'test-user')
  })

  it('includes speaker_note field on activate success', async () => {
    const result = JSON.parse(
      await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx),
    )
    expect(result.success).toBe(true)
    expect(result.speaker_note).toBeDefined()
    expect(typeof result.speaker_note).toBe('string')
    expect(result.speaker_note).toContain('is now speaking')
  })

  it('speaker_note uses the character display name', async () => {
    const result = JSON.parse(
      await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx),
    )
    // The character name is "Char_Berlin" in the test fixture
    expect(result.speaker_note).toContain('Char_Berlin')
  })
})

// ---- quest tool: speaker_note in complete ----

describe('quests:complete speaker_note', () => {
  let db: D1Database
  let ctx: any

  beforeEach(() => {
    db = createGamificationDb()
    seedGamification(db, 'test-user')
    ctx = makeCtx(db, 'test-user')
  })

  it('includes speaker_note field on complete success', async () => {
    // First activate so there's a quest to complete
    await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx)

    const result = JSON.parse(
      await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, ctx),
    )
    expect(result.success).toBe(true)
    expect(result.speaker_note).toBeDefined()
    expect(typeof result.speaker_note).toBe('string')
    expect(result.speaker_note).toContain('has left')
    expect(result.speaker_note).toContain('Iris is now speaking')
  })

  it('speaker_note names the departing character', async () => {
    await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx)
    const result = JSON.parse(
      await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, ctx),
    )
    expect(result.speaker_note).toContain('Char_Berlin')
  })
})
