/**
 * Shared XP and level-curve utilities.
 * Importable by both client (browser) and worker (Cloudflare Worker).
 *
 * Level curve from the product spec (2026-12-07):
 *   1→2: 50 XP
 *   2→3: 139
 *   3→4: 387
 *   4→5: 1,077
 *   5→6: 3,000
 *   then linear +500 per level: 6→7 3500, 7→8 4000, …
 */

/** XP needed to advance from level `level` to `level + 1`. */
export function xpToNextLevel(level: number): number {
  if (level <= 0) return 50
  if (level === 1) return 50
  if (level === 2) return 139
  if (level === 3) return 387
  if (level === 4) return 1077
  if (level === 5) return 3000
  // Level 6+: linear, +500 per level (6→7 = 3500, 7→8 = 4000, …)
  return 3000 + (level - 5) * 500
}

export interface XpBreakdownLine {
  amount: number
  label: string
}

export interface XpAward {
  /** Total XP earned this activity. */
  earned: number
  breakdown: XpBreakdownLine[]
}

/**
 * Compute XP to award for one activity session.
 *
 * Rules (from spec 2026-12-07):
 *   - 10 XP base for finishing the activity
 *   - +10 if perfect score (all correct)
 *   - +15 if perfect score AND first attempt of this activity
 *   - Total possible on first perfect: 10 + 10 + 15 = 35
 */
export function computeActivityXp(params: {
  score: number
  total: number
  isFirstAttempt: boolean
}): XpAward {
  const { score, total, isFirstAttempt } = params
  const lines: XpBreakdownLine[] = []

  // Base: activity completed
  lines.push({ amount: 10, label: 'activity completed' })

  // Perfect score bonus
  const isPerfect = total > 0 && score === total
  if (isPerfect) {
    lines.push({ amount: 10, label: 'perfect score' })
    if (isFirstAttempt) {
      lines.push({ amount: 15, label: 'perfect on the first try' })
    }
  }

  const earned = lines.reduce((s, l) => s + l.amount, 0)
  return { earned, breakdown: lines }
}

export interface XpApplyResult {
  /** Level before awarding XP. */
  oldLevel: number
  /** Level after awarding XP. */
  newLevel: number
  /** XP in current level before awarding (clamped to [0, xpToNextLevel(oldLevel))). */
  oldXp: number
  /** XP in current level after awarding. */
  newXp: number
  /** XP needed to reach next level from newLevel. */
  xpToNext: number
  /** Whether the level changed. */
  leveledUp: boolean
  /** Number of levels gained. */
  levelsGained: number
  /** Intermediate level states for multi-level animations.
   *  Each entry is the XP state at the END of filling that level's bar.
   *  Only populated when levelsGained > 0.
   */
  levelSteps: Array<{ level: number; xpToNext: number }>
}

/**
 * Apply `earned` XP to a user at `(currentLevel, currentXp)` and return
 * the new state plus animation data.
 */
export function applyXp(params: {
  currentLevel: number
  currentXp: number
  earned: number
}): XpApplyResult {
  let { currentLevel, currentXp, earned } = params
  const oldLevel = currentLevel
  const oldXp = currentXp
  const levelSteps: Array<{ level: number; xpToNext: number }> = []

  currentXp += earned

  // Handle level-ups (loop so multi-level jumps work correctly)
  while (currentXp >= xpToNextLevel(currentLevel)) {
    levelSteps.push({ level: currentLevel, xpToNext: xpToNextLevel(currentLevel) })
    currentXp -= xpToNextLevel(currentLevel)
    currentLevel += 1
  }

  return {
    oldLevel,
    newLevel: currentLevel,
    oldXp,
    newXp: currentXp,
    xpToNext: xpToNextLevel(currentLevel),
    leveledUp: currentLevel > oldLevel,
    levelsGained: currentLevel - oldLevel,
    levelSteps,
  }
}
