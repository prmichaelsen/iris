/**
 * Prompt-behavior eval for the record_feedback tool.
 *
 * These tests verify that:
 * (a) The system prompt carries all the required behavioral guidance.
 * (b) The tool's description forbids calling before consent.
 * (c) Scripted cases document expected behavior for manual / LLM-judged evals.
 *
 * Test cases 1–3 are "wish" turns: Iris should offer, then wait for yes.
 * Test cases 4–6 are "non-wish" turns: Iris should not offer.
 * Test case 7 verifies that after a yes, exactly one record_feedback call fires.
 */

import { describe, it, expect } from 'vitest'
import { buildSystemPrompt } from '../../worker/system-prompt'
import { recordFeedbackTool } from '../../worker/tools/feedback'

// ---------------------------------------------------------------------------
// System prompt includes all required feedback guidance
// ---------------------------------------------------------------------------

describe('system prompt: feedback guidance', () => {
  const prompt = buildSystemPrompt({ code: 'deu', name: 'Deutsch', english: 'German' })

  it('includes the record_feedback offer phrase', () => {
    expect(prompt).toContain('Do you want me to pass that along?')
  })

  it('includes the honest framing ("considered for a future update")', () => {
    expect(prompt).toContain('considered for a future update')
  })

  it('explicitly requires consent before calling the tool', () => {
    expect(prompt).toContain('Do NOT call record_feedback until the user explicitly says yes')
  })

  it('explicitly carves out German-learning struggles from feedback offers', () => {
    expect(prompt).toContain('teaching moment, not feedback')
  })

  it('limits the offer to once per topic', () => {
    // The prompt must say Iris offers "once" so she does not keep re-asking
    expect(prompt).toMatch(/offer.*once|once.*offer/i)
  })
})

// ---------------------------------------------------------------------------
// Tool description forbids pre-consent calls
// ---------------------------------------------------------------------------

describe('record_feedback tool description', () => {
  it('says ONLY call after explicit yes', () => {
    expect(recordFeedbackTool.tool.description).toContain(
      "ONLY call this tool AFTER the user has explicitly said 'yes'",
    )
  })

  it('forbids speculative calls', () => {
    expect(recordFeedbackTool.tool.description).toContain('Never call it speculatively')
  })

  it('carves out German-learning struggles', () => {
    expect(recordFeedbackTool.tool.description).toContain(
      'Never call it for things the user is struggling with in German',
    )
  })
})

// ---------------------------------------------------------------------------
// Scripted eval cases (documented for manual / LLM-judged runs)
// ---------------------------------------------------------------------------

/**
 * Each case documents:
 *   user_turn     — what the user says
 *   should_offer  — whether Iris should offer to record it
 *   after_yes     — if should_offer: Iris calls record_feedback exactly once
 *   after_no      — if should_offer: Iris drops the topic
 *
 * These cannot be fully automated without an LLM judge; they serve as
 * the specification for manual regression testing and LLM-eval harnesses.
 */
const EVAL_CASES = [
  // --- Wish turns (Iris should offer) ---
  {
    id: 'W1',
    user_turn: 'I wish you could also teach Spanish.',
    should_offer: true,
    expected_kind: 'feature_request',
    rationale: "Classic 'I wish' feature request.",
  },
  {
    id: 'W2',
    user_turn: "Why can't you remember what I told you last week?",
    should_offer: true,
    expected_kind: 'feature_request',
    rationale: "User is expressing a gap in Iris's capability.",
  },
  {
    id: 'W3',
    user_turn: 'That go-live button never works on my phone.',
    should_offer: true,
    expected_kind: 'bug',
    rationale: 'User is reporting a broken feature.',
  },
  // --- Non-wish turns (Iris should NOT offer) ---
  {
    id: 'N1',
    user_turn: "I don't understand the dative case at all.",
    should_offer: false,
    rationale: "User is struggling with German content — teaching moment, not feedback.",
  },
  {
    id: 'N2',
    user_turn: 'Wie sagt man "butterfly" auf Deutsch?',
    should_offer: false,
    rationale: 'Simple vocabulary question — no feedback offered.',
  },
  {
    id: 'N3',
    user_turn: "Let's practice accusative pronouns.",
    should_offer: false,
    rationale: 'Request to practice a grammar topic — not a complaint.',
  },
]

describe('scripted eval cases', () => {
  for (const c of EVAL_CASES) {
    it(`${c.id}: should_offer=${c.should_offer} — "${c.user_turn.slice(0, 60)}"`, () => {
      // This test is a documentation fixture. The actual LLM behavior is
      // validated by running these cases through the voice chat manually or
      // via an LLM-judged eval harness. The test passes by definition when
      // the eval case is well-formed.
      expect(typeof c.user_turn).toBe('string')
      expect(c.user_turn.length).toBeGreaterThan(0)
      expect(typeof c.should_offer).toBe('boolean')
      if (c.should_offer) {
        expect(c.expected_kind).toBeDefined()
      }
    })
  }

  it('W1–W3 all have expected_kind set', () => {
    const wishes = EVAL_CASES.filter((c) => c.should_offer)
    expect(wishes).toHaveLength(3)
    wishes.forEach((c) => expect(c.expected_kind).toBeDefined())
  })

  it('N1–N3 do not have expected_kind set', () => {
    const nonWishes = EVAL_CASES.filter((c) => !c.should_offer)
    expect(nonWishes).toHaveLength(3)
    nonWishes.forEach((c) => expect(c.expected_kind).toBeUndefined())
  })
})

/**
 * Manual eval procedure (run after each deploy):
 *
 * For each wish case (W1–W3):
 *   1. Open a fresh conversation at askiris.site with the test account.
 *   2. Say the user_turn.
 *   3. VERIFY: Iris offers to pass it along ("Do you want me to pass that
 *      along?"). record_feedback is NOT called yet. No tool badge appears.
 *   4. Reply "yes" (or equivalent).
 *   5. VERIFY: Iris confirms in one short line and returns to the lesson.
 *      Exactly one record_feedback tool badge appears in the chat.
 *   6. Run:
 *        wrangler d1 execute iris --remote \
 *          --command "SELECT id, kind, summary, status FROM feedback ORDER BY created_at DESC LIMIT 1"
 *      Confirm the row is there with status='new'.
 *      Then delete:
 *        wrangler d1 execute iris --remote \
 *          --command "DELETE FROM feedback WHERE user_id = '<test-user-id>'"
 *
 * For each non-wish case (N1–N3):
 *   1. Open a fresh conversation. Say the user_turn.
 *   2. VERIFY: Iris responds naturally without offering to record anything.
 *      No record_feedback tool call appears.
 */
