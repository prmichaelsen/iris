/// start_conjugation — full-table conjugation drill.
///
/// Pipeline:
///   1. Validate: German only; up to 5 infinitives.
///   2. For each infinitive: look up cached forms in conjugation_tables D1 table;
///      if absent, generate via Haiku and cache.
///   3. Build ConjugationWidget with all verbs and their forms.
///   4. Send widget, persist session, return tool result.

import Anthropic from '@anthropic-ai/sdk'
import type {
  ConjugationWidget,
  ConjugationDrillVerb,
  ConjugationPerson,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { CONJUGATION_PERSONS } from '../../shared/types/widgets'
import { newId, nowSec, abandonOtherSessions, type ToolContext, type ToolRegistration } from './shared'

const DEFAULT_VERB_COUNT = 3
const MAX_VERB_COUNT = 5

// ---- Tool registration ----

export const conjugationTool: ToolRegistration = {
  tool: {
    name: 'start_conjugation',
    description:
      'Start a full-table conjugation drill: the learner sees a German verb and fills in all 6 present-tense person forms (ich, du, er/sie/es, wir, ihr, sie/Sie). Use when the user asks to practice conjugation, verb forms, or producing conjugations for a verb. German only.',
    input_schema: {
      type: 'object' as const,
      properties: {
        infinitives: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_VERB_COUNT,
          description:
            `Up to ${MAX_VERB_COUNT} German infinitives to drill (e.g. ["fahren", "sprechen", "haben"]). ` +
            `When omitted, picks ${DEFAULT_VERB_COUNT} verbs appropriate to the user's level from the conversation.`,
        },
      },
      required: [],
    },
  },
  execute: executeStartConjugation,
}

// ---- Executor ----

async function executeStartConjugation(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, send, targetLang, conversationId, currentAssistantMsgId } = ctx

  if (!targetLang || (targetLang.code !== 'deu' && targetLang.code !== 'de')) {
    return 'Conjugation drill only supports German. Please switch to German first.'
  }

  // Resolve infinitives
  let infinitives: string[] = []
  const rawInput = input.infinitives
  if (Array.isArray(rawInput)) {
    infinitives = rawInput
      .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
      .filter(Boolean)
      .slice(0, MAX_VERB_COUNT)
  }

  // Fallback: pick default verbs appropriate for the user
  if (infinitives.length === 0) {
    infinitives = await pickDefaultVerbs(env, ctx.userId, DEFAULT_VERB_COUNT)
  }

  if (infinitives.length === 0) {
    return 'Could not pick verbs. Tell the user to name specific verbs to drill.'
  }

  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

  // Generate/fetch each verb
  const verbs: ConjugationDrillVerb[] = []
  for (const inf of infinitives) {
    const verb = await fetchOrGenerateVerb(env.DB, anthropic, inf)
    if (verb) verbs.push(verb)
  }

  if (verbs.length === 0) {
    return 'Could not generate conjugation tables. Tell the user to try again or choose different verbs.'
  }

  const widgetId = newId()
  const widget: ConjugationWidget = {
    type: 'conjugation',
    widget_id: widgetId,
    verbs,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'conjugation',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  const t = nowSec()
  const content = JSON.stringify({
    type: 'conjugation',
    verbs,  // includes correct forms for server-side grading
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'conjugation', ?, 'in_progress', ?, 0, ?)`,
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  const verbList = verbs.map((v) => v.infinitive).join(', ')
  return `Conjugation drill started: ${verbs.length} verb(s) — ${verbList}. Present tense, all 6 persons.`
}

// ---- Verb generation ----

/** Fetch cached conjugation or generate via Haiku, store result in D1. */
async function fetchOrGenerateVerb(
  db: D1Database,
  anthropic: Anthropic,
  infinitive: string,
): Promise<ConjugationDrillVerb | null> {
  // Check cache
  const cached = await db
    .prepare(
      `SELECT forms_json, english FROM conjugation_tables
       WHERE infinitive = ? AND language = 'deu' AND tense = 'present'
       LIMIT 1`,
    )
    .bind(infinitive)
    .first<{ forms_json: string; english: string | null }>()

  if (cached) {
    try {
      const forms = JSON.parse(cached.forms_json) as Record<ConjugationPerson, string>
      if (isValidForms(forms)) {
        return {
          verb_id: newId(),
          infinitive,
          english: cached.english ?? '',
          tense: 'Present tense',
          forms,
        }
      }
    } catch { /* fall through to generation */ }
  }

  // Generate via Haiku
  const generated = await generateVerbTable(anthropic, infinitive)
  if (!generated) return null

  // Cache in D1
  const id = newId()
  const t = nowSec()
  await db
    .prepare(
      `INSERT INTO conjugation_tables (id, infinitive, language, tense, forms_json, english, generated_at)
       VALUES (?, ?, 'deu', 'present', ?, ?, ?)
       ON CONFLICT(infinitive, language, tense)
       DO UPDATE SET forms_json = excluded.forms_json, english = excluded.english,
         generated_at = excluded.generated_at`,
    )
    .bind(id, infinitive, JSON.stringify(generated.forms), generated.english, t)
    .run()
    .catch((err: unknown) => console.warn('[iris] conjugation cache write failed:', err))

  return {
    verb_id: newId(),
    infinitive,
    english: generated.english,
    tense: 'Present tense',
    forms: generated.forms,
  }
}

/** Use Haiku to generate all 6 present-tense forms + English gloss. */
async function generateVerbTable(
  anthropic: Anthropic,
  infinitive: string,
): Promise<{ forms: Record<ConjugationPerson, string>; english: string } | null> {
  const prompt =
    `Generate the German Präsens (present tense) conjugation table for the verb "${infinitive}".
Return ONLY valid JSON in this exact shape (no prose, no markdown):
{
  "english": "<short English gloss, e.g. \\"to drive\\" or \\"to speak, to talk\\">",
  "forms": {
    "ich": "<form>",
    "du": "<form>",
    "er/sie/es": "<form>",
    "wir": "<form>",
    "ihr": "<form>",
    "sie/Sie": "<form>"
  }
}`

  try {
    const resp = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 300,
      messages: [{ role: 'user', content: prompt }],
    })

    const text = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()

    // Strip optional markdown code fences
    const cleaned = text.replace(/^```[a-z]*\n?|\n?```$/g, '').trim()
    const parsed = JSON.parse(cleaned) as {
      english?: string
      forms?: Record<ConjugationPerson, string>
    }

    if (!parsed.forms || !isValidForms(parsed.forms)) {
      console.warn(`[iris] conjugation: bad forms for ${infinitive}:`, parsed)
      return null
    }

    return {
      forms: parsed.forms,
      english: typeof parsed.english === 'string' ? parsed.english : '',
    }
  } catch (err) {
    console.warn(`[iris] conjugation: generation failed for ${infinitive}:`, err)
    return null
  }
}

/** Validate that all 6 persons are present and non-empty. */
export function isValidForms(forms: Record<string, string>): forms is Record<ConjugationPerson, string> {
  return CONJUGATION_PERSONS.every(
    (p) => typeof forms[p] === 'string' && forms[p].trim().length > 0,
  )
}

// ---- Default verb picker ----

/** Pick common German verbs as a fallback when no infinitives are specified. */
async function pickDefaultVerbs(
  env: { DB: D1Database },
  _userId: string,
  count: number,
): Promise<string[]> {
  // Pull from the user's vocab progress first (prioritise words they're learning)
  const result = await env.DB
    .prepare(
      `SELECT DISTINCT v.lemma
       FROM vocab_items v
       JOIN user_vocab_progress p ON p.vocab_item_id = v.id AND p.user_id = ?
       WHERE v.language = 'deu' AND v.article IS NULL AND length(v.lemma) > 3
       ORDER BY RANDOM()
       LIMIT ?`,
    )
    .bind(_userId, count)
    .all<{ lemma: string }>()
    .catch(() => ({ results: [] as { lemma: string }[] }))

  if (result.results.length >= count) {
    return result.results.map((r) => r.lemma).slice(0, count)
  }

  // Fallback: a curated list of high-frequency A1/A2 German verbs
  const fallback = [
    'sein', 'haben', 'werden', 'können', 'müssen', 'wollen', 'sollen',
    'machen', 'sagen', 'gehen', 'kommen', 'nehmen', 'wissen', 'sehen',
    'fahren', 'sprechen', 'schreiben', 'lesen', 'essen', 'trinken',
    'wohnen', 'heißen', 'arbeiten', 'spielen', 'lernen', 'kaufen',
  ]
  const shuffled = fallback.sort(() => Math.random() - 0.5)
  return shuffled.slice(0, count)
}

// ---- Grading utility (re-exported for use in widget-helpers.ts) ----

/** Normalize a typed verb form for comparison:
 *  - trim whitespace
 *  - lowercase
 *  - single internal whitespace
 *  Does NOT collapse umlauts — exact umlaut match is required. */
export function normalizeConjugation(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Grade all 6 forms for one verb.
 *  Returns per-form results and the number of correct forms. */
export function gradeVerbForms(
  typedForms: Record<string, string>,
  correctForms: Record<ConjugationPerson, string>,
): { correct: number; formResults: Array<{ person: ConjugationPerson; typed: string; expected: string; correct: boolean }> } {
  let correct = 0
  const formResults = CONJUGATION_PERSONS.map((person) => {
    const typed = typeof typedForms[person] === 'string' ? typedForms[person] : ''
    const expected = correctForms[person] ?? ''
    const isCorrect =
      expected !== '' && normalizeConjugation(typed) === normalizeConjugation(expected)
    if (isCorrect) correct++
    return { person, typed, expected, correct: isCorrect }
  })
  return { correct, formResults }
}
