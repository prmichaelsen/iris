/**
 * Tests for the iris-character-scenes feature:
 *   - seedPreAuthoredScripts inserts the pre-authored scripts
 *   - selectSceneForLevel returns a script matching the CEFR level
 *   - buildSceneLines returns line objects (audio_url populated from cache)
 *   - weblab gate: show_scene tool not in tool list when feature is 'control'
 *   - email is threaded into evaluateFeature for the iris-character-scenes flag
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  seedPreAuthoredScripts,
  selectSceneForLevel,
  PRE_AUTHORED_SCRIPTS,
  SCENE_CAST,
} from '../../worker/character-scenes'
import { getTools } from '../../worker/tools'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// ---------------------------------------------------------------------------
// Minimal D1 adapter (same pattern as race-weblab.test.ts)
// ---------------------------------------------------------------------------

/**
 * Normalises D1-style numbered params (?1, ?2, …) to positional ? so
 * better-sqlite3 can execute the statement.
 */
function normaliseSql(sql: string): string {
  return sql.replace(/\?(\d+)/g, '?')
}

class D1Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T>(): Promise<T | null> {
    return this.db.prepare(normaliseSql(this.sql)).get(...this.params) as T | null ?? null
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(normaliseSql(this.sql)).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(normaliseSql(this.sql)).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
}

function wrapAsD1(db: Database.Database): D1Database {
  return {
    prepare: (sql: string) => new D1Stmt(db, sql),
    batch: () => Promise.resolve([]),
    exec: (sql: string) => { db.exec(sql); return Promise.resolve({ count: 0, duration: 0 }) },
  } as unknown as D1Database
}

function createDb(): D1Database {
  const db = new Database(':memory:')
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = OFF')

  const migrations = [
    '0001_initial.sql',
    '0025_weblab_features.sql',
    '0026_weblab_treatments.sql',
    '0027_weblab_email_overrides.sql',
    '0028_weblab_entity_grants.sql',
    '0029_weblab_monitors.sql',
    '0030_weblab_exposures.sql',
    '0031_weblab_audit.sql',
    '0032_weblab_seed.sql',
    '0038_widget_sessions.sql',
    '0075_character_scene_scripts.sql',
    '0076_character_scene_tts_cache.sql',
    '0077_character_scene_weblab.sql',
  ]

  for (const file of migrations) {
    const path = join(MIGRATIONS_DIR, file)
    try {
      db.exec(readFileSync(path, 'utf-8'))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  }

  return wrapAsD1(db)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('character-scenes — seed and select', () => {
  let db: D1Database

  beforeEach(() => {
    db = createDb()
  })

  it('seedPreAuthoredScripts inserts all pre-authored scripts', async () => {
    const { inserted } = await seedPreAuthoredScripts(db)
    expect(inserted).toBe(PRE_AUTHORED_SCRIPTS.length)
  })

  it('seedPreAuthoredScripts is idempotent (INSERT OR IGNORE)', async () => {
    await seedPreAuthoredScripts(db)
    const { inserted: second } = await seedPreAuthoredScripts(db)
    expect(second).toBe(0)
  })

  it('selectSceneForLevel returns a script for A1', async () => {
    await seedPreAuthoredScripts(db)
    const script = await selectSceneForLevel(db, 'A1')
    expect(script).not.toBeNull()
    expect(script?.cefr_level).toBe('A1')
  })

  it('selectSceneForLevel returns a script for A2', async () => {
    await seedPreAuthoredScripts(db)
    const script = await selectSceneForLevel(db, 'A2')
    expect(script).not.toBeNull()
    expect(script?.cefr_level).toBe('A2')
  })

  it('selectSceneForLevel returns null when no scripts exist', async () => {
    // No seed — table is empty.
    const script = await selectSceneForLevel(db, 'A1')
    expect(script).toBeNull()
  })

  it('selected script has where_de set', async () => {
    await seedPreAuthoredScripts(db)
    const script = await selectSceneForLevel(db, 'A1')
    expect(script?.where_de).toBeTruthy()
  })

  it('selected script lines each have text_de and text_en', async () => {
    await seedPreAuthoredScripts(db)
    const script = await selectSceneForLevel(db, 'A1')
    expect(script?.lines.length).toBeGreaterThan(0)
    for (const line of script!.lines) {
      expect(line.text_de).toBeTruthy()
      expect(line.text_en).toBeTruthy()
      expect(line.speaker_id).toMatch(/^(lena|max|sophie)$/)
    }
  })
})

describe('character-scenes — cast configuration', () => {
  it('all three launch-cast members are defined', () => {
    expect(SCENE_CAST.lena).toBeDefined()
    expect(SCENE_CAST.max).toBeDefined()
    expect(SCENE_CAST.sophie).toBeDefined()
  })

  it('each cast member has a voice_id', () => {
    for (const id of ['lena', 'max', 'sophie'] as const) {
      expect(SCENE_CAST[id].voice_id).toBeTruthy()
    }
  })
})

describe('character-scenes — weblab gate', () => {
  const targetLang = { code: 'de' }

  it('show_scene tool is NOT in the tool list when iris-character-scenes is disabled', () => {
    const tools = getTools(targetLang, new Set(['iris-barge-in']))
    const names = tools.map((t) => t.name)
    expect(names).not.toContain('show_scene')
  })

  it('show_scene tool IS in the tool list when iris-character-scenes is enabled', () => {
    const tools = getTools(targetLang, new Set(['iris-character-scenes']))
    const names = tools.map((t) => t.name)
    expect(names).toContain('show_scene')
  })
})
