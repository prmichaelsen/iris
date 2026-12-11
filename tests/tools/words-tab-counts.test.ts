/**
 * Tests for the words-tab count fixes (2026-12-11):
 *
 *   - markVocabSeen must NOT set due_at or first_seen_at on initial insert.
 *     Words Iris speaks in conversation are "seen" (last_seen_at only), never
 *     "due" unless the learner drills them or uses introduce_words.
 *
 *   - Migration 0080 clears first_seen_at and due_at for rows with
 *     correct_count + incorrect_count = 0 that are not on user_study_list.
 *
 *   - markVocabSeen on a word already drilled (first_seen_at set, due_at set)
 *     does NOT disturb first_seen_at or due_at.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { createTestDb, seedTestVocab, getRawDb } from '../helpers/d1-mock'
import { markVocabSeen } from '../../worker/db-helpers'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')
const USER = 'test-user'

/** Apply migration 0080 against the raw DB. */
function applyMigration0080(db: Database.Database) {
  const sql = readFileSync(join(MIGRATIONS_DIR, '0080_fix_seen_backfill.sql'), 'utf-8')
  db.exec(sql)
}

/** Insert an extra user (createTestDb seeds only 'test-user'). */
function addUser(db: Database.Database, id: string) {
  db.prepare(
    `INSERT OR IGNORE INTO users (id, email, password_hash, created_at) VALUES (?, ?, 'hash', 0)`,
  ).run(id, `${id}@test.com`)
}

describe('markVocabSeen — does not set due_at or first_seen_at', () => {
  let d1: D1Database
  let raw: Database.Database

  beforeEach(() => {
    d1 = createTestDb()
    raw = getRawDb(d1)
    seedTestVocab(d1, raw)
  })

  it('new insert: sets last_seen_at, leaves due_at and first_seen_at NULL', async () => {
    await markVocabSeen(d1, USER, [{ lemma: 'Abfahrt', gloss: 'departure' }])
    const row = raw.prepare(
      `SELECT last_seen_at, due_at, first_seen_at
       FROM user_vocab_progress
       WHERE user_id = ?`,
    ).get(USER) as { last_seen_at: number | null; due_at: number | null; first_seen_at: number | null } | undefined

    expect(row).toBeTruthy()
    expect(row!.last_seen_at).toBeGreaterThan(0)
    expect(row!.due_at).toBeNull()
    expect(row!.first_seen_at).toBeNull()
  })

  it('repeated call: updates last_seen_at, still no due_at or first_seen_at', async () => {
    await markVocabSeen(d1, USER, [{ lemma: 'Mann', gloss: 'man' }])
    const before = raw.prepare(
      `SELECT last_seen_at FROM user_vocab_progress WHERE user_id = ?`,
    ).get(USER) as { last_seen_at: number } | undefined
    // Advance clock by 1s via raw DB
    await new Promise((r) => setTimeout(r, 1100))
    await markVocabSeen(d1, USER, [{ lemma: 'Mann', gloss: 'man' }])
    const after = raw.prepare(
      `SELECT last_seen_at, due_at, first_seen_at FROM user_vocab_progress WHERE user_id = ?`,
    ).get(USER) as { last_seen_at: number; due_at: number | null; first_seen_at: number | null } | undefined

    expect(after!.last_seen_at).toBeGreaterThanOrEqual(before!.last_seen_at)
    expect(after!.due_at).toBeNull()
    expect(after!.first_seen_at).toBeNull()
  })

  it('does not disturb first_seen_at / due_at when the word was already drilled', async () => {
    // Simulate a previously drilled word (first_seen_at and due_at set by SM-2)
    const vocabId = (raw.prepare(
      `SELECT id FROM vocab_items WHERE lemma = 'Kind' AND language = 'deu'`,
    ).get() as { id: number } | undefined)!.id
    const drillTime = Math.floor(Date.now() / 1000) - 86400
    const dueTime   = Math.floor(Date.now() / 1000) + 86400
    raw.prepare(
      `INSERT INTO user_vocab_progress
         (user_id, vocab_item_id, first_seen_at, last_seen_at, due_at, correct_count, incorrect_count)
       VALUES (?, ?, ?, ?, ?, 3, 1)`,
    ).run(USER, vocabId, drillTime, drillTime, dueTime)

    // Now markVocabSeen should only update last_seen_at
    await markVocabSeen(d1, USER, [{ lemma: 'Kind', gloss: 'child' }])
    const row = raw.prepare(
      `SELECT first_seen_at, due_at, correct_count
       FROM user_vocab_progress
       WHERE user_id = ?`,
    ).get(USER) as { first_seen_at: number; due_at: number; correct_count: number } | undefined

    expect(row!.first_seen_at).toBe(drillTime)  // unchanged
    expect(row!.due_at).toBe(dueTime)           // unchanged
    expect(row!.correct_count).toBe(3)          // unchanged
  })
})

describe('migration 0080 — clears seen-backfill rows', () => {
  let d1: D1Database
  let raw: Database.Database

  beforeEach(() => {
    d1 = createTestDb()
    raw = getRawDb(d1)
    seedTestVocab(d1, raw)
    addUser(raw, 'user-a')
    addUser(raw, 'user-b')
    addUser(raw, 'user-c')
  })

  it('clears first_seen_at and due_at for undrilled rows not on study list', () => {
    const vocabId = (raw.prepare(
      `SELECT id FROM vocab_items WHERE lemma = 'Abfahrt' AND language = 'deu'`,
    ).get() as { id: number } | undefined)!.id
    const now = Math.floor(Date.now() / 1000)

    // Simulate migration 0070 backfill: first_seen_at set, due_at set, but never drilled
    raw.prepare(
      `INSERT INTO user_vocab_progress
         (user_id, vocab_item_id, first_seen_at, last_seen_at, due_at, correct_count, incorrect_count)
       VALUES ('user-a', ?, ?, ?, ?, 0, 0)`,
    ).run(vocabId, now - 1000, now - 1000, now + 86400)

    applyMigration0080(raw)

    const row = raw.prepare(
      `SELECT first_seen_at, due_at, last_seen_at, correct_count
       FROM user_vocab_progress
       WHERE user_id = 'user-a'`,
    ).get() as { first_seen_at: number | null; due_at: number | null; last_seen_at: number; correct_count: number } | undefined

    expect(row!.first_seen_at).toBeNull()       // cleared
    expect(row!.due_at).toBeNull()              // cleared
    expect(row!.last_seen_at).toBe(now - 1000) // preserved
    expect(row!.correct_count).toBe(0)         // preserved
  })

  it('preserves first_seen_at and due_at for drilled rows', () => {
    const vocabId = (raw.prepare(
      `SELECT id FROM vocab_items WHERE lemma = 'Mann' AND language = 'deu'`,
    ).get() as { id: number } | undefined)!.id
    const now = Math.floor(Date.now() / 1000)

    raw.prepare(
      `INSERT INTO user_vocab_progress
         (user_id, vocab_item_id, first_seen_at, last_seen_at, due_at, correct_count, incorrect_count)
       VALUES ('user-b', ?, ?, ?, ?, 2, 1)`,
    ).run(vocabId, now - 500, now - 500, now + 86400)

    applyMigration0080(raw)

    const row = raw.prepare(
      `SELECT first_seen_at, due_at FROM user_vocab_progress WHERE user_id = 'user-b'`,
    ).get() as { first_seen_at: number | null; due_at: number | null } | undefined

    expect(row!.first_seen_at).not.toBeNull()  // preserved
    expect(row!.due_at).not.toBeNull()         // preserved
  })

  it('preserves undrilled rows that are on the study list', () => {
    const vocabId = (raw.prepare(
      `SELECT id FROM vocab_items WHERE lemma = 'Schule' AND language = 'deu'`,
    ).get() as { id: number } | undefined)!.id
    const lemma = 'Schule'
    const now = Math.floor(Date.now() / 1000)

    // Undrilled vocab progress row
    raw.prepare(
      `INSERT INTO user_vocab_progress
         (user_id, vocab_item_id, first_seen_at, last_seen_at, due_at, correct_count, incorrect_count)
       VALUES ('user-c', ?, ?, ?, ?, 0, 0)`,
    ).run(vocabId, now - 2000, now - 2000, now + 86400)

    // Add to study list
    raw.prepare(
      `INSERT INTO user_study_list (user_id, lemma, gloss, last_touched_at, added_at)
       VALUES ('user-c', ?, '', ?, ?)`,
    ).run(lemma, now, now)

    applyMigration0080(raw)

    const row = raw.prepare(
      `SELECT first_seen_at, due_at FROM user_vocab_progress WHERE user_id = 'user-c'`,
    ).get() as { first_seen_at: number | null; due_at: number | null } | undefined

    expect(row!.first_seen_at).not.toBeNull()  // preserved — on study list
    expect(row!.due_at).not.toBeNull()         // preserved — on study list
  })
})
