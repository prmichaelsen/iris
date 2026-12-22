/**
 * Running call tally behind the in-call timer and the instant "Call ended"
 * estimates (originator, 2026-12-22): the tally is kept during the call,
 * nothing is counted up at the end.
 */
import { describe, it, expect } from 'vitest'
import { createCallTracker, buildEstimate, estimateFromWall } from './live-call-estimate'

function clock() {
  let t = 1_000_000
  return { now: () => t, tick: (s: number) => { t += s * 1000 } }
}

describe('createCallTracker', () => {
  it('counts the call timer up from connect', () => {
    const c = clock()
    const tr = createCallTracker(c.now)
    expect(tr.elapsedSeconds()).toBe(0)
    c.tick(65)
    expect(tr.elapsedSeconds()).toBe(65)
  })

  it('counts pauses over 10 s as quiet time, whole, and short pauses as talking time', () => {
    const c = clock()
    const tr = createCallTracker(c.now)
    c.tick(4); tr.activity()          // 4 s pause: talking time
    c.tick(30); tr.activity()         // 30 s pause: quiet
    c.tick(6); tr.speaking(true)      // 6 s pause: talking
    c.tick(20); tr.speaking(false)    // Iris speaks 20 s: talking
    c.tick(12)                        // 12 s pause until hang-up: quiet
    const e = tr.finish(0)
    expect(e.callSeconds).toBe(72)
    expect(e.silenceMin * 60).toBe(42)
    expect(e.voiceMin * 60).toBe(30)
  })

  it('treats a long speaking stretch as activity, not quiet', () => {
    const c = clock()
    const tr = createCallTracker(c.now)
    tr.speaking(true)
    c.tick(60)
    const e = tr.finish(0)
    expect(e.silenceMin).toBe(0)
    expect(e.voiceMin).toBe(1)
  })
})

describe('buildEstimate', () => {
  it('prices talking at 20 credits a minute, quiet at 1, plus reply credits', () => {
    // The 2026-12-17 spike call: 291 s, 2.0 min quiet, replies 84 credits.
    const e = buildEstimate(291, 120, 84)
    expect(e.voiceMin).toBeCloseTo(171 / 60, 5)
    expect(e.totalCredits).toBe(Math.round((171 / 60) * 20 + 2) + 84)
  })
  it('never counts more quiet than the call', () => {
    expect(buildEstimate(30, 90, 0).silenceMin).toBe(0.5)
  })
  it('estimateFromWall treats the whole call as talking', () => {
    expect(estimateFromWall(120, 30).totalCredits).toBe(70)
  })
})
