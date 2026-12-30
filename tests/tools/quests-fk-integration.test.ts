/**
 * FK integration test for the quests activate path.
 *
 * Purpose: catch FOREIGN KEY constraint failures before they reach production.
 * Root cause of 2026-12-03 regression: gamification-mock.ts had
 * `PRAGMA foreign_keys = OFF`, so FK violations were silently swallowed in
 * unit tests. This test applies ALL migrations with FK enforcement ON.
 *
 * Run with: pnpm test tests/tools/quests-fk-integration.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { questsTool } from '../../worker/tools/quests'
import type { ToolContext } from '../../worker/tools/shared'
import { ensureUserProgress } from '../../worker/tools/shared'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// Migrations that contain large seed INSERTs unsuitable for unit test DBs.
// 0004 seeds the full Goethe word list (~6 000 rows) and 0018/0019 backfill
// credits for existing users — both are safe to skip for schema tests.
const SKIP_MIGRATIONS = new Set([
  '0004_seed_goethe.sql',
  '0018_welcome_credits.sql',
  '0019_welcome_credits_1000.sql',
  '0023_backfill_user_progress.sql', // inserts from existing users — empty DB, no-op
  // 0050 seeds lesson_vocab rows via INSERT OR IGNORE, but SQLite does not suppress
  // FK failures with INSERT OR IGNORE (only UNIQUE/NOT NULL/CHECK conflicts are
  // suppressed). lesson_vocab.vocab_item_id FKs reference vocab_items which are
  // only seeded by 0004 (skipped above). Skip 0050 for the same reason as 0004.
  '0050_goethe_a1_chapters.sql',
  // 0072 seeds lesson_vocab for A1, A2 and B1 the same way; skip it too.
  '0072_goethe_v3_chapters.sql',
])

/** Build a better-sqlite3 DB with ALL migrations applied and FK enforcement ON. */
function createFullSchemaDb(): Database.Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  for (const file of files) {
    if (SKIP_MIGRATIONS.has(file)) continue
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    try {
      db.exec(sql)
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`)
    }
    // Seed core reference data after the gamification schema is created.
    // The regions table is populated at runtime (not via migrations), but
    // migration 0041_jule_character.sql inserts a character with
    // region_id = 'region_berlin'. This seed satisfies that FK so the test
    // DB mirrors a real database that has had users interact with it.
    // Uses INSERT OR IGNORE so seedProductionGameData (called in beforeEach)
    // can re-insert all regions without hitting a UNIQUE conflict.
    if (file === '0008_initial_gamification.sql') {
      db.exec(
        `INSERT OR IGNORE INTO regions
           (id, name_de, name_en, order_index, description_de, description_en,
            voice_unlock, point_cost, is_bonus, unlock_requirements)
         VALUES
           ('region_berlin', 'Berlin', 'Berlin', 0,
            'Berliner Alltag und Kultur', 'Berlin everyday life and culture',
            'voice_region_berlin', 0, 0, NULL)`,
      )
    }
  }

  return db
}

/** Wrap a better-sqlite3 instance in a minimal D1-compatible interface. */
function wrapD1(db: Database.Database): D1Database {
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
      return { count: 0, duration: 0 }
    },
  }
  return d1 as D1Database
}

class D1Stmt {
  private db: Database.Database
  private sql: string
  private params: any[] = []
  constructor(db: Database.Database, sql: string) {
    this.db = db
    this.sql = sql
  }
  bind(...p: any[]) { this.params = p; return this }
  async first<T = any>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as any
    if (!row) return null
    return col ? row[col] : row
  }
  async all<T = any>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
  _run() { return this.run() }
}

/** Seed regions, characters, and the Karl quest — matching production seed data. */
function seedProductionGameData(db: Database.Database) {
  // Regions (8 total — Berlin first, order_index 0)
  const regions = [
    { id: 'region_berlin',       name_de: 'Berlin',           name_en: 'Berlin',           order: 0, cost: 0,   bonus: 0 },
    { id: 'region_bavaria',      name_de: 'Bayern',           name_en: 'Bavaria',          order: 1, cost: 50,  bonus: 0 },
    { id: 'region_hamburg',      name_de: 'Hamburg',          name_en: 'Hamburg',          order: 2, cost: 50,  bonus: 0 },
    { id: 'region_rhine_valley', name_de: 'Rheintal',         name_en: 'Rhine Valley',     order: 3, cost: 50,  bonus: 0 },
    { id: 'region_black_forest', name_de: 'Schwarzwald',      name_en: 'Black Forest',     order: 4, cost: 50,  bonus: 0 },
    { id: 'region_saxony',       name_de: 'Sachsen',          name_en: 'Saxony',           order: 5, cost: 50,  bonus: 0 },
    { id: 'region_austria',      name_de: 'Österreich',       name_en: 'Austria',          order: 6, cost: 100, bonus: 1 },
    { id: 'region_switzerland',  name_de: 'Schweiz',          name_en: 'Switzerland',      order: 7, cost: 100, bonus: 1 },
  ]
  const rStmt = db.prepare(`
    INSERT OR IGNORE INTO regions (id, name_de, name_en, order_index, description_de, description_en, voice_unlock, point_cost, is_bonus)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const r of regions) {
    rStmt.run(r.id, r.name_de, r.name_en, r.order, `Beschreibung ${r.name_de}`, `Description ${r.name_en}`, `voice_${r.id}`, r.cost, r.bonus)
  }

  // Characters — only the ones used in this test (Karl), but add one per
  // region so the gamification mock structure is complete.
  const chars = [
    { id: 'char_karl_baker', name: 'Karl der Bäcker', age: 52, region_id: 'region_berlin',
      personality: 'Impatient Berlin baker who demands fast orders.', specialty: 'ordering vocabulary, numbers, food names',
      weights: JSON.stringify({ vocabulary: 0.4, grammar: 0.3, cultural_awareness: 0.3 }) },
    { id: 'char_mila',       name: 'Mila',            age: 28, region_id: 'region_berlin',
      personality: 'Berlin street artist.', specialty: 'art, culture',
      weights: JSON.stringify({ vocabulary: 0.3, grammar: 0.3, cultural_awareness: 0.4 }) },
  ]
  const cStmt = db.prepare(`
    INSERT INTO characters (id, name, age, region_id, personality_description, specialty, grading_weights)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  for (const c of chars) {
    cStmt.run(c.id, c.name, c.age, c.region_id, c.personality, c.specialty, c.weights)
  }

  // Quests — seed the Karl narrative quest that failed on live
  db.prepare(`
    INSERT INTO quests (id, name_de, name_en, description_de, description_en, category, tier_thresholds, points_reward, is_repeatable, is_hidden, character_id)
    VALUES ('erste_bestellung', 'Erste Bestellung', 'First Order',
            'Karl fordert dich auf, schnell zu bestellen.', 'Karl challenges you to order fast.',
            'achievement', '[1]', 50, 0, 0, 'char_karl_baker')
  `).run()
}

// ---- tests ----------------------------------------------------------------

describe('quests activate — FK integration (foreign_keys = ON)', () => {
  let raw: Database.Database
  let d1: D1Database
  let ctx: ToolContext

  const TEST_USER = 'fk-test-user-001'

  beforeEach(() => {
    raw = createFullSchemaDb()
    d1  = wrapD1(raw)

    // Seed a user row (required by sessions FK)
    raw.prepare(`INSERT INTO users (id, email, password_hash, created_at) VALUES (?, 'fk@test.invalid', 'hash', 0)`).run(TEST_USER)

    // Seed gamification reference data
    seedProductionGameData(raw)

    ctx = {
      env: { DB: d1 } as any,
      userId: TEST_USER,
      server: null as any,
      send: () => {},
      targetLang: { code: 'deu', name: 'Deutsch', english: 'German' },
      turnWidgetBlocks: [],
      pendingWidget: { widgetId: null, resolve: null, reject: null, timer: null, correctMap: new Map() },
    }
  })

  it('activates erste_bestellung (Karl) without FK error when user has no prior gamification rows', async () => {
    // This is the production failure scenario:
    // user exists in `users` but has no user_progress / user_points / user_regions rows yet.
    // activateQuest must call ensureUserProgress and then succeed without FK violations.
    const result = JSON.parse(
      await questsTool.execute({ action: 'activate', quest_id: 'erste_bestellung' }, ctx),
    )

    expect(result.error, `tool returned error: ${JSON.stringify(result.error)}`).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.quest_activated).toBe('erste_bestellung')
  })

  it('creates user_progress, user_regions, and character_interactions rows atomically', async () => {
    await questsTool.execute({ action: 'activate', quest_id: 'erste_bestellung' }, ctx)

    const progress = raw.prepare(`SELECT user_id FROM user_progress WHERE user_id = ?`).get(TEST_USER)
    expect(progress, 'user_progress row must exist').toBeTruthy()

    const region = raw.prepare(`SELECT region_id FROM user_regions WHERE user_id = ? AND region_id = 'region_berlin'`).get(TEST_USER)
    expect(region, 'user_regions row for region_berlin must exist').toBeTruthy()

    const interaction = raw.prepare(`SELECT id FROM character_interactions WHERE user_id = ? AND character_id = 'char_karl_baker'`).get(TEST_USER)
    expect(interaction, 'character_interactions row must exist').toBeTruthy()
  })

  it('ensureUserProgress alone does not break FK on user_regions insert', async () => {
    // Directly test the two-step that failed on live:
    // 1. ensureUserProgress must insert user_progress
    // 2. user_regions INSERT must succeed after ensureUserProgress
    await ensureUserProgress(d1, TEST_USER)

    expect(() => {
      raw.prepare(
        `INSERT OR IGNORE INTO user_regions (user_id, region_id, unlocked_at) VALUES (?, 'region_berlin', datetime('now'))`,
      ).run(TEST_USER)
    }).not.toThrow()
  })

  it('returns NOT_FOUND for unknown quest_id — never FK error', async () => {
    // 'berlin_sketch' and other LLM-hallucinated quest IDs should return
    // NOT_FOUND, not leak a database error code to the model.
    const result = JSON.parse(
      await questsTool.execute({ action: 'activate', quest_id: 'berlin_sketch' }, ctx),
    )
    expect(result.error?.code).toBe('NOT_FOUND')
  })

  it('character_interactions INSERT respects FK to characters', async () => {
    // Insert user_progress first so the user_id FK is satisfied;
    // then try to insert an interaction for a non-existent character.
    // This should throw a FK error from better-sqlite3 (FK ON).
    await ensureUserProgress(d1, TEST_USER)

    expect(() => {
      raw.prepare(
        `INSERT INTO character_interactions (id, user_id, character_id, interaction_type, created_at)
         VALUES ('ci-bad', ?, 'char_does_not_exist', 'conversation', datetime('now'))`,
      ).run(TEST_USER)
    }).toThrow(/FOREIGN KEY constraint failed/)
  })
})
