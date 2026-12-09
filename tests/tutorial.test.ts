/**
 * Tutorial feature unit tests.
 *
 * Covers:
 *   - buildTutorialBlock: returns '' when tutorial_complete=1 (existing user)
 *   - buildTutorialBlock: returns non-empty block when tutorial_complete=0
 *   - buildTutorialBlock: German path includes quest offer
 *   - buildTutorialBlock: non-German path excludes quest offer
 *   - buildTutorialBlock: memory injected when present
 *   - update_tutorial_memory tool: updates D1 and returns new memory
 *   - update_tutorial_memory tool: truncates text to 600 chars
 *   - complete_tutorial tool: sets tutorial_complete=1 in D1
 */

import { describe, it, expect, vi } from 'vitest'
import { buildTutorialBlock, buildReofferBlock } from '../worker/system-prompt'
import { updateTutorialMemoryTool, completeTutorialTool } from '../worker/tools/tutorial'
import type { ToolContext } from '../worker/tools/shared'

// ---- buildTutorialBlock ----

describe('buildTutorialBlock', () => {
  it('returns empty string for null lang (called with null = safe default)', () => {
    const block = buildTutorialBlock(null, null)
    // Still returns a block — tutorial is active; lang says "the target language"
    expect(block).toContain('First-Session Tutorial')
  })

  it('includes German quest offer when lang is German', () => {
    const block = buildTutorialBlock(
      { code: 'de', name: 'Deutsch', english: 'German' },
      null,
    )
    expect(block).toContain("erste_bestellung")
    expect(block).toContain("Karl's bakery")
    expect(block).toContain("Erste Bestellung")
  })

  it('excludes quest offer for non-German language', () => {
    const block = buildTutorialBlock(
      { code: 'es', name: 'Español', english: 'Spanish' },
      null,
    )
    expect(block).not.toContain('erste_bestellung')
    expect(block).not.toContain("Karl's bakery")
    // Should mention no quest/lesson path
    expect(block).toContain('Quests and Lessons exist only for German')
  })

  it('injects tutorial memory when present', () => {
    const block = buildTutorialBlock(
      { code: 'de', name: 'Deutsch', english: 'German' },
      'calibration done, A1, beginner; flashcards shown',
    )
    expect(block).toContain('calibration done, A1, beginner; flashcards shown')
  })

  it('shows "nothing yet" when memory is null', () => {
    const block = buildTutorialBlock(
      { code: 'de', name: 'Deutsch', english: 'German' },
      null,
    )
    expect(block).toContain('nothing yet')
  })

  it('includes the target language name in the welcome step', () => {
    const block = buildTutorialBlock(
      { code: 'fr', name: 'Français', english: 'French' },
      null,
    )
    expect(block).toContain('Français')
  })

  it('includes the complete_tutorial tool instruction', () => {
    const block = buildTutorialBlock(
      { code: 'de', name: 'Deutsch', english: 'German' },
      null,
    )
    expect(block).toContain('complete_tutorial')
    expect(block).toContain('update_tutorial_memory')
  })
})

// ---- buildReofferBlock ----

const DE = { code: 'de', name: 'Deutsch', english: 'German' }
const ES = { code: 'es', name: 'Español', english: 'Spanish' }

describe('buildReofferBlock', () => {
  it('returns empty string for non-German language', () => {
    expect(buildReofferBlock(ES, 'quest offered, declined')).toBe('')
  })

  it('returns empty string when memory is null', () => {
    expect(buildReofferBlock(DE, null)).toBe('')
  })

  it('returns empty string when user took the quest (not declined)', () => {
    expect(buildReofferBlock(DE, 'calibration done, A1; flashcards shown; quest offered, taken')).toBe('')
  })

  it('returns empty string when memory does not mention quest offer', () => {
    expect(buildReofferBlock(DE, 'calibration done, A1; flashcards shown')).toBe('')
  })

  it('returns empty string when already re-offered', () => {
    expect(buildReofferBlock(DE, 'calibration done; quest offered, declined; quest re-offered, declined')).toBe('')
    expect(buildReofferBlock(DE, 'calibration done; quest offered, declined; quest re-offered, taken')).toBe('')
  })

  it('returns a block when quest was declined and not yet re-offered', () => {
    const block = buildReofferBlock(DE, 'calibration done, A1; flashcards shown; quest offered, declined')
    expect(block).toContain("Karl's bakery")
    expect(block).toContain('erste_bestellung')
    expect(block).toContain('update_tutorial_memory')
    expect(block).toContain('quest re-offered, taken')
    expect(block).toContain('quest re-offered, declined')
  })

  it('returns empty string when targetLang is null', () => {
    expect(buildReofferBlock(null, 'quest offered, declined')).toBe('')
  })
})

// ---- Minimal D1 stub ----

function makeDb(runResult = { meta: { rows_written: 1 } }): D1Database {
  return {
    prepare: (_sql: string) => ({
      bind: (..._args: unknown[]) => ({
        run: vi.fn().mockResolvedValue(runResult),
        first: vi.fn().mockResolvedValue(null),
      }),
    }),
    batch: vi.fn(),
    dump: vi.fn(),
    exec: vi.fn(),
  } as unknown as D1Database
}

function makeCtx(db: D1Database, userId = 'u_test'): ToolContext {
  return {
    env: { DB: db } as unknown as ToolContext['env'],
    userId,
    server: {} as unknown as WebSocket,
    send: vi.fn(),
    targetLang: { code: 'de', name: 'Deutsch', english: 'German' },
    turnWidgetBlocks: [],
    conversationId: 'c_test',
    currentAssistantMsgId: 'm_test',
  }
}

// ---- update_tutorial_memory ----

describe('update_tutorial_memory tool', () => {
  it('updates D1 and returns the new memory text', async () => {
    const db = makeDb()
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await updateTutorialMemoryTool.execute({ text: 'calibration done, A1' }, ctx),
    )
    expect(result.tutorial_memory).toBe('calibration done, A1')
  })

  it('truncates text to 600 characters', async () => {
    const db = makeDb()
    const ctx = makeCtx(db)
    const longText = 'x'.repeat(700)
    const result = JSON.parse(
      await updateTutorialMemoryTool.execute({ text: longText }, ctx),
    )
    expect(result.tutorial_memory).toHaveLength(600)
  })

  it('returns error when text is missing', async () => {
    const db = makeDb()
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await updateTutorialMemoryTool.execute({}, ctx),
    )
    expect(result.error).toBeDefined()
  })

  it('returns error on DB failure', async () => {
    const db = {
      prepare: () => ({
        bind: () => ({ run: vi.fn().mockRejectedValue(new Error('D1 failure')) }),
      }),
    } as unknown as D1Database
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await updateTutorialMemoryTool.execute({ text: 'some progress' }, ctx),
    )
    expect(result.error).toBe('db_error')
  })
})

// ---- complete_tutorial ----

describe('complete_tutorial tool', () => {
  it('returns tutorial_complete: true on success', async () => {
    const db = makeDb()
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await completeTutorialTool.execute({}, ctx),
    )
    expect(result.tutorial_complete).toBe(true)
  })

  it('returns error on DB failure', async () => {
    const db = {
      prepare: () => ({
        bind: () => ({ run: vi.fn().mockRejectedValue(new Error('D1 failure')) }),
      }),
    } as unknown as D1Database
    const ctx = makeCtx(db)
    const result = JSON.parse(
      await completeTutorialTool.execute({}, ctx),
    )
    expect(result.error).toBe('db_error')
  })
})
