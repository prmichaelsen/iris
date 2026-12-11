/// start_race — timed race activity (iris-race-mode weblab gate).
///
/// Phase 1 scope:
///   - One static race (race-de-001) with 25 questions rising A1 → B2.
///   - Solo play against 3 deterministic ghost runs keyed on race_id.
///   - Personal best loaded from race_runs D1 table.
///   - No live multiplayer; no familiarity-based question draw.
///
/// Gate: iris-race-mode weblab must return treatment 'T1' for the user.
/// Non-enrolled users receive a plain error string from the tool.

import type { RaceWidget, RaceQuestion, GhostRun } from '../../shared/types/widgets'
import { newId, nowSec, abandonOtherSessions, type ToolContext, type ToolRegistration } from './shared'
import { evaluateFeature } from '../weblab'

// ---- Constants ----

const RACE_ID = 'race-de-001'

/** Ghost runner names (German first names, no umlauts). */
const GHOST_NAMES = ['Lena', 'Jonas', 'Mia'] as const

// ---- Tool registration ----

export const raceTool: ToolRegistration = {
  tool: {
    name: 'start_race',
    description:
      'Start a timed race activity. The user races against ghost opponents through 25 ' +
      'multiple-choice questions that rise in difficulty from A1 to B2. The clock starts at ' +
      '45 seconds; every correct answer adds 3 seconds. Options are shuffled each run. ' +
      'German only. Use when the user asks to race, do a timed challenge, or compete.',
    input_schema: {
      type: 'object' as const,
      properties: {},
      required: [],
    },
  },
  execute: executeStartRace,
}

// ---- Executor ----

async function executeStartRace(
  _input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, send, userId, email, conversationId, currentAssistantMsgId } = ctx
  const db = env.DB

  // Gate: iris-race-mode must be T1 for this user.
  // Pass email so admin email overrides are respected (email_override
  // is step 2 in the 7-step evaluateFeature precedence chain).
  const feature = await evaluateFeature(db, 'iris-race-mode', {
    userId,
    email: email ?? undefined,
  })
  if (feature.treatment !== 'T1') {
    // Return a JSON error so the client badge reflects the refusal
    // correctly (shows "Could not start race" instead of "Race started").
    return JSON.stringify({
      error: 'not_enrolled',
      message: 'Race mode is not available yet. Tell the user their account is not enrolled in the race beta yet.',
    })
  }

  // Load race questions from D1.
  const questionsRaw = await db
    .prepare(
      `SELECT id, position, prompt, options, correct_index, cefr_level
       FROM race_questions
       WHERE race_id = ?
       ORDER BY position ASC`,
    )
    .bind(RACE_ID)
    .all<{
      id: string
      position: number
      prompt: string
      options: string
      correct_index: number
      cefr_level: string
    }>()

  if (!questionsRaw.results?.length) {
    return 'Race content is not ready yet. Tell the user to try again in a moment.'
  }

  const questions: RaceQuestion[] = questionsRaw.results.map((r) => ({
    question_id: r.id,
    prompt: r.prompt,
    options: JSON.parse(r.options) as string[],
    correct_index: r.correct_index,
    cefr_level: r.cefr_level,
  }))

  // Load personal best (highest score from prior runs on this race).
  const pbRow = await db
    .prepare(
      `SELECT MAX(score) AS best FROM race_runs WHERE race_id = ? AND user_id = ?`,
    )
    .bind(RACE_ID, userId)
    .first<{ best: number | null }>()

  const personalBest = pbRow?.best ?? null

  // Build ghost runs — deterministic PRNG seeded on race_id + ghost index.
  const ghostRuns: GhostRun[] = GHOST_NAMES.map((name, idx) =>
    buildGhostRun(name, RACE_ID, idx, questions.length),
  )

  // Abandon any other in-progress widget sessions.
  const widgetId = newId()
  await abandonOtherSessions(db, conversationId, widgetId, send)

  const widget: RaceWidget = {
    widget_id: widgetId,
    type: 'race',
    race_id: RACE_ID,
    questions,
    ghost_runs: ghostRuns,
    personal_best: personalBest,
  }

  // Persist a widget session so the server can track completion.
  // Store the full widget JSON so the DO can reconstruct it on widget_sessions
  // reload (page reload while race is in-progress). handleRaceFinish still
  // reads race_id from content — it is present in the widget object.
  const t = nowSec()
  await db
    .prepare(
      `INSERT INTO widget_sessions
       (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
       VALUES (?, ?, ?, 'race', ?, 'in_progress', ?, 0, ?)`,
    )
    .bind(widgetId, conversationId, currentAssistantMsgId, JSON.stringify(widget), t, t)
    .run()

  send({ type: 'widget', widget })

  return JSON.stringify({ ok: true, widget_id: widgetId })
}

// ---- Ghost run generation ----

/**
 * Build a deterministic ghost run for `name` on `raceId`.
 * Uses a simple LCG keyed on the race_id string hash + idx so every
 * iris user sees the same opponents on the same race, but each ghost
 * has a distinct pace and accuracy profile.
 *
 * Ghost profiles (approximate):
 *   idx 0 (Lena)  — fast, high accuracy (~94 %)
 *   idx 1 (Jonas) — medium pace, good accuracy (~87 %)
 *   idx 2 (Mia)   — medium pace, medium accuracy (~82 %)
 */
function buildGhostRun(
  name: string,
  raceId: string,
  idx: number,
  questionCount: number,
): GhostRun {
  // Compute a numeric seed from the race_id string.
  let seed = 0
  for (let ci = 0; ci < raceId.length; ci++) {
    seed = (seed * 31 + raceId.charCodeAt(ci)) >>> 0
  }
  seed = (seed + idx * 0x9e3779b9) >>> 0

  function lcg(): number {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }

  // Per-profile parameters: [base accuracy, base seconds per question]
  const profiles: Array<[number, number]> = [
    [0.95, 1.9], // Lena — fast and accurate
    [0.88, 2.6], // Jonas — moderate
    [0.83, 2.3], // Mia — moderate, slightly lower accuracy
  ]
  const [baseAcc, baseSecs] = profiles[idx % profiles.length]

  const timeline: Array<[number, boolean]> = []
  for (let qi = 0; qi < questionCount; qi++) {
    // Time per question varies slightly; harder questions (later) take longer.
    const difficultyPenalty = (qi / questionCount) * 1.4
    const t = baseSecs + lcg() * 1.6 + difficultyPenalty
    // Accuracy drops slightly toward the end (harder questions).
    const acc = baseAcc - (qi / questionCount) * 0.3
    const correct = lcg() < acc
    timeline.push([t, correct])
  }

  return { name, timeline }
}
