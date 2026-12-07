/**
 * Server-side XP awarding: idempotent insert + user_progress update.
 */
import { xpToNextLevel, applyXp, type XpBreakdownLine } from '../shared/xp'
import { newId, nowSec } from './auth'

export interface XpAwardResult {
  /** XP lines actually inserted this call (not de-duped). */
  earned: number
  breakdown: XpBreakdownLine[]
  oldLevel: number
  newLevel: number
  oldXp: number
  newXp: number
  xpToNext: number
  leveledUp: boolean
  levelsGained: number
  levelSteps: Array<{ level: number; xpToNext: number }>
}

/**
 * Award XP from multiple breakdown lines idempotently.
 *
 * Uses INSERT OR IGNORE so a duplicate (user+source+reason) is a no-op.
 * Only actually-inserted rows affect user_progress.
 *
 * Returns the resulting XP state so the caller can embed it in the
 * widget_result message for the client.
 */
export async function awardActivityXp(
  db: D1Database,
  userId: string,
  widgetId: string,
  breakdown: XpBreakdownLine[],
): Promise<XpAwardResult> {
  const now = nowSec()

  // Attempt to insert each line; collect those that actually landed.
  const inserted: XpBreakdownLine[] = []
  for (const line of breakdown) {
    const reason = labelToReason(line.label)
    const id = newId()
    const result = await db
      .prepare(
        `INSERT OR IGNORE INTO xp_events
           (id, user_id, source_type, source_id, amount, reason, created_at)
         VALUES (?, ?, 'activity', ?, ?, ?, ?)`,
      )
      .bind(id, userId, widgetId, line.amount, reason, now)
      .run()
    if (result.meta?.changes && result.meta.changes > 0) {
      inserted.push(line)
    }
  }

  const earned = inserted.reduce((s, l) => s + l.amount, 0)

  // Read current state before updating (needed for applyXp)
  const current = await db
    .prepare(`SELECT level, xp_current FROM user_progress WHERE user_id = ?`)
    .bind(userId)
    .first<{ level: number; xp_current: number }>()

  const currentLevel = current?.level ?? 1
  const currentXp = current?.xp_current ?? 0

  const applied = applyXp({ currentLevel, currentXp, earned })

  if (earned > 0) {
    await db
      .prepare(
        `UPDATE user_progress
         SET level = ?, xp_current = ?, xp_to_next_level = ?
         WHERE user_id = ?`,
      )
      .bind(applied.newLevel, applied.newXp, applied.xpToNext, userId)
      .run()
  }

  return {
    earned,
    breakdown: inserted,
    oldLevel: applied.oldLevel,
    newLevel: applied.newLevel,
    oldXp: applied.oldXp,
    newXp: applied.newXp,
    xpToNext: applied.xpToNext,
    leveledUp: applied.leveledUp,
    levelsGained: applied.levelsGained,
    levelSteps: applied.levelSteps,
  }
}

/**
 * Award XP for quest completion (idempotent per quest_id+reason).
 *
 * Returns 0 earned and reports the quest type if no mapping exists
 * (the spec says don't invent types — award nothing and report).
 */
export async function awardQuestXp(
  db: D1Database,
  userId: string,
  questId: string,
  questCategory: string,
): Promise<XpAwardResult & { unmapped?: string }> {
  const amount = QUEST_CATEGORY_XP[questCategory] ?? 0
  const reason = `quest_${questCategory}`

  if (amount === 0) {
    // No XP for this category yet — read current state for consistent return
    const current = await db
      .prepare(`SELECT level, xp_current FROM user_progress WHERE user_id = ?`)
      .bind(userId)
      .first<{ level: number; xp_current: number }>()
    const level = current?.level ?? 1
    const xp = current?.xp_current ?? 0
    return {
      earned: 0,
      breakdown: [],
      oldLevel: level,
      newLevel: level,
      oldXp: xp,
      newXp: xp,
      xpToNext: xpToNextLevel(level),
      leveledUp: false,
      levelsGained: 0,
      levelSteps: [],
      unmapped: questCategory,
    }
  }

  const now = nowSec()
  const id = newId()
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO xp_events
         (id, user_id, source_type, source_id, amount, reason, created_at)
       VALUES (?, ?, 'quest', ?, ?, ?, ?)`,
    )
    .bind(id, userId, questId, amount, reason, now)
    .run()

  const earned =
    result.meta?.changes && result.meta.changes > 0 ? amount : 0

  const current = await db
    .prepare(`SELECT level, xp_current FROM user_progress WHERE user_id = ?`)
    .bind(userId)
    .first<{ level: number; xp_current: number }>()

  const currentLevel = current?.level ?? 1
  const currentXp = current?.xp_current ?? 0
  const applied = applyXp({ currentLevel, currentXp, earned })

  if (earned > 0) {
    await db
      .prepare(
        `UPDATE user_progress
         SET level = ?, xp_current = ?, xp_to_next_level = ?
         WHERE user_id = ?`,
      )
      .bind(applied.newLevel, applied.newXp, applied.xpToNext, userId)
      .run()
  }

  return {
    earned,
    breakdown: earned > 0 ? [{ amount, label: `quest completed (${questCategory})` }] : [],
    oldLevel: applied.oldLevel,
    newLevel: applied.newLevel,
    oldXp: applied.oldXp,
    newXp: applied.newXp,
    xpToNext: applied.xpToNext,
    leveledUp: applied.leveledUp,
    levelsGained: applied.levelsGained,
    levelSteps: applied.levelSteps,
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Map human-readable breakdown labels to canonical reason strings. */
function labelToReason(label: string): string {
  if (label === 'activity completed') return 'base'
  if (label === 'perfect score') return 'perfect'
  if (label.includes('first try') || label.includes('first attempt')) return 'first_try'
  // Quest labels: 'quest completed (daily)' → 'quest_daily'
  const questMatch = /quest completed \((.+)\)/.exec(label)
  if (questMatch) return `quest_${questMatch[1]}`
  return label.replace(/\s+/g, '_').toLowerCase().slice(0, 40)
}

/**
 * XP amounts per quest category.
 *
 * The spec says: daily 50, weekly 200, regional 150.
 * Existing category enum: skill, achievement, streak, hidden, lesson,
 * cultural, meta, narrative.
 *
 * None of the existing categories map unambiguously to daily/weekly/regional,
 * so this table starts empty. The originator or a future spec amendment
 * can add mappings here without changing the award path.
 *
 * To add a mapping: add `category: xpAmount` pairs below.
 */
const QUEST_CATEGORY_XP: Record<string, number> = {
  // Intentionally empty — awaiting spec mapping decision.
  // Examples (once approved):
  //   streak: 50,      // daily
  //   meta: 200,       // weekly
  //   cultural: 150,   // regional
}
