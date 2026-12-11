/**
 * Regression tests for the translate quiz Checking… hang (commit 3a3b263).
 *
 * Three bugs were fixed:
 *
 * Bug 3 — Timer reset: the 20s grading timeout useEffect depended on
 * perItemResults (the inner Map<itemId, result> for the whole quiz).
 * perItemResults changes reference on every widget_item_graded for ANY
 * item. So when the user was waiting on item 4, items 1–3 arriving reset
 * the 20s clock. The user could wait indefinitely.
 *
 * Fix: split into two effects:
 *   - Timer-start: deps = [item_id, kind]  (no perItemResults)
 *   - Cancel: deps = [perItemResults, item_id, kind]  (cancels when result arrives)
 *
 * Bug 4 — Error verdict: if the server's handleWidgetAnswer threw (D1 write
 * failure, grading exception), the exception was silently swallowed by a
 * void-called onMessage handler. No widget_item_graded was ever broadcast.
 * Fix: wrap in try-catch; on error, broadcast verdict='error'. The client
 * maps verdict='error' to the same retry UI as a client timeout (timedOut=true).
 *
 * This file also covers the gradingData forwarding fix (Bug 2):
 * translate items now receive token-highlight fields and also_correct in
 * gradeWidgetItem's returned gradingData.
 */

import { describe, it, expect, vi } from 'vitest'
import { gradeWidgetItem } from '../worker/widget-helpers'
import type { QuizItemSpec } from '../shared/types/widgets'

// ---------------------------------------------------------------------------
// Effect-harness helper (same pattern as t1-go-live-quiz-exit-live-regression)
// ---------------------------------------------------------------------------

/**
 * Minimal simulation of React useEffect: runs the effect only when deps change.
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
// Bug 3: timer-start effect — perItemResults excluded on purpose
// ---------------------------------------------------------------------------

/**
 * Simulates the BUGGY timer-start effect (pre-fix):
 * deps = [item_id, kind, perItemResults]
 * perItemResults in deps causes timer to reset when any item is graded.
 */
function makeBuggyTimerStartEffect(
  state: () => { itemId: string | null; kind: string | null; perItemResults: Map<string, unknown> | undefined },
  startTimer: () => void,
) {
  const getDeps = () => {
    const s = state()
    return [s.itemId, s.kind, s.perItemResults]  // BUG: perItemResults included
  }
  const effectFn = () => {
    const s = state()
    if (!s.itemId || s.kind !== 'translate') return
    if (s.perItemResults?.get(s.itemId)) return  // already graded
    startTimer()
  }
  return makeEffectHarness(effectFn, getDeps)
}

/**
 * Simulates the FIXED timer-start effect (post-fix):
 * deps = [item_id, kind]
 * perItemResults accessed via ref to avoid adding it to deps.
 */
function makeFixedTimerStartEffect(
  state: () => { itemId: string | null; kind: string | null; perItemResults: Map<string, unknown> | undefined },
  startTimer: () => void,
) {
  const getDeps = () => {
    const s = state()
    return [s.itemId, s.kind]  // FIX: perItemResults excluded
  }
  const effectFn = () => {
    const s = state()
    if (!s.itemId || s.kind !== 'translate') return
    // Read via ref-equivalent: use current state at effect time, not in deps
    if (state().perItemResults?.get(s.itemId)) return  // already graded
    startTimer()
  }
  return makeEffectHarness(effectFn, getDeps)
}

/**
 * Simulates the cancel-on-result effect:
 * deps = [perItemResults, item_id, kind]
 * Clears the timer when the current item's result arrives.
 */
function makeCancelOnResultEffect(
  state: () => { itemId: string | null; kind: string | null; perItemResults: Map<string, unknown> | undefined },
  clearTimer: () => void,
) {
  const getDeps = () => {
    const s = state()
    return [s.perItemResults, s.itemId, s.kind]
  }
  const effectFn = () => {
    const s = state()
    if (!s.itemId || s.kind !== 'translate') return
    if (!s.perItemResults?.get(s.itemId)) return  // no result yet
    clearTimer()
  }
  return makeEffectHarness(effectFn, getDeps)
}

// ---------------------------------------------------------------------------
// Bug 3 tests
// ---------------------------------------------------------------------------

describe('translate quiz timer — Bug 3: unrelated grade must not reset timer', () => {
  it('BUG (pre-fix): timer restarts when an unrelated item gets graded', () => {
    // Demonstrates why including perItemResults in deps is broken.
    const startTimer = vi.fn()
    // current item is item4 (translate, no result yet)
    const perItemResults = new Map<string, unknown>()
    const s = { itemId: 'item4', kind: 'translate', perItemResults }

    const runEffect = makeBuggyTimerStartEffect(() => s, startTimer)

    // Initial render: item4 is picked, translate item, no result → timer starts
    runEffect()
    expect(startTimer).toHaveBeenCalledOnce()

    // item1 gets graded → perItemResults reference changes (new Map copy)
    s.perItemResults = new Map(perItemResults).set('item1', { verdict: 'correct' })
    runEffect()  // BUG: perItemResults in deps → effect fires again
    // item4 still not graded → startTimer is called again (clock reset!)
    expect(startTimer).toHaveBeenCalledTimes(2)
  })

  it('FIX: timer does NOT restart when an unrelated item gets graded', () => {
    const startTimer = vi.fn()
    const perItemResults = new Map<string, unknown>()
    const s = { itemId: 'item4', kind: 'translate', perItemResults }

    const runEffect = makeFixedTimerStartEffect(() => s, startTimer)

    // Initial render: timer starts
    runEffect()
    expect(startTimer).toHaveBeenCalledOnce()

    // item1 gets graded → perItemResults reference changes
    s.perItemResults = new Map(perItemResults).set('item1', { verdict: 'correct' })
    runEffect()  // FIX: perItemResults NOT in deps → effect does NOT re-run
    // Timer is NOT restarted
    expect(startTimer).toHaveBeenCalledOnce()
  })

  it('FIX: timer DOES cancel when the current item itself gets graded', () => {
    const clearTimer = vi.fn()
    const perItemResults = new Map<string, unknown>()
    const s = { itemId: 'item4', kind: 'translate', perItemResults }

    const runCancelEffect = makeCancelOnResultEffect(() => s, clearTimer)

    // No result yet — cancel effect runs but does not clear
    runCancelEffect()
    expect(clearTimer).not.toHaveBeenCalled()

    // item4's result arrives
    s.perItemResults = new Map(perItemResults).set('item4', { verdict: 'wrong' })
    runCancelEffect()  // perItemResults changed → cancel effect fires
    expect(clearTimer).toHaveBeenCalledOnce()
  })

  it('FIX: a 5-item quiz with 3 unrelated grades does not reset the timer at all', () => {
    const startTimer = vi.fn()
    const perItemResults = new Map<string, unknown>()
    const s = { itemId: 'item5', kind: 'translate', perItemResults }

    const runEffect = makeFixedTimerStartEffect(() => s, startTimer)

    // User submits item5; timer starts
    runEffect()
    expect(startTimer).toHaveBeenCalledOnce()

    // Items 1, 2, 3 grade arrive (all different items, perItemResults updates 3×)
    s.perItemResults = new Map([['item1', { verdict: 'correct' }]])
    runEffect()
    s.perItemResults = new Map([['item1', { verdict: 'correct' }], ['item2', { verdict: 'wrong' }]])
    runEffect()
    s.perItemResults = new Map([
      ['item1', { verdict: 'correct' }],
      ['item2', { verdict: 'wrong' }],
      ['item3', { verdict: 'correct' }],
    ])
    runEffect()

    // After 3 unrelated grades, timer was started exactly once
    expect(startTimer).toHaveBeenCalledOnce()
  })
})

// ---------------------------------------------------------------------------
// Bug 4 tests: verdict='error' maps to timedOut=true
// ---------------------------------------------------------------------------

/**
 * Simulates the timedOut flag computation from QuizFullScreen.
 * This is the pure-logic extract of:
 *   const timedOut = gradeTimedOut.has(item.item_id) || serverResult?.verdict === 'error'
 */
function computeTimedOut(
  gradeTimedOut: Set<string>,
  itemId: string,
  serverResult: { verdict: string } | undefined,
): boolean {
  return gradeTimedOut.has(itemId) || serverResult?.verdict === 'error'
}

describe('translate quiz — Bug 4: verdict=error maps to timedOut=true', () => {
  it('a server error verdict immediately triggers the retry UI', () => {
    const gradeTimedOut = new Set<string>()
    const serverResult = { verdict: 'error' }
    // item is NOT in gradeTimedOut (client timer has not fired)
    // but server returned error → user gets retry immediately
    const timedOut = computeTimedOut(gradeTimedOut, 'item4', serverResult)
    expect(timedOut).toBe(true)
  })

  it('no retry UI when neither timeout nor error verdict', () => {
    const gradeTimedOut = new Set<string>()
    const timedOut = computeTimedOut(gradeTimedOut, 'item4', undefined)
    expect(timedOut).toBe(false)
  })

  it('client timeout (no server reply) also shows retry UI', () => {
    const gradeTimedOut = new Set(['item4'])
    const timedOut = computeTimedOut(gradeTimedOut, 'item4', undefined)
    expect(timedOut).toBe(true)
  })

  it('correct verdict does not trigger retry UI', () => {
    const gradeTimedOut = new Set<string>()
    const serverResult = { verdict: 'correct' }
    const timedOut = computeTimedOut(gradeTimedOut, 'item4', serverResult)
    expect(timedOut).toBe(false)
  })

  it('wrong verdict does not trigger retry UI (wrong verdict shows Leider falsch., not retry)', () => {
    const gradeTimedOut = new Set<string>()
    const serverResult = { verdict: 'wrong' }
    const timedOut = computeTimedOut(gradeTimedOut, 'item4', serverResult)
    expect(timedOut).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Bug 1 tests: feedbackText for translate+wrong
// ---------------------------------------------------------------------------

/**
 * Simulates the feedbackText logic from QuizFullScreen for translate items.
 *
 *   feedbackText = serverResult
 *     ? (serverResult.verdict === 'correct' ? 'Richtig!'
 *       : serverResult.verdict === 'almost' ? 'Fast! Alles andere stimmt.'
 *       : item.kind === 'translate' ? 'Leider falsch.'
 *       : getFeedback(item, picked))
 *     : getFeedback(item, picked)
 */
function computeFeedbackText(
  serverResult: { verdict: string } | undefined,
  itemKind: string,
): string {
  if (!serverResult) return 'Checking…'  // placeholder, no server result
  if (serverResult.verdict === 'correct') return 'Richtig!'
  if (serverResult.verdict === 'almost') return 'Fast! Alles andere stimmt.'
  if (itemKind === 'translate') return 'Leider falsch.'
  return 'Checking…'  // non-translate wrong uses dynamic feedback
}

describe('translate quiz — Bug 1: feedback text for wrong verdict', () => {
  it('FIX: translate + wrong verdict shows "Leider falsch." not "Checking…"', () => {
    const feedbackText = computeFeedbackText({ verdict: 'wrong' }, 'translate')
    expect(feedbackText).toBe('Leider falsch.')
    expect(feedbackText).not.toBe('Checking…')
  })

  it('translate + correct verdict shows Richtig!', () => {
    const feedbackText = computeFeedbackText({ verdict: 'correct' }, 'translate')
    expect(feedbackText).toBe('Richtig!')
  })

  it('translate + almost verdict shows Fast!...', () => {
    const feedbackText = computeFeedbackText({ verdict: 'almost' }, 'translate')
    expect(feedbackText).toBe('Fast! Alles andere stimmt.')
  })

  it('translate + no server result stays at Checking…', () => {
    const feedbackText = computeFeedbackText(undefined, 'translate')
    expect(feedbackText).toBe('Checking…')
  })
})

// ---------------------------------------------------------------------------
// Bug 2 tests: gradeWidgetItem for translate — also_correct + token highlights
// ---------------------------------------------------------------------------

/** Build a minimal Anthropic mock returning the given verdict + extra fields. */
function mockAnthropicTranslate(
  verdict: 'correct' | 'almost' | 'wrong',
  options: { feedback?: string; also_correct?: string; wrong_token_start?: number; wrong_token_end?: number; replacement?: string } = {},
): any {
  const responseData: Record<string, unknown> = { verdict, ...options }
  return {
    messages: {
      create: vi.fn().mockResolvedValue({
        content: [{ type: 'text', text: JSON.stringify(responseData) }],
        stop_reason: 'end_turn',
      }),
    },
  }
}

function translateQuizContent(itemId: string) {
  // translate QuizItemSpec requires direction, source, reference — not expected/prompt
  const spec: QuizItemSpec = {
    item_id: itemId,
    kind: 'translate',
    direction: 'to_target',
    source: 'Where do you come from?',
    reference: 'Woher kommst du?',
  }
  return { specs: [spec] }
}

describe('gradeWidgetItem translate — Bug 2: also_correct and token fields in gradingData', () => {
  it('translate almost verdict includes token highlights in gradingData', async () => {
    // The grader only includes token fields for "almost" verdicts.
    // The Bug 2 fix ensures gradeWidgetItem forwards them for translate items,
    // not just fill-blank and freeform.
    const anthropic = mockAnthropicTranslate('almost', {
      feedback: 'Wrong preposition: "kome auf" should be "komme aus"',
      wrong_token_start: 9,
      wrong_token_end: 11,
      replacement: 'aus',
    })
    const content = translateQuizContent('q1')
    const answer = { item_id: 'q1', kind: 'translate', typed_answer: 'Ich kome auf Berlin' }
    const { isCorrect, gradingData } = await gradeWidgetItem(
      'generated-quiz',
      content,
      0,
      answer,
      anthropic,
    )
    // almost counts as incorrect (ALMOST_COUNTS_AS_CORRECT = false)
    expect(isCorrect).toBe(false)
    expect(gradingData).not.toBeNull()
    expect(gradingData!.verdict).toBe('almost')
    // FIX: translate items now receive token-highlight fields
    expect(gradingData!.wrong_token_start).toBe(9)
    expect(gradingData!.wrong_token_end).toBe(11)
    expect(gradingData!.replacement).toBe('aus')
  })

  it('translate correct verdict with also_correct includes also_correct in gradingData', async () => {
    const anthropic = mockAnthropicTranslate('correct', {
      also_correct: 'Wo kommst du her?',
    })
    const content = translateQuizContent('q1')
    const answer = { item_id: 'q1', kind: 'translate', typed_answer: 'Wo kommst du her?' }
    const { isCorrect, gradingData } = await gradeWidgetItem(
      'generated-quiz',
      content,
      0,
      answer,
      anthropic,
    )
    expect(isCorrect).toBe(true)
    expect(gradingData).not.toBeNull()
    expect(gradingData!.verdict).toBe('correct')
    // FIX: also_correct now forwarded for translate items
    expect(gradingData!.also_correct).toBe('Wo kommst du her?')
  })

  it('translate item without also_correct does not set also_correct field', async () => {
    // correct verdict with no differing phrasing → no also_correct returned
    const anthropic = mockAnthropicTranslate('correct')
    const content = translateQuizContent('q1')
    const answer = { item_id: 'q1', kind: 'translate', typed_answer: 'Woher kommst du?' }
    const { gradingData } = await gradeWidgetItem(
      'generated-quiz',
      content,
      0,
      answer,
      anthropic,
    )
    expect(gradingData).not.toBeNull()
    // No also_correct in model response → not in gradingData
    expect(gradingData!.also_correct).toBeUndefined()
  })

  it('fill-blank almost verdict still gets token highlights (regression guard)', async () => {
    // Ensure the fill-blank path was not broken by the translate fix
    const anthropic = mockAnthropicTranslate('almost', {
      feedback: 'Missing umlaut: Bröchen → Brötchen',
      wrong_token_start: 1,
      wrong_token_end: 4,
      replacement: 'Brötchen',
    })
    const content = {
      specs: [{
        item_id: 'q1',
        kind: 'fill-blank',
        sentence: 'Ich kaufe ___ beim Bäcker.',
        expected: 'Brötchen',
      }],
    }
    const answer = { item_id: 'q1', kind: 'fill-blank', typed_answer: 'Bröchen' }
    const { gradingData } = await gradeWidgetItem(
      'generated-quiz',
      content,
      0,
      answer,
      anthropic,
    )
    expect(gradingData).not.toBeNull()
    expect(gradingData!.verdict).toBe('almost')
    expect(gradingData!.wrong_token_start).toBe(1)
  })
})
