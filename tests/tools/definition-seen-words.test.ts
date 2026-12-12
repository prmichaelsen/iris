/**
 * Tests that the definition drill (and flashcard-freeform) only uses words
 * the learner has already been introduced to.
 *
 * Regression for: brand-new A1 learner getting a listening drill full of
 * unseen words (scored 0/8). Root cause: pickVocab called without seenOnly=true
 * in definition.ts and flashcard-freeform.ts.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createTestDb, seedTestVocab, getRawDb } from '../helpers/d1-mock'
import { pickVocab } from '../../worker/tools/shared'
import { introduceWordsTool } from '../../worker/tools/tutorial'
import type { ToolContext } from '../../worker/tools/shared'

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

// ---------------------------------------------------------------------------
// Core contract: drills only draw from introduced words
// ---------------------------------------------------------------------------

describe('definition drill — seen-only word selection', () => {
  let db: D1Database

  beforeEach(() => {
    db = createTestDb()
    seedTestVocab(db, getRawDb(db))
  })

  it('returns only introduced words when learner knows a small set', async () => {
    const ctx = makeCtx(db)
    // Introduce exactly two words — the rest of the vocab is unseen
    await introduceWordsTool.execute({ lemmas: ['hallo', 'tschüss'] }, ctx)

    // Seed hallo + tschüss into vocab_items so pickVocab can find them
    const rawDb = getRawDb(db)
    rawDb.prepare(`INSERT INTO vocab_items
      (language, lemma, display, article, pos, cefr_level, source, gloss_en, created_at)
      VALUES ('deu', 'hallo', 'hallo', null, null, 'A1', 'goethe', 'hello', 0),
             ('deu', 'tschüss', 'tschüss', null, null, 'A1', 'goethe', 'goodbye', 0)`
    ).run()
    // Re-introduce so first_seen_at is set for the new rows too
    await introduceWordsTool.execute({ lemmas: ['hallo', 'tschüss'] }, ctx)

    // Ask for up to 10 cards (more than the 2 known words)
    const cards = await pickVocab(db, 'test-user', 'deu', 10, undefined, true)

    // Every returned lemma must be one the learner has been introduced to
    const knownLemmas = new Set(['hallo', 'tschüss', 'Mann', 'Frau'])
    // (Mann and Frau seeded by seedTestVocab may also appear if they were
    // introduced — but in this test only hallo + tschüss were introduced)
    for (const card of cards) {
      expect(['hallo', 'tschüss']).toContain(card.lemma)
    }
    // Count must not exceed the number of known words
    expect(cards.length).toBeLessThanOrEqual(2)
  })

  it('returns no more items than known words even when count is large', async () => {
    const ctx = makeCtx(db)
    // Introduce three words
    await introduceWordsTool.execute({ lemmas: ['Mann', 'Frau', 'Kind'] }, ctx)

    const cards = await pickVocab(db, 'test-user', 'deu', 20, undefined, true)
    expect(cards.length).toBeLessThanOrEqual(3)
    const lemmas = cards.map((c) => c.lemma)
    for (const l of lemmas) {
      expect(['Mann', 'Frau', 'Kind']).toContain(l)
    }
  })

  it('falls back to unrestricted vocab for a brand-new user (no introduced words)', async () => {
    // Safety valve: mid-tutorial, before any words are introduced,
    // the tool should still be able to show something.
    const cards = await pickVocab(db, 'test-user', 'deu', 5, undefined, true)
    expect(cards.length).toBeGreaterThan(0)
  })
})
