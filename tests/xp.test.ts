/**
 * Tests for the shared XP system: level curve, award amounts, applyXp.
 *
 * Tests:
 *  1. Level curve thresholds — every boundary (1→2 through 6→7 and 7→8)
 *  2. Award amounts — base only, perfect, first-try perfect, retake (not first try)
 *  3. applyXp — single level up, multi-level crossing, no level up
 *  4. Idempotency logic (covered via computeActivityXp + applyXp; DB idempotency
 *     is tested via the unique-index constraint in migration 0053)
 */

import { describe, it, expect } from 'vitest'
import {
  xpToNextLevel,
  computeActivityXp,
  applyXp,
} from '../shared/xp'

// ---------------------------------------------------------------------------
// 1. Level curve thresholds
// ---------------------------------------------------------------------------

describe('xpToNextLevel', () => {
  it('level 1 → 50', () => {
    expect(xpToNextLevel(1)).toBe(50)
  })
  it('level 2 → 139', () => {
    expect(xpToNextLevel(2)).toBe(139)
  })
  it('level 3 → 387', () => {
    expect(xpToNextLevel(3)).toBe(387)
  })
  it('level 4 → 1077', () => {
    expect(xpToNextLevel(4)).toBe(1077)
  })
  it('level 5 → 3000', () => {
    expect(xpToNextLevel(5)).toBe(3000)
  })
  it('level 6 → 3500 (3000 + 500)', () => {
    expect(xpToNextLevel(6)).toBe(3500)
  })
  it('level 7 → 4000 (3000 + 1000)', () => {
    expect(xpToNextLevel(7)).toBe(4000)
  })
  it('level 10 → 5500 (3000 + 2500)', () => {
    expect(xpToNextLevel(10)).toBe(5500)
  })
})

// ---------------------------------------------------------------------------
// 2. Award amounts
// ---------------------------------------------------------------------------

describe('computeActivityXp', () => {
  it('imperfect score → 10 XP base only', () => {
    const r = computeActivityXp({ score: 2, total: 5, isFirstAttempt: true })
    expect(r.earned).toBe(10)
    expect(r.breakdown).toHaveLength(1)
    expect(r.breakdown[0].amount).toBe(10)
    expect(r.breakdown[0].label).toMatch(/activity completed/)
  })

  it('perfect score, first attempt → 10 + 10 + 15 = 35 XP', () => {
    const r = computeActivityXp({ score: 5, total: 5, isFirstAttempt: true })
    expect(r.earned).toBe(35)
    expect(r.breakdown).toHaveLength(3)
    const amounts = r.breakdown.map((l) => l.amount).sort((a, b) => a - b)
    expect(amounts).toEqual([10, 10, 15])
  })

  it('perfect score, retake (not first attempt) → 10 + 10 = 20 XP', () => {
    const r = computeActivityXp({ score: 5, total: 5, isFirstAttempt: false })
    expect(r.earned).toBe(20)
    expect(r.breakdown).toHaveLength(2)
    const amounts = r.breakdown.map((l) => l.amount).sort((a, b) => a - b)
    expect(amounts).toEqual([10, 10])
  })

  it('imperfect score, retake → 10 XP (no perfect, no first-try)', () => {
    const r = computeActivityXp({ score: 3, total: 5, isFirstAttempt: false })
    expect(r.earned).toBe(10)
    expect(r.breakdown).toHaveLength(1)
  })

  it('total 0 → 10 XP base only (perfect=false when total 0)', () => {
    // total=0 means isPerfect is false (guarded by total > 0)
    const r = computeActivityXp({ score: 0, total: 0, isFirstAttempt: true })
    expect(r.earned).toBe(10)
    expect(r.breakdown).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// 3. applyXp
// ---------------------------------------------------------------------------

describe('applyXp', () => {
  it('no level up — XP accumulates within current level', () => {
    const result = applyXp({ currentLevel: 1, currentXp: 20, earned: 10 })
    expect(result.oldLevel).toBe(1)
    expect(result.newLevel).toBe(1)
    expect(result.newXp).toBe(30)
    expect(result.leveledUp).toBe(false)
    expect(result.levelsGained).toBe(0)
  })

  it('single level up — crosses L1→L2 at exactly 50 XP', () => {
    const result = applyXp({ currentLevel: 1, currentXp: 45, earned: 10 })
    expect(result.newLevel).toBe(2)
    expect(result.leveledUp).toBe(true)
    expect(result.levelsGained).toBe(1)
    // leftover: 55 total, 50 threshold → 5 carry
    expect(result.newXp).toBe(5)
  })

  it('multi-level crossing — enough XP to skip several levels', () => {
    // From level 1, 0 XP, with 200 earned:
    // L1→L2: 50 needed, leftover 150
    // L2→L3: 139 needed, leftover 11
    // stays at L3 with 11 XP
    const result = applyXp({ currentLevel: 1, currentXp: 0, earned: 200 })
    expect(result.newLevel).toBe(3)
    expect(result.levelsGained).toBe(2)
    expect(result.newXp).toBe(11)
    expect(result.levelSteps.length).toBeGreaterThanOrEqual(2)
  })

  it('level steps contain the from-levels crossed during the jump', () => {
    const result = applyXp({ currentLevel: 1, currentXp: 0, earned: 200 })
    // levelSteps[i].level = the level being crossed FROM (1-indexed start)
    // Result: levels 1 and 2 were crossed; new level is 3.
    const levels = result.levelSteps.map((s) => s.level)
    expect(levels).toContain(1) // crossed from L1
    expect(levels).toContain(2) // crossed from L2
  })

  it('xpToNext reflects new level threshold', () => {
    const result = applyXp({ currentLevel: 1, currentXp: 45, earned: 10 })
    // After leveling to L2, xpToNext should be xpToNextLevel(2) = 139
    expect(result.xpToNext).toBe(xpToNextLevel(2))
  })

  it('leftover XP carries over correctly at higher levels', () => {
    // Start at level 5 with 2990 XP, earn 50 → crosses 3000 boundary
    const result = applyXp({ currentLevel: 5, currentXp: 2990, earned: 50 })
    expect(result.newLevel).toBe(6)
    expect(result.newXp).toBe(40) // 3040 - 3000 = 40
  })
})
