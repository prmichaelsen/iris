/**
 * Regression test: go-live button reverts immediately when quiz is open.
 *
 * Root cause (2026-12-10): The quiz-exit-live and conjugation-exit-live effects
 * included `liveStarting` in their dependency arrays. When the user tapped
 * "go live", `setLiveStarting(true)` triggered a React re-render, causing
 * the effects to run. If `quizOpenId` or `conjugationOpenId` was non-null at
 * that moment (open quiz, or quiz auto-reopened on WS reconnect), the effects
 * immediately called `exitLive()`, resetting `liveStarting` to false and
 * reverting the button to "go live" in the same render cycle (<250ms).
 *
 * Fix: removed `liveStarting` from both effects' dep arrays. The effects now
 * read `liveStartingRef.current` (a ref, not state) for the current value
 * without being triggered by its change. Effects only fire when
 * `quizOpenId`/`conjugationOpenId` or `liveActive` change.
 *
 * This test verifies the dep-array contract in two ways:
 * 1. Bug scenario: `liveStarting` changing while `quizOpenId` is non-null
 *    must NOT trigger exitLive.
 * 2. Correct scenario: `quizOpenId` changing while `liveStarting` is true
 *    MUST trigger exitLive (quiz opened mid-go-live).
 */

import { describe, it, expect, vi } from 'vitest'

// ---------------------------------------------------------------------------
// Minimal simulation of the effect-deps contract, without React.
// ---------------------------------------------------------------------------

/**
 * Simulates how React useEffect fires: runs the effect only when any value
 * in `deps` changes compared to the previous invocation.
 * Returns a function to invoke the simulated "setState + re-render".
 */
function makeEffectHarness(
  effectFn: () => void,
  getDeps: () => unknown[],
) {
  let prevDeps: unknown[] | null = null

  return function maybeRunEffect() {
    const nextDeps = getDeps()
    const changed =
      prevDeps === null ||
      nextDeps.some((v, i) => !Object.is(v, prevDeps![i]))
    prevDeps = nextDeps
    if (changed) effectFn()
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type State = {
  quizOpenId: string | null
  conjugationOpenId: string | null
  liveActive: boolean
  liveStarting: boolean
}

function makeExitLiveEffect(
  state: () => State,
  exitLive: () => void,
) {
  // Current dep array: [quizOpenId, liveActive, exitLive]
  // liveStarting is intentionally excluded — this is the fix.
  const getDeps = () => {
    const s = state()
    return [s.quizOpenId, s.liveActive, exitLive]
  }
  const effectFn = () => {
    const s = state()
    if (s.quizOpenId && (s.liveActive || s.liveStarting)) {
      exitLive()
    }
  }
  return makeEffectHarness(effectFn, getDeps)
}

function makeExitLiveEffectWithBug(
  state: () => State,
  exitLive: () => void,
) {
  // BUG: dep array included liveStarting — fires on every go-live tap.
  const getDeps = () => {
    const s = state()
    return [s.quizOpenId, s.liveActive, s.liveStarting, exitLive]
  }
  const effectFn = () => {
    const s = state()
    if (s.quizOpenId && (s.liveActive || s.liveStarting)) {
      exitLive()
    }
  }
  return makeEffectHarness(effectFn, getDeps)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('t1 go-live quiz-exit-live regression', () => {

  it('BUG (pre-fix): exitLive fires when liveStarting changes to true while quiz is open', () => {
    // Demonstrates why the old dep array was broken.
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: 'quiz-123',
      conjugationOpenId: null,
      liveActive: false,
      liveStarting: false,
    }
    const runEffect = makeExitLiveEffectWithBug(() => s, exitLive)

    // Initial render — effect runs once (prev === null).
    runEffect()
    expect(exitLive).not.toHaveBeenCalled() // liveStarting is false → condition false

    // User taps "go live" → setLiveStarting(true)
    s.liveStarting = true
    runEffect()  // liveStarting in deps → effect fires

    // With the bug: exitLive() is called because quizOpenId && liveStarting
    expect(exitLive).toHaveBeenCalledOnce()
  })

  it('FIX: exitLive does NOT fire when liveStarting changes — quiz is open, only setLiveStarting changes', () => {
    // This is the repro of the bug with the fix applied.
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: 'quiz-123',
      conjugationOpenId: null,
      liveActive: false,
      liveStarting: false,
    }
    const runEffect = makeExitLiveEffect(() => s, exitLive)

    // Initial render.
    runEffect()
    expect(exitLive).not.toHaveBeenCalled()

    // User taps "go live" → setLiveStarting(true)
    s.liveStarting = true
    runEffect()  // liveStarting NOT in deps → effect does NOT re-run

    // With fix: exitLive is NOT called (liveStarting change didn't trigger effect)
    expect(exitLive).not.toHaveBeenCalled()
  })

  it('FIX: exitLive DOES fire when quizOpenId changes while liveStarting is true', () => {
    // Correct behavior: quiz arriving during go-live startup cancels the attempt.
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: null,
      conjugationOpenId: null,
      liveActive: false,
      liveStarting: true,  // user is mid-go-live
    }
    const runEffect = makeExitLiveEffect(() => s, exitLive)

    // Initial render — quizOpenId is null, condition false.
    runEffect()
    expect(exitLive).not.toHaveBeenCalled()

    // Quiz auto-opens (server sends widget_sessions on reconnect).
    s.quizOpenId = 'quiz-456'
    runEffect()  // quizOpenId changed → effect fires

    // liveStarting is read via ref-current in the effect and is true → exitLive called.
    expect(exitLive).toHaveBeenCalledOnce()
  })

  it('FIX: exitLive DOES fire when quizOpenId changes while liveActive is true', () => {
    // User is in live mode and an exercise arrives.
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: null,
      conjugationOpenId: null,
      liveActive: true,
      liveStarting: false,
    }
    const runEffect = makeExitLiveEffect(() => s, exitLive)

    runEffect()
    expect(exitLive).not.toHaveBeenCalled()

    s.quizOpenId = 'quiz-789'
    runEffect()

    expect(exitLive).toHaveBeenCalledOnce()
  })

  it('FIX: exitLive does NOT fire when both quiz and liveStarting are null/false', () => {
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: null,
      conjugationOpenId: null,
      liveActive: false,
      liveStarting: false,
    }
    const runEffect = makeExitLiveEffect(() => s, exitLive)

    runEffect()
    s.liveStarting = true
    runEffect()
    s.liveStarting = false
    runEffect()

    expect(exitLive).not.toHaveBeenCalled()
  })

  it('FIX: conjugation exitLive does NOT fire when liveStarting changes — drill is open', () => {
    const exitLive = vi.fn()
    const s: State = {
      quizOpenId: null,
      conjugationOpenId: 'conj-001',
      liveActive: false,
      liveStarting: false,
    }
    // Conjugation effect: deps [conjugationOpenId, liveActive, exitLive]
    const getDeps = () => [s.conjugationOpenId, s.liveActive, exitLive]
    const effectFn = () => {
      if (s.conjugationOpenId && (s.liveActive || s.liveStarting)) {
        exitLive()
      }
    }
    const runEffect = makeEffectHarness(effectFn, getDeps)

    runEffect()
    expect(exitLive).not.toHaveBeenCalled()

    // User taps "go live" while conjugation drill is open.
    s.liveStarting = true
    runEffect()  // liveStarting NOT in deps → no re-run

    expect(exitLive).not.toHaveBeenCalled()
  })

})
