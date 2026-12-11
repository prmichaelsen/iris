/**
 * Content validator tests.
 *
 * Tests:
 *  1. pass orchestration — accurate verdict increments consecutive_accurate
 *  2. pass orchestration — wrong+high verdict auto-fixes a word_definitions row
 *  3. auto-apply of a quiz key — wrong+high fixes quiz_attempts items_json
 *  4. flip-flop guard — alternating verdicts trip the guard and route to review
 *  5. guard-tripped item goes to human review (flip_flop_flag set, no auto-fix)
 *  6. admin list (GET /api/admin/validator) gated by ADMIN_USER_IDS
 *  7. admin accept action applies fix and clears human_review_flag
 *  8. admin keep action clears flag without changing value
 *  9. backfill throttling — runBackfill caps at maxItems
 * 10. seeder only picks new or changed items (skips verified + human-flagged)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  runOneValidatorPass,
  seedValidatorItems,
  runBackfill,
  type ValidatorMsg,
} from '../worker/content-validator'
import {
  handleAdminValidatorGet,
  handleAdminValidatorAccept,
  handleAdminValidatorKeep,
} from '../worker/admin-validator'
import type { Env } from '../worker/tools/shared'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

// ---- D1 mock (same pattern as tests/helpers/d1-mock.ts) ----

class D1Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T = unknown>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = unknown>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
  _run() { return this.run() }
}

function wrapD1(db: Database.Database): D1Database {
  const d1: Record<string, unknown> = {
    _raw: db,
    prepare: (sql: string) => new D1Stmt(db, sql),
    batch: (stmts: D1Stmt[]) =>
      db.transaction(() => stmts.map((s) => s._run()))(),
    exec: (sql: string) => { db.exec(sql); return { count: 0, duration: 0 } },
  }
  return d1 as unknown as D1Database
}

function createDb(): { d1: D1Database; raw: Database.Database } {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')

  const migrations = [
    '0001_initial.sql',
    '0003_curriculum_schema.sql',
    '0006_vocab_gloss.sql',
    '0013_word_definitions.sql',
    '0015_quiz_attempts.sql',
    '0044_word_definitions_examples2.sql',
    '0051_quiz_attempts_title_items.sql',
    '0056_quiz_attempts_source_widget.sql',
    '0078_content_validator.sql',
  ]
  for (const file of migrations) {
    raw.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf-8'))
  }

  // Seed a test user (required by quiz_attempts FK)
  raw.prepare(
    `INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)`
  ).run('user-1', 'a@test.com', 'hash', 1000000)

  // Seed a word_definitions row (source='claude' so seeder picks it)
  raw.prepare(
    `INSERT INTO word_definitions (lemma, target_lang_code, gloss, example_de, example_en, source, created_at)
     VALUES (?, 'en', ?, ?, ?, 'claude', 1000000)`
  ).run('Schule', 'school', 'Die Schule beginnt um acht.', 'School starts at eight.')

  // Seed a vocab_item with gloss_en
  raw.prepare(
    `INSERT INTO vocab_items (language, lemma, display, cefr_level, source, gloss_en, created_at)
     VALUES ('deu', 'Haus', 'das Haus', 'A1', 'goethe', 'house', 1000000)`
  ).run()

  // Seed a quiz attempt with items_json
  raw.prepare(
    `INSERT INTO quiz_attempts (id, user_id, language, source, started_at, completed_at, created_at,
       title, items_json)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(
    'attempt-1', 'user-1', 'deu', 'generate_quiz',
    1000000, 1000100, 1000000,
    'Vocab Quiz',
    JSON.stringify([
      {
        item_id: 'item-mc-1',
        kind: 'multiple-choice',
        prompt: 'What does "Haus" mean?',
        options: ['house', 'car', 'book', 'city'],
        correct_index: 0,
      },
    ])
  )

  return { d1: wrapD1(raw), raw }
}

// ---- Anthropic mock ----

function mockAnthropicCall(
  responseText: string,
): () => Promise<{ content: Array<{ type: string; text: string }> }> {
  return async () => ({
    content: [{ type: 'text', text: responseText }],
  })
}

function mockAccurateResponse(): string {
  return JSON.stringify({
    verdict: 'accurate',
    confidence: 'high',
    issues: [],
    corrected_value: null,
  })
}

function mockWrongResponse(corrected: string): string {
  return JSON.stringify({
    verdict: 'wrong',
    confidence: 'high',
    issues: ['Translation is incorrect'],
    corrected_value: corrected,
  })
}

function mockWrongLowConfidence(): string {
  return JSON.stringify({
    verdict: 'wrong',
    confidence: 'low',
    issues: ['Possibly incorrect'],
    corrected_value: 'alternative',
  })
}

// ---- Helper: create a fake Anthropic API key that triggers mock ----

// We mock the Anthropic client by monkey-patching the module.
// The validator calls `new Anthropic({ apiKey }).messages.create(...)`.
// We replace the create method via a module-level spy.

// We pass a special key; in tests, we intercept at the module level.
// Since we can't easily vi.mock the Anthropic constructor here without
// factory issues, we override via a local env wrapper that provides
// the key AND intercepts via a closure.

// Alternative: test the helper functions with a mock db + mock Anthropic.
// The simplest approach: inject the Anthropic client via a wrapper function.
// Since content-validator.ts creates the client inline, we test via
// integration: mock at the HTTP level via fetch mock, or use a test-doubles
// approach via module mock.

vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      apiKey: string
      messages = {
        create: vi.fn(),
      }
      constructor(opts: { apiKey: string }) {
        this.apiKey = opts.apiKey
        // Allow per-test configuration via the global mock registry
        this.messages.create = async () => {
          const mockFn = (globalThis as Record<string, unknown>).__anthropicMockCreate
          if (typeof mockFn === 'function') {
            return mockFn()
          }
          throw new Error('No __anthropicMockCreate registered')
        }
      }
    },
  }
})

function setAnthropicMock(fn: () => unknown) {
  ;(globalThis as Record<string, unknown>).__anthropicMockCreate = fn
}

// ---- Tests ----

describe('content-validator', () => {
  let d1: D1Database
  let raw: Database.Database

  beforeEach(() => {
    const db = createDb()
    d1 = db.d1
    raw = db.raw
  })

  // 1. Accurate verdict increments consecutive_accurate
  it('accurate+high verdict increments consecutive_accurate', async () => {
    setAnthropicMock(mockAnthropicCall(mockAccurateResponse()))

    const msg: ValidatorMsg = {
      item_kind: 'word_definitions',
      item_key: 'Schule:en',
      field_name: 'gloss',
    }
    const result = await runOneValidatorPass(d1, 'test-key', msg)

    expect(result.verdict).toBe('accurate')
    expect(result.fix_applied).toBe(false)
    expect(result.routed_to_review).toBe(false)

    const state = raw.prepare(
      `SELECT consecutive_accurate, total_passes, verified_at
       FROM content_verification_state WHERE item_kind=? AND item_key=? AND field_name=?`
    ).get('word_definitions', 'Schule:en', 'gloss') as Record<string, number | null>

    expect(state.consecutive_accurate).toBe(1)
    expect(state.total_passes).toBe(1)
    expect(state.verified_at).toBeNull()  // needs 3 consecutive high passes
  })

  // 1b. Three accurate+high passes set verified_at
  it('3 consecutive accurate+high passes set verified_at', async () => {
    setAnthropicMock(mockAnthropicCall(mockAccurateResponse()))

    const msg: ValidatorMsg = {
      item_kind: 'word_definitions',
      item_key: 'Schule:en',
      field_name: 'gloss',
    }
    for (let i = 0; i < 3; i++) {
      await runOneValidatorPass(d1, 'test-key', msg)
    }

    const state = raw.prepare(
      `SELECT consecutive_accurate, verified_at FROM content_verification_state
       WHERE item_kind=? AND item_key=? AND field_name=?`
    ).get('word_definitions', 'Schule:en', 'gloss') as Record<string, number | null>

    expect(state.consecutive_accurate).toBe(3)
    expect(state.verified_at).toBeGreaterThan(0)
  })

  // 2. wrong+high auto-fixes word_definitions gloss
  it('wrong+high verdict auto-fixes word_definitions gloss', async () => {
    setAnthropicMock(mockAnthropicCall(mockWrongResponse('academy')))

    const msg: ValidatorMsg = {
      item_kind: 'word_definitions',
      item_key: 'Schule:en',
      field_name: 'gloss',
    }
    const result = await runOneValidatorPass(d1, 'test-key', msg)

    expect(result.verdict).toBe('wrong')
    expect(result.fix_applied).toBe(true)
    expect(result.routed_to_review).toBe(false)

    // Check that D1 was updated
    const wd = raw.prepare(
      `SELECT gloss FROM word_definitions WHERE lemma='Schule' AND target_lang_code='en'`
    ).get() as { gloss: string }
    expect(wd.gloss).toBe('academy')

    // Check pass record
    const pass = raw.prepare(
      `SELECT fix_applied, corrected_value FROM content_validator_passes
       WHERE item_kind='word_definitions' AND item_key='Schule:en' AND field_name='gloss'`
    ).get() as { fix_applied: number; corrected_value: string }
    expect(pass.fix_applied).toBe(1)
    expect(pass.corrected_value).toBe('academy')
  })

  // 3. Auto-apply of a quiz key (wrong+high fixes quiz_attempts items_json)
  it('wrong+high verdict auto-fixes quiz_attempts items_json correct_answer', async () => {
    setAnthropicMock(mockAnthropicCall(mockWrongResponse('home')))

    const msg: ValidatorMsg = {
      item_kind: 'quiz_items',
      item_key: 'attempt-1:item-mc-1',
      field_name: 'correct_answer',
    }
    const result = await runOneValidatorPass(d1, 'test-key', msg)

    expect(result.verdict).toBe('wrong')
    expect(result.fix_applied).toBe(true)

    // Verify items_json was updated
    const attempt = raw.prepare(
      `SELECT items_json FROM quiz_attempts WHERE id='attempt-1'`
    ).get() as { items_json: string }
    const items = JSON.parse(attempt.items_json) as Array<Record<string, unknown>>
    expect(items[0].options).toContain('home')
  })

  // 4+5. Flip-flop guard: alternating verdicts trip guard, route to review
  it('flip-flop guard: alternating verdicts eventually set human_review_flag', async () => {
    const msg: ValidatorMsg = {
      item_kind: 'word_definitions',
      item_key: 'Schule:en',
      field_name: 'gloss',
    }

    // Alternate accurate / wrong several times to trigger flip-flop
    const sequence = [
      mockAccurateResponse(),
      mockWrongResponse('corrected-1'),
      mockAccurateResponse(),
      mockWrongResponse('corrected-2'),
      mockAccurateResponse(),
      mockWrongResponse('corrected-3'),
    ]

    for (const resp of sequence) {
      setAnthropicMock(mockAnthropicCall(resp))
      await runOneValidatorPass(d1, 'test-key', msg)
    }

    const state = raw.prepare(
      `SELECT flip_flop_count, human_review_flag FROM content_verification_state
       WHERE item_kind=? AND item_key=? AND field_name=?`
    ).get('word_definitions', 'Schule:en', 'gloss') as {
      flip_flop_count: number;
      human_review_flag: number
    }

    expect(state.flip_flop_count).toBeGreaterThanOrEqual(4)
    expect(state.human_review_flag).toBe(1)
  })

  // 5. wrong+low confidence routes to review without auto-fix
  it('wrong+low confidence routes to review, does not auto-fix', async () => {
    setAnthropicMock(mockAnthropicCall(mockWrongLowConfidence()))

    const msg: ValidatorMsg = {
      item_kind: 'word_definitions',
      item_key: 'Schule:en',
      field_name: 'gloss',
    }
    const result = await runOneValidatorPass(d1, 'test-key', msg)

    expect(result.verdict).toBe('wrong')
    expect(result.fix_applied).toBe(false)
    expect(result.routed_to_review).toBe(true)

    const state = raw.prepare(
      `SELECT human_review_flag FROM content_verification_state
       WHERE item_kind=? AND item_key=? AND field_name=?`
    ).get('word_definitions', 'Schule:en', 'gloss') as { human_review_flag: number }
    expect(state.human_review_flag).toBe(1)
  })

  // 6. Admin list gated by ADMIN_USER_IDS
  it('GET /api/admin/validator returns 404 for non-admin session', async () => {
    // Insert a session for a non-admin user
    const now = Math.floor(Date.now() / 1000)
    raw.prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)`
    ).run('tok-non-admin', 'user-1', now, now + 86400)

    const env = {
      DB: d1,
      ANTHROPIC_API_KEY: 'test',
      ADMIN_USER_IDS: 'different-user',  // user-1 is NOT admin
    } as unknown as Env

    const req = new Request('https://askiris.site/api/admin/validator', {
      headers: { Cookie: 'iris_session=tok-non-admin' },
    })

    const resp = await handleAdminValidatorGet(req, env)
    expect(resp.status).toBe(404)
  })

  it('GET /api/admin/validator returns 200 for admin user', async () => {
    const now = Math.floor(Date.now() / 1000)
    raw.prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)`
    ).run('tok-admin', 'user-1', now, now + 86400)

    const env = {
      DB: d1,
      ANTHROPIC_API_KEY: 'test',
      ADMIN_USER_IDS: 'user-1',  // user-1 IS admin
    } as unknown as Env

    const req = new Request('https://askiris.site/api/admin/validator', {
      headers: { Cookie: 'iris_session=tok-admin' },
    })

    const resp = await handleAdminValidatorGet(req, env)
    expect(resp.status).toBe(200)
    const body = await resp.json() as { summary: { total_items: number } }
    expect(body).toHaveProperty('summary')
    expect(body).toHaveProperty('human_review_queue')
    expect(body).toHaveProperty('recent_fixes')
  })

  // 7. Admin accept action applies fix and clears human_review_flag
  it('admin accept: applies latest corrected_value and clears flag', async () => {
    // Create a human review item
    raw.prepare(
      `INSERT INTO content_verification_state
       (item_kind, item_key, field_name, human_review_flag, total_passes, last_verdict)
       VALUES ('word_definitions','Schule:en','gloss',1,1,'wrong')`
    ).run()
    raw.prepare(
      `INSERT INTO content_validator_passes
       (item_kind, item_key, field_name, checked_at, model, verdict, confidence,
        corrected_value, original_value, fix_applied)
       VALUES ('word_definitions','Schule:en','gloss',1000000,'claude-opus-5-5','wrong','high',
               'correctschule','school',0)`
    ).run()

    const now = Math.floor(Date.now() / 1000)
    raw.prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)`
    ).run('tok-admin2', 'user-1', now, now + 86400)

    const env = {
      DB: d1,
      ANTHROPIC_API_KEY: 'test',
      ADMIN_USER_IDS: 'user-1',
    } as unknown as Env

    const req = new Request('https://askiris.site/api/admin/validator/accept', {
      method: 'POST',
      headers: {
        Cookie: 'iris_session=tok-admin2',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        item_kind: 'word_definitions',
        item_key: 'Schule:en',
        field_name: 'gloss',
      }),
    })

    const resp = await handleAdminValidatorAccept(req, env)
    expect(resp.status).toBe(200)

    // Verify field was updated
    const wd = raw.prepare(
      `SELECT gloss FROM word_definitions WHERE lemma='Schule' AND target_lang_code='en'`
    ).get() as { gloss: string }
    expect(wd.gloss).toBe('correctschule')

    // Verify flag was cleared
    const state = raw.prepare(
      `SELECT human_review_flag, review_action FROM content_verification_state
       WHERE item_kind='word_definitions' AND item_key='Schule:en' AND field_name='gloss'`
    ).get() as { human_review_flag: number; review_action: string }
    expect(state.human_review_flag).toBe(0)
    expect(state.review_action).toBe('accepted')
  })

  // 8. Admin keep action clears flag without changing value
  it('admin keep: clears human_review_flag without changing value', async () => {
    raw.prepare(
      `INSERT INTO content_verification_state
       (item_kind, item_key, field_name, human_review_flag, total_passes, last_verdict)
       VALUES ('word_definitions','Schule:en','gloss',1,1,'wrong')`
    ).run()

    const now = Math.floor(Date.now() / 1000)
    raw.prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)`
    ).run('tok-admin3', 'user-1', now, now + 86400)

    const env = {
      DB: d1,
      ANTHROPIC_API_KEY: 'test',
      ADMIN_USER_IDS: 'user-1',
    } as unknown as Env

    const req = new Request('https://askiris.site/api/admin/validator/keep', {
      method: 'POST',
      headers: {
        Cookie: 'iris_session=tok-admin3',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        item_kind: 'word_definitions',
        item_key: 'Schule:en',
        field_name: 'gloss',
      }),
    })

    const resp = await handleAdminValidatorKeep(req, env)
    expect(resp.status).toBe(200)

    // Value unchanged
    const wd = raw.prepare(
      `SELECT gloss FROM word_definitions WHERE lemma='Schule' AND target_lang_code='en'`
    ).get() as { gloss: string }
    expect(wd.gloss).toBe('school')

    // Flag cleared with 'kept' action
    const state = raw.prepare(
      `SELECT human_review_flag, review_action FROM content_verification_state
       WHERE item_kind='word_definitions' AND item_key='Schule:en' AND field_name='gloss'`
    ).get() as { human_review_flag: number; review_action: string }
    expect(state.human_review_flag).toBe(0)
    expect(state.review_action).toBe('kept')
  })

  // 9. Backfill throttling — runBackfill caps at maxItems
  it('runBackfill respects maxItems cap', async () => {
    // Insert many word_definitions rows
    for (let i = 0; i < 20; i++) {
      raw.prepare(
        `INSERT OR IGNORE INTO word_definitions
         (lemma, target_lang_code, gloss, source, created_at)
         VALUES (?, 'en', ?, 'claude', ?)`
      ).run(`TestWord${i}`, `meaning${i}`, 1000000 + i)
    }

    setAnthropicMock(mockAnthropicCall(mockAccurateResponse()))

    const result = await runBackfill(d1, 'test-key', 5)

    // Should check at most 5 items
    expect(result.checked).toBeLessThanOrEqual(5)
    // total should reflect unchecked count
    expect(result.total).toBeGreaterThanOrEqual(5)
    expect(result.cost_estimate_usd).toBeGreaterThan(0)
  })

  // 10. Seeder picks only new or unchecked items (skips verified + flagged)
  it('seedValidatorItems skips verified and human_review_flagged items', async () => {
    // Mark Schule:en gloss as verified
    raw.prepare(
      `INSERT INTO content_verification_state
       (item_kind, item_key, field_name, verified_at, human_review_flag, total_passes)
       VALUES ('word_definitions','Schule:en','gloss', 1000000, 0, 3)`
    ).run()
    // Mark Haus gloss_en as human_review_flagged
    raw.prepare(
      `INSERT INTO content_verification_state
       (item_kind, item_key, field_name, verified_at, human_review_flag, total_passes)
       VALUES ('vocab_items','deu:Haus','gloss_en', NULL, 1, 2)`
    ).run()

    const items = await seedValidatorItems(d1, 50)

    const schuleGloss = items.find(
      (i) => i.item_kind === 'word_definitions' && i.item_key === 'Schule:en' && i.field_name === 'gloss'
    )
    const hausGloss = items.find(
      (i) => i.item_kind === 'vocab_items' && i.item_key === 'deu:Haus' && i.field_name === 'gloss_en'
    )

    // Both should be excluded
    expect(schuleGloss).toBeUndefined()
    expect(hausGloss).toBeUndefined()
  })
})
