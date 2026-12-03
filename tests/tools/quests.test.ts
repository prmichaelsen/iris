import { describe, it, expect, beforeEach } from 'vitest'
import { questsTool } from '../../worker/tools/quests'
import {
  createGamificationDb,
  seedGamification,
  unlockRegion,
  makeCtx,
  getRawDb,
} from '../helpers/gamification-mock'

describe('quests tool', () => {
  let db: D1Database
  let ctx: any

  beforeEach(() => {
    db = createGamificationDb()
    seedGamification(db, 'test-user')
    ctx = makeCtx(db, 'test-user')
  })

  describe('action: list', () => {
    it('returns all characters as quests', async () => {
      const result = JSON.parse(await questsTool.execute({ action: 'list' }, ctx))
      expect(result.success).toBe(true)
      expect(result.total).toBe(8)
      expect(result.available_count).toBe(1) // only Berlin is unlocked
    })

    it('filters by region_id', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'list', region_id: 'berlin' }, ctx),
      )
      expect(result.total).toBe(1)
      expect(result.quests[0].region_id).toBe('berlin')
    })

    it('marks locked-region quests unavailable', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'list', region_id: 'bavaria' }, ctx),
      )
      expect(result.total).toBe(1)
      expect(result.quests[0].available).toBe(false)
    })
  })

  describe('action: activate', () => {
    // Bug 3 regression: activating a quest must send character_state with the
    // quest character's ID so the client flushes the current-speaker bubble
    // and switches to the quest character.
    it('sends character_state event with quest character after activate', async () => {
      const events: Array<Record<string, unknown>> = []
      const spyCtx = { ...ctx, send: (payload: Record<string, unknown>) => events.push(payload) }
      await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, spyCtx)
      const charStateEvent = events.find((e) => e.type === 'character_state')
      expect(charStateEvent).toBeDefined()
      expect(charStateEvent?.character_id).toBe('char_berlin')
      expect(typeof charStateEvent?.voice_id).toBe('string')
      expect(charStateEvent?.quest_id).toBeTruthy()
    })

    it('activates quest for unlocked region, returns intro text and character info', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx),
      )
      expect(result.success).toBe(true)
      expect(result.quest_activated).toBe('char_berlin')
      expect(result.character.voice_id).toBe('berlin_voice')
      expect(result.character.region).toBe('berlin')
      expect(result.intro_text).toContain('Char_Berlin')
      expect(result.interaction_id).toBeTruthy()
      expect(result.grading_weights).toMatchObject({ vocabulary: 0.4 })
    })

    it('creates interaction record and relationship row atomically', async () => {
      await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx)
      const raw = getRawDb(db)
      const interactions = raw
        .prepare(`SELECT * FROM character_interactions WHERE character_id = 'char_berlin'`)
        .all()
      expect(interactions).toHaveLength(1)
      const rel = raw
        .prepare(
          `SELECT * FROM user_character_relationships WHERE user_id = 'test-user' AND character_id = 'char_berlin'`,
        )
        .get() as any
      expect(rel.interactions_count).toBe(1)
    })

    it('fails when region is locked (sequential-region-enforcement: Bavaria requires Berlin)', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'activate', quest_id: 'char_bavaria' }, ctx),
      )
      expect(result.error).toBeDefined()
      expect(result.error.code).toBe('REGION_LOCKED')
      expect(result.error.message).toMatch(/Bayern|must be unlocked/)
    })

    it('allows Bavaria activation once its region is unlocked', async () => {
      unlockRegion(db, 'test-user', 'region_bavaria')
      const result = JSON.parse(
        await questsTool.execute({ action: 'activate', quest_id: 'char_bavaria' }, ctx),
      )
      expect(result.success).toBe(true)
    })

    it('returns NOT_FOUND for invalid quest_id', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'activate', quest_id: 'does_not_exist' }, ctx),
      )
      expect(result.error.code).toBe('NOT_FOUND')
    })

    it('returns INVALID_INPUT when quest_id missing', async () => {
      const result = JSON.parse(await questsTool.execute({ action: 'activate' }, ctx))
      expect(result.error.code).toBe('INVALID_INPUT')
    })
  })

  describe('action: complete', () => {
    beforeEach(async () => {
      // Activate first so there is an interaction to complete
      await questsTool.execute({ action: 'activate', quest_id: 'char_berlin' }, ctx)
    })

    // Bug 2 regression: speaker label stuck on Karl after quest ends.
    // After completeQuest the client must receive character_state{iris} and
    // D1 sessions must reflect active_character='iris' so that a WS reconnect
    // sends the correct initial character_state to the client.
    it('sends character_state{iris} event after completing quest', async () => {
      const events: Array<Record<string, unknown>> = []
      const spyCtx = { ...ctx, send: (payload: Record<string, unknown>) => events.push(payload) }
      await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, spyCtx)
      const charStateEvent = events.find((e) => e.type === 'character_state')
      expect(charStateEvent).toBeDefined()
      expect(charStateEvent?.character_id).toBe('iris')
      expect(charStateEvent?.quest_id).toBeNull()
    })

    it('restores D1 session to Iris and clears active_quest after completing quest', async () => {
      await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, ctx)
      const raw = getRawDb(db)
      const session = raw
        .prepare(`SELECT active_character, active_quest FROM sessions WHERE user_id = 'test-user'`)
        .get() as any
      expect(session.active_character).toBe('iris')
      expect(session.active_quest).toBeNull()
    })

    it('returns debrief text and relationship_delta', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, ctx),
      )
      expect(result.success).toBe(true)
      expect(result.quest_completed).toBe('char_berlin')
      expect(result.debrief_text).toContain('Char_Berlin')
      expect(typeof result.relationship_delta).toBe('number')
      // With no ANTHROPIC_API_KEY set in tests, completeQuest applies the
      // neutral 5/10 fallback per spec R17. calculateRelationshipDelta(5)
      // returns +2 ("rough" tier), and overall_score * 10 = 50.
      expect(result.relationship_delta).toBe(2)
      expect(result.conversation_score).toBe(50)
      expect(result.overall_score).toBe(5)
    })

    it('updates relationship level by delta', async () => {
      await questsTool.execute({ action: 'complete', quest_id: 'char_berlin' }, ctx)
      const raw = getRawDb(db)
      const rel = raw
        .prepare(
          `SELECT relationship_level FROM user_character_relationships WHERE character_id = 'char_berlin'`,
        )
        .get() as any
      expect(rel.relationship_level).toBe(2)
    })

    it('succeeds silently when no active conversation exists (no-op, not an error)', async () => {
      // Changed 2026-12-03: quests:complete with no active quest is a no-op, not an error.
      // The model may call complete before or after a quest, and callers should not see
      // a red "Could not end quest" badge in those cases.
      unlockRegion(db, 'test-user', 'region_hamburg')
      const result = JSON.parse(
        await questsTool.execute({ action: 'complete', quest_id: 'char_hamburg' }, ctx),
      )
      expect(result.success).toBe(true)
      expect(result.skipped).toBe(true)
      expect(result.error).toBeUndefined()
    })

    it('returns INVALID_INPUT when quest_id missing', async () => {
      const result = JSON.parse(await questsTool.execute({ action: 'complete' }, ctx))
      expect(result.error.code).toBe('INVALID_INPUT')
    })
  })

  describe('action: details', () => {
    it('returns full quest info with history', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'details', quest_id: 'char_berlin' }, ctx),
      )
      expect(result.success).toBe(true)
      expect(result.quest.quest_id).toBe('char_berlin')
      expect(result.quest.voice_id).toBe('berlin_voice')
      expect(result.quest.available).toBe(true)
      expect(Array.isArray(result.history)).toBe(true)
    })

    it('returns NOT_FOUND for invalid quest_id', async () => {
      const result = JSON.parse(
        await questsTool.execute({ action: 'details', quest_id: 'nope' }, ctx),
      )
      expect(result.error.code).toBe('NOT_FOUND')
    })

    it('returns INVALID_INPUT when quest_id missing', async () => {
      const result = JSON.parse(await questsTool.execute({ action: 'details' }, ctx))
      expect(result.error.code).toBe('INVALID_INPUT')
    })
  })

  describe('invalid action', () => {
    it('returns INVALID_ACTION', async () => {
      const result = JSON.parse(await questsTool.execute({ action: 'mystery' }, ctx))
      expect(result.error.code).toBe('INVALID_ACTION')
    })
  })

  describe('tool registration', () => {
    it('has name "quests"', () => {
      expect(questsTool.tool.name).toBe('quests')
    })
    it('exposes list/activate/complete/details actions', () => {
      const schema = questsTool.tool.input_schema as any
      expect(schema.properties.action.enum).toEqual([
        'list',
        'activate',
        'complete',
        'details',
      ])
    })
  })
})
