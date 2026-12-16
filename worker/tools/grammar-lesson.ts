/// start_grammar_lesson — shows a pre-authored A1 grammar lesson card
/// and launches the appropriate drill for the topic.
///
/// Pipeline:
///   1. Fetch the topic + lesson from D1 (grammar_topics JOIN grammar_lessons).
///   2. Broadcast a lesson-card content block to the client.
///   3. Upsert grammar_progress for the user (status = 'in_progress').
///   4. Return a string guiding Iris to read the transition aloud and
///      then call the appropriate drill tool.
///
/// For action='complete': update grammar_progress with the drill score
/// and mark the topic 'completed' if score >= 0.6.

import { newId, nowSec, type ToolContext, type ToolRegistration } from './shared'
import type { LessonCardContentBlock } from '../../shared/types/widgets'

const TOPIC_SLUGS = [
  'praesens-regular',
  'praesens-sein-haben',
  'gender-articles-nom',
  'v2-word-order',
  'accusative',
  'negation',
  'modal-verbs',
  'separable-verbs',
  'dative-prepositions',
  'perfekt',
] as const

type TopicSlug = typeof TOPIC_SLUGS[number]

/** Mapping from topic slug to the drill tool and params to call next. */
const DRILL_GUIDANCE: Record<TopicSlug, string> = {
  'praesens-regular':
    'Now call generate_quiz with count=5, topic_hint="A1 German Präsens conjugation fill-in-the-blank: regular verbs (gehen, spielen, lernen, wohnen, kommen). Each item is a sentence with a blank and the infinitive in parentheses; the learner types the conjugated form.", cefr_level="A1".',
  'praesens-sein-haben':
    'Now call generate_quiz with count=5, topic_hint="A1 German Präsens conjugation fill-in-the-blank: sein and haben only. Each item is a sentence with a blank and the infinitive in parentheses; the learner types the conjugated form.", cefr_level="A1".',
  'gender-articles-nom':
    'Now call generate_quiz with count=5, topic_hint="A1 German nominative articles: each item shows a sentence with a blank for der/die/das/ein/eine and the learner picks the correct article. Focus: nominative case only.", cefr_level="A1".',
  'v2-word-order':
    'Now call generate_quiz with count=5, topic_hint="A1 German V2 word order: each item is a multiple-choice question about where the conjugated verb goes. Mix these cases: a sentence that starts with a time phrase (Heute, Morgen, Am Abend) so the verb comes second and the subject moves behind it; a sentence that starts with an object (Den Kaffee trinke ich ...); a W-question (Wo wohnst du?); and a yes/no question where the verb comes first. Exactly one option is correct; wrong options put the subject before the verb after a fronted phrase or use two conjugated verbs. Never offer a subject-first statement (Ich gehe heute ins Kino.) as a wrong option: it is also correct German.", cefr_level="A1".',
  'accusative':
    'Now call generate_quiz with count=5, topic_hint="A1 German accusative case: each item is a sentence with a blank for the article (der/die/das vs den/einen for masculine direct objects). The learner picks the correct accusative article form.", cefr_level="A1".',
  'negation':
    'Now call generate_quiz with count=5, topic_hint="A1 German negation: each item is a sentence with a blank and 4 choices (nicht / kein / keine / keinen). The learner picks the correct negator. Rule: nicht negates verbs/adjectives/definite-article nouns; kein/keine/keinen replaces ein/eine.", cefr_level="A1".',
  'modal-verbs':
    'Now call generate_quiz with count=5, topic_hint="A1 German modal verbs fill-in-the-blank: können, müssen, möchten. Each item is a sentence with a blank and the infinitive in parentheses; the learner types the conjugated modal form.", cefr_level="A1".',
  'separable-verbs':
    'Now call generate_quiz with count=5, topic_hint="A1 German separable verbs: each item is a multiple-choice question about the correct word order when a separable verb (anrufen, aufstehen, einkaufen, mitkommen) is used. The prefix moves to end of clause.", cefr_level="A1".',
  'dative-prepositions':
    'Now call generate_quiz with count=5, topic_hint="A1 German dative prepositions: mit/bei/nach/aus/von/zu. Each item is a sentence with a blank after a dative preposition; the learner picks the correct dative article form (dem/der/einem/einer).", cefr_level="A1".',
  'perfekt':
    'Now call generate_quiz with count=5, topic_hint="A1 German Perfekt tense fill-in: each item is a sentence with a blank and the infinitive in parentheses. The learner types the full Perfekt form (auxiliary + Partizip II). Include both haben-verbs and sein-verbs.", cefr_level="A1".',
}

interface GrammarTopicRow {
  id: string
  slug: string
  title_en: string
  sort_order: number
}

interface GrammarLessonRow {
  id: string
  topic_id: string
  explanation_en: string
  examples_json: string
  voice_transition: string
}

export const startGrammarLessonTool: ToolRegistration = {
  tool: {
    name: 'start_grammar_lesson',
    description:
      'Start a grammar lesson on a specific A1 German grammar topic. Shows the explanation card in chat, then guides Iris to read the rule aloud and launch a drill. ' +
      'Use when the user asks to learn or practice a grammar rule, or asks "how does X work in German". ' +
      'For action="complete", call after the drill finishes to record the learner\'s score.',
    input_schema: {
      type: 'object' as const,
      properties: {
        topic_slug: {
          type: 'string',
          enum: [...TOPIC_SLUGS],
          description: 'Which A1 grammar topic to teach.',
        },
        action: {
          type: 'string',
          enum: ['start', 'complete'],
          description:
            '"start" (default) shows the lesson card and starts the drill. ' +
            '"complete" records the drill score and marks the topic done if score >= 0.6.',
        },
        score: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          description:
            'Drill score 0–1 (correct / total). Required when action="complete".',
        },
      },
      required: ['topic_slug'],
    },
  },
  execute: executeGrammarLesson,
}

async function executeGrammarLesson(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send } = ctx
  const topicSlug = input.topic_slug as string
  const action = (input.action as string | undefined) ?? 'start'

  if (!TOPIC_SLUGS.includes(topicSlug as TopicSlug)) {
    return `Unknown topic slug "${topicSlug}". Valid topics: ${TOPIC_SLUGS.join(', ')}.`
  }

  if (action === 'complete') {
    return await handleComplete(env.DB, userId, topicSlug, Number(input.score) || 0)
  }

  return await handleStart(env.DB, userId, topicSlug as TopicSlug, send)
}

async function handleStart(
  db: D1Database,
  userId: string,
  topicSlug: TopicSlug,
  send: (payload: Record<string, unknown>) => void,
): Promise<string> {
  // Fetch topic + lesson from D1.
  const row = await db
    .prepare(
      `SELECT gt.id AS topic_id, gt.slug, gt.title_en, gt.sort_order,
              gl.explanation_en, gl.examples_json, gl.voice_transition
       FROM grammar_topics gt
       JOIN grammar_lessons gl ON gl.topic_id = gt.id
       WHERE gt.slug = ? AND gt.is_published = 1
       LIMIT 1`,
    )
    .bind(topicSlug)
    .first<GrammarTopicRow & GrammarLessonRow>()

  if (!row) {
    return `Grammar lesson for "${topicSlug}" is not available. The lesson may not be published yet.`
  }

  // Parse examples.
  let examples: Array<{ de: string; en: string }> = []
  try {
    examples = JSON.parse(row.examples_json) as Array<{ de: string; en: string }>
  } catch {
    return 'Could not load lesson content. Please try again.'
  }

  // Build and broadcast the lesson-card content block.
  const lessonCard: LessonCardContentBlock = {
    type: 'lesson-card',
    topic_slug: row.slug,
    title_en: row.title_en,
    explanation_en: row.explanation_en,
    examples,
  }
  send(lessonCard as unknown as Record<string, unknown>)

  // Upsert grammar_progress: mark as in_progress.
  const progressId = newId()
  await db
    .prepare(
      `INSERT INTO grammar_progress (id, user_id, topic_id, status)
       VALUES (?, ?, ?, 'in_progress')
       ON CONFLICT(user_id, topic_id) DO UPDATE
       SET status = CASE WHEN status = 'completed' THEN 'completed' ELSE 'in_progress' END`,
    )
    .bind(progressId, userId, row.topic_id)
    .run()
    .catch(() => { /* non-fatal */ })

  // Build the guidance string for Iris.
  const drillGuidance = DRILL_GUIDANCE[topicSlug]
  return (
    `Lesson card shown for "${row.title_en}" (A1, topic ${row.sort_order}/10).\n` +
    `Read this transition line aloud before starting the drill: "${row.voice_transition}"\n` +
    `${drillGuidance}\n` +
    `After the drill finishes, call start_grammar_lesson with topic_slug="${topicSlug}", action="complete", score=<score_0_to_1>.`
  )
}

async function handleComplete(
  db: D1Database,
  userId: string,
  topicSlug: string,
  score: number,
): Promise<string> {
  const now = nowSec()
  const completed = score >= 0.6

  // Look up the topic id.
  const topic = await db
    .prepare(`SELECT id, title_en FROM grammar_topics WHERE slug = ? LIMIT 1`)
    .bind(topicSlug)
    .first<{ id: string; title_en: string }>()

  if (!topic) return 'Could not update progress: topic not found.'

  await db
    .prepare(
      `UPDATE grammar_progress
       SET last_drill_score = ?,
           status = ?,
           completed_at = ?
       WHERE user_id = ? AND topic_id = ?`,
    )
    .bind(
      score,
      completed ? 'completed' : 'in_progress',
      completed ? now : null,
      userId,
      topic.id,
    )
    .run()
    .catch(() => { /* non-fatal */ })

  if (completed) {
    return (
      `Topic "${topic.title_en}" marked as completed (score ${Math.round(score * 100)}%). ` +
      `Great work! You can suggest the next grammar topic in sort order, or let the user choose.`
    )
  }
  return (
    `Score was ${Math.round(score * 100)}% — below 60%. ` +
    `Offer a redo: ask if the user would like to try the drill again, then call start_grammar_lesson with topic_slug="${topicSlug}", action="start" to restart.`
  )
}

// ---------------------------------------------------------------------------
// System-prompt block: the grammar path and where the learner is on it.
// Without this, Iris teaches a rule ad hoc (e.g. V2 word order) and never
// points to the lesson that already covers it (feedback 2026-12-15,
// conversation YfAToQDIAlUFDRF3).
// ---------------------------------------------------------------------------

export interface GrammarPathRow {
  slug: string
  title_en: string
  sort_order: number
  status: string | null
}

/** Pure formatter: grammar path rows to a system-prompt block ('' if no rows). */
export function formatGrammarLessonsBlock(rows: GrammarPathRow[]): string {
  if (rows.length === 0) return ''
  const lines = [...rows]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((r) => {
      const status = r.status === 'completed'
        ? 'done'
        : r.status === 'in_progress' ? 'started' : 'not yet taken'
      return `  ${r.sort_order}. ${r.slug} — ${r.title_en} — ${status}`
    })
    .join('\n')
  return `\n\nGrammar lessons (use the start_grammar_lesson tool):
The app has a structured A1 grammar path. Each topic is a short lesson card plus a drill. The learner's status on each topic:
${lines}

When the conversation runs into one of these rules (for example the learner says "Heute ich gehe" and you correct the word order, which is v2-word-order):
- Topic "not yet taken": correct the sentence briefly, then offer the lesson once by its title, e.g. "There's a short lesson on V2 word order. Want to do it now?" Call start_grammar_lesson only if they say yes. Do not offer the same lesson again in this conversation if they decline.
- Topic "done" or "started": the learner has seen the lesson. Refer back to it in a few words ("Remember the V2 lesson: the verb stays second") instead of explaining the rule from scratch.`
}

/** Fetches the grammar path with this user's progress and formats it. */
export async function buildGrammarLessonsBlock(
  db: D1Database,
  userId: string,
): Promise<string> {
  try {
    const { results } = await db
      .prepare(
        `SELECT gt.slug, gt.title_en, gt.sort_order, gp.status
         FROM grammar_topics gt
         LEFT JOIN grammar_progress gp ON gp.topic_id = gt.id AND gp.user_id = ?
         WHERE gt.is_published = 1
         ORDER BY gt.sort_order`,
      )
      .bind(userId)
      .all<GrammarPathRow>()
    return formatGrammarLessonsBlock(results ?? [])
  } catch (err) {
    console.error('grammar lessons block failed (omitting):', err)
    return ''
  }
}

/** Exported for unit tests only. Not part of the public tool API. */
export const __test__ = {
  TOPIC_SLUGS,
  DRILL_GUIDANCE,
  COMPLETION_THRESHOLD: 0.6,
}
