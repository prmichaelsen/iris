/**
 * Tests for introduce_words tool and seenOnly filter in pickVocab.
 *
 * Covers:
 *   - introduce_words: marks lemmas as first_seen_at in D1
 *   - introduce_words: skips unknown lemmas and reports them in not_found
 *   - introduce_words: is idempotent (second call does not overwrite first_seen_at)
 *   - introduce_words: returns error when lemmas is missing
 *   - introduce_words: returns error when targetLang is null
 *   - pickVocab seenOnly=true: returns only introduced words when any exist
 *   - pickVocab seenOnly=true: falls back to unrestricted when no introduced words
 *   - buildTutorialBlock: German block includes introduce_words instruction
 *   - buildTutorialBlock: non-German block includes introduce_words instruction
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createTestDb, seedTestVocab, getRawDb } from '../helpers/d1-mock'
import { introduceWordsTool } from '../../worker/tools/tutorial'
import { pickVocab } from '../../worker/tools/shared'
import { buildTutorialBlock } from '../../worker/system-prompt'
import type { ToolContext } from '../../worker/tools/shared'

// ---- helpers ----

function makeCtx(db: D1Database, userId = 'test-user', langCode = 'deu'): ToolContext {
  return {
    env: { DB: db } as unknown as ToolContext['env'],
    userId,
    server: {} as unknown as WebSocket,
    send: vi.fn(),
    targetLang: { code: langCode, name: 'Deutsch', english: 'German' },
    turnWidgetBlocks: [],
    conversationId: 'c_test',
    currentAssistantMsgId: 'm_test',
  }
}

// ---- introduce_words tool ----

describe('introduce_words tool', () => {
  let db: D1Database

  beforeEach(() => {
    db = createTestDb()
    seedTestVocab(db, getRawDb(db))
  })

  it('marks known lemmas as introduced (first_seen_at set)', async () => {
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await introduceWordsTool.execute({ lemmas: ['Mann', 'Frau'] }, ctx),
    )
    expect(result.introduced).toContain('Mann')
    expect(result.introduced).toContain('Frau')
    expect(result.count).toBe(2)

    // Verify DB state
    const rawDb = getRawDb(db)
    const rows = rawDb
      .prepare(
        `SELECT v.lemma, p.first_seen_at
         FROM user_vocab_progress p
         JOIN vocab_items v ON v.id = p.vocab_item_id
         WHERE p.user_id = 'test-user' AND p.first_seen_at IS NOT NULL`,
      )
      .all() as Array<{ lemma: string; first_seen_at: number }>
    const lemmasInDb = rows.map((r) => r.lemma)
    expect(lemmasInDb).toContain('Mann')
    expect(lemmasInDb).toContain('Frau')
    expect(rows[0].first_seen_at).toBeGreaterThan(0)
  })

  it('reports unknown lemmas in not_found', async () => {
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await introduceWordsTool.execute({ lemmas: ['Mann', 'nonexistent_xyz'] }, ctx),
    )
    expect(result.introduced).toContain('Mann')
    expect(result.not_found).toContain('nonexistent_xyz')
    expect(result.count).toBe(1)
  })

  it('is idempotent: second call does not overwrite first_seen_at', async () => {
    const ctx = makeCtx(db)
    // First call
    await introduceWordsTool.execute({ lemmas: ['Mann'] }, ctx)
    const rawDb = getRawDb(db)
    const first = (rawDb
      .prepare(
        `SELECT p.first_seen_at FROM user_vocab_progress p
         JOIN vocab_items v ON v.id = p.vocab_item_id
         WHERE p.user_id = 'test-user' AND v.lemma = 'Mann'`,
      )
      .get() as { first_seen_at: number } | undefined)?.first_seen_at

    // Advance time and call again
    await new Promise((resolve) => setTimeout(resolve, 10))
    await introduceWordsTool.execute({ lemmas: ['Mann'] }, ctx)
    const second = (rawDb
      .prepare(
        `SELECT p.first_seen_at FROM user_vocab_progress p
         JOIN vocab_items v ON v.id = p.vocab_item_id
         WHERE p.user_id = 'test-user' AND v.lemma = 'Mann'`,
      )
      .get() as { first_seen_at: number } | undefined)?.first_seen_at

    expect(first).toBeDefined()
    expect(second).toBeDefined()
    // first_seen_at must not change on second call
    expect(second).toBe(first)
  })

  it('returns error when lemmas is missing', async () => {
    const ctx = makeCtx(db)
    const result = JSON.parse(await introduceWordsTool.execute({}, ctx))
    expect(result.error).toBeDefined()
  })

  it('returns error when lemmas is empty array', async () => {
    const ctx = makeCtx(db)
    const result = JSON.parse(await introduceWordsTool.execute({ lemmas: [] }, ctx))
    expect(result.error).toBeDefined()
  })

  it('returns error when targetLang is null', async () => {
    const ctx = {
      ...makeCtx(db),
      targetLang: null,
    }
    const result = JSON.parse(await introduceWordsTool.execute({ lemmas: ['Mann'] }, ctx))
    expect(result.error).toBeDefined()
  })
})

// ---- pickVocab seenOnly ----

describe('pickVocab seenOnly filter', () => {
  let db: D1Database

  beforeEach(() => {
    db = createTestDb()
    seedTestVocab(db, getRawDb(db))
  })

  it('falls back to unrestricted when user has no introduced words', async () => {
    // User has no progress rows — seenOnly should not restrict results
    const cards = await pickVocab(db, 'test-user', 'deu', 5, undefined, true)
    expect(cards.length).toBeGreaterThan(0)
  })

  it('returns only introduced words when user has some', async () => {
    const ctx = makeCtx(db)
    // Introduce exactly one word
    await introduceWordsTool.execute({ lemmas: ['Mann'] }, ctx)

    const cards = await pickVocab(db, 'test-user', 'deu', 10, undefined, true)
    expect(cards.length).toBe(1)
    expect(cards[0].lemma).toBe('Mann')
  })

  it('returns all introduced words up to count', async () => {
    const ctx = makeCtx(db)
    await introduceWordsTool.execute({ lemmas: ['Mann', 'Frau', 'Kind'] }, ctx)

    const cards = await pickVocab(db, 'test-user', 'deu', 10, undefined, true)
    expect(cards.length).toBe(3)
    const lemmas = cards.map((c) => c.lemma)
    expect(lemmas).toContain('Mann')
    expect(lemmas).toContain('Frau')
    expect(lemmas).toContain('Kind')
  })

  it('returns all vocab (unrestricted) when seenOnly=false regardless of introduced words', async () => {
    const ctx = makeCtx(db)
    // Introduce only one word
    await introduceWordsTool.execute({ lemmas: ['Mann'] }, ctx)

    // seenOnly=false should return more than just 'Mann'
    const cards = await pickVocab(db, 'test-user', 'deu', 10, undefined, false)
    expect(cards.length).toBeGreaterThan(1)
  })
})

// ---- buildTutorialBlock: introduce_words instruction ----

describe('buildTutorialBlock — introduce_words', () => {
  const DE = { code: 'de', name: 'Deutsch', english: 'German' }
  const ES = { code: 'es', name: 'Español', english: 'Spanish' }

  it('German block includes introduce_words call instruction', () => {
    const block = buildTutorialBlock(DE, null)
    expect(block).toContain('introduce_words')
  })

  it('Non-German block includes introduce_words call instruction', () => {
    const block = buildTutorialBlock(ES, null)
    expect(block).toContain('introduce_words')
  })

  it('Block mentions calling introduce_words before flashcard tool call', () => {
    const block = buildTutorialBlock(DE, null)
    // The intro-words step should come before the flashcard tool call in STEP 3.
    // Use the backtick-quoted tool call forms to avoid matching "flashcards" in the welcome text.
    const introIdx = block.indexOf('`introduce_words`')
    const flashcardCallIdx = block.indexOf('`flashcard`')
    expect(introIdx).toBeGreaterThan(-1)
    expect(flashcardCallIdx).toBeGreaterThan(introIdx)
  })

  it('Block includes STEP 2b for beginner intro words', () => {
    const block = buildTutorialBlock(DE, null)
    expect(block).toContain('STEP 2b')
    expect(block).toContain('A1')
    expect(block).toContain('hallo')
  })

  it('Checklist includes words introduced item', () => {
    const block = buildTutorialBlock(DE, null)
    expect(block).toContain('words introduced')
  })
})
