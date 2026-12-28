/// generate_quiz — Claude-authored, conversation-aware quiz tool.
///
/// Pipeline:
///   1. Generate: Haiku takes the recent conversation, the user's study list,
///      and the target CEFR level, and emits a mixed-format quiz as JSON.
///   2. Validate: structural sanity per item, plus a word_lookup spot-check
///      on noun-bearing items (gender-pick, fill-blank with target_lemma)
///      to catch hallucinated articles before they reach the user.
///   3. Render: send a widget to the client, await answers, grade locally,
///      persist as a content block, and update SM-2 progress for any
///      target_lemma references.

import Anthropic from '@anthropic-ai/sdk'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  GeneratedQuizResult,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { lookupWord } from '../word-lookup'
import { newId, nowSec, abandonOtherSessions, type ToolContext, type ToolRegistration } from './shared'

const MAX_ITEMS = 10
const DEFAULT_ITEMS = 5
const HISTORY_LOOKBACK_TURNS = 12 // recent context the generator gets to see

// Server-side spec retains correct answers; client-facing GeneratedQuizItem
// strips them. We grade locally against this map.
export type QuizItemSpec =
  | {
      item_id: string
      kind: 'multiple-choice'
      prompt: string
      options: string[]
      correct_index: number
      explanation?: string
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'fill-blank'
      sentence: string
      expected: string
      accepted_answers?: string[]  // regional/spelling variants, e.g. ['Breze', 'Brezel', 'Brezen']
      hint?: string
      target_lemma?: string
      translation?: string   // English translation of the full sentence (required)
    }
  | {
      item_id: string
      kind: 'gender-pick'
      noun: string
      correct_article: 'der' | 'die' | 'das'
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'freeform'
      prompt: string
      expected: string
      accept_close?: boolean
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'translate'
      direction: 'to_en' | 'to_target'  // to_en = target-lang→EN, to_target = EN→target-lang
      source: string                     // sentence to translate
      reference: string                  // reference correct translation (grader may accept others)
      target_lemma?: string
    }

export const generateQuizTool: ToolRegistration = {
  tool: {
    name: 'generate_quiz',
    description:
      "Generate an ad-hoc quiz tailored to the current conversation. Use this when the user asks to be quizzed, drilled, or tested on what you've been talking about — vocabulary, grammar points, gender, articles, sentence translation, or comprehension. The server uses a sub-LLM to draft a mixed-format quiz (multiple-choice, fill-in-the-blank, gender-pick, freeform, translate). Translate items give the learner a full sentence to translate in either direction (German→English or English→German) and are graded by AI so any correct translation passes. Prefer this over the fixed-format flashcard/fill_blank/gender_quiz tools when the user wants something topical to the conversation rather than a generic SRS card. To run a quiz focused on sentence translation, set topic_hint to 'translation practice'.",
    input_schema: {
      type: 'object',
      properties: {
        count: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_ITEMS,
          description: `Number of items. Default ${DEFAULT_ITEMS}.`,
        },
        topic_hint: {
          type: 'string',
          description:
            'Optional hint about what the quiz should focus on (e.g. "café ordering", "past tense of sein", "der/die/das for body parts"). If omitted, the quiz draws from recent conversation.',
        },
        cefr_level: {
          type: 'string',
          enum: ['A1', 'A2', 'B1', 'B2'],
          description: "Target level. Omit to match the user's current level.",
        },
      },
      required: [],
    },
  },
  execute: executeGenerateQuiz,
}

async function executeGenerateQuiz(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send, targetLang, conversationHistory, conversationId, currentAssistantMsgId } = ctx
  if (!targetLang) return 'Please select a language first.'
  // For now only German is fully supported (gender-pick + word_lookup).
  if (targetLang.code !== 'deu' && targetLang.code !== 'de') {
    return `generate_quiz currently only supports German.`
  }

  const count = Math.max(1, Math.min(MAX_ITEMS, Number(input.count) || DEFAULT_ITEMS))
  const topicHint = typeof input.topic_hint === 'string' ? input.topic_hint : undefined
  const cefrLevel = typeof input.cefr_level === 'string' ? input.cefr_level : 'A2'

  // Pull the user's study list to give the generator something concrete to
  // anchor on. Lazy import to avoid pulling SQL into module load on the
  // hot path — composeStudyListInjection is otherwise unused here.
  const { composeStudyListInjection } = await import('./study-list')
  const studyList = await composeStudyListInjection(env, userId).catch(() => [])

  const conversationDigest = digestHistory(conversationHistory ?? [], HISTORY_LOOKBACK_TURNS)

  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

  let specs: QuizItemSpec[]
  let generatedTitle: string | undefined
  try {
    const result = await generateItems(anthropic, {
      count,
      topicHint,
      cefrLevel,
      conversationDigest,
      studyWords: studyList.map((s) => ({ lemma: s.lemma, gloss: s.gloss })),
    })
    specs = result.items
    generatedTitle = result.title
  } catch (err) {
    console.error('[iris] generate_quiz: generation failed:', err)
    return `Quiz generation failed: ${err instanceof Error ? err.message : String(err)}`
  }

  if (specs.length === 0) {
    return 'Quiz generation produced no items. Tell the user we tried but came up empty — try again with a different topic.'
  }

  const validated = await validateItems(specs, env, targetLang.code)
  if (validated.length === 0) {
    return 'Quiz items all failed validation (likely bad articles or empty answers). Tell the user we tried but the generator was hallucinating — try again.'
  }

  // Quality pass: drop fill-blank items whose hint contradicts the answer.
  const qualityPassed = await clarifyPrompts(await qualityFilter(validated, anthropic), anthropic)
  const finalSpecs = qualityPassed.length > 0 ? qualityPassed : validated

  const widgetId = newId()
  const items: GeneratedQuizItem[] = finalSpecs.map(redactItem)
  // Sanitize model-generated title: strip accidental "Quiz:" prefix, truncate.
  let sanitizedTitle = generatedTitle
    ? generatedTitle.replace(/^quiz\s*[:—-]\s*/i, '').trim().slice(0, 40)
    : undefined
  if (sanitizedTitle === '') sanitizedTitle = undefined
  // Prefer model title; fall back to truncated topicHint; last resort: level.
  const topicShort = topicHint ? topicHint.trim().slice(0, 28) + (topicHint.length > 28 ? '…' : '') : undefined
  const widgetTitle = sanitizedTitle || topicShort || cefrLevel
  const widget: GeneratedQuizWidget = {
    type: 'generated-quiz',
    widget_id: widgetId,
    title: widgetTitle,
    topic_hint: topicHint,
    items,
    cefr_level: cefrLevel,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  // Push a WidgetContentBlock so the assistant message is always completed
  // (not abandoned). widget_sessions restore only works if injectWidgetIntoTurn
  // can find the message in loadHistoryForClient — which only returns status=complete
  // messages. If fullAssistantText is empty AND turnWidgetBlocks is empty, the
  // outer condition in runTurn calls abandonMessage instead, so the message_id
  // stored in widget_sessions never appears in history, making restoration a no-op.
  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'generated-quiz',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  // Persist session so answers can be graded and the widget can resume.
  const t = nowSec()
  const content = JSON.stringify({
    type: 'generated-quiz',
    title: widgetTitle,
    topic_hint: topicHint,
    cefr_level: cefrLevel,
    items,   // client-visible (no correct answers)
    specs: finalSpecs,  // server-side specs with correct answers for grading
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'generated-quiz', ?, 'in_progress', ?, 0, ?)`
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  return `Quiz widget started — ${finalSpecs.length} items ready. The quiz is now active.`
}

// ---------------------------------------------------------------------------
// Sub-LLM: generation
// ---------------------------------------------------------------------------

interface GenerateOpts {
  count: number
  topicHint?: string
  cefrLevel: string
  conversationDigest: string
  studyWords: { lemma: string; gloss: string | null }[]
}

const SYSTEM_PROMPT = `You are an expert German tutor authoring a short ad-hoc quiz for a learner.
Output ONLY valid JSON — an object with a "title" and an "items" array. No prose, no markdown fences.

The object shape:
  {
    "title": "<2-5 word descriptive name for this quiz, e.g. 'Bakery Vocabulary', 'Past Tense Verbs', 'Café Ordering'>. Never use 'Quiz' as the title or include the CEFR level in it.",
    "items": [ ... ]
  }

Each item in the items array must have one of these shapes:

  { "kind": "multiple-choice", "prompt": "<question in English or German>",
    "options": ["<opt1>", "<opt2>", "<opt3>", "<opt4>"], "correct_index": <0-3>,
    "explanation": "<one sentence>", "target_lemma": "<base form, optional>" }

  { "kind": "fill-blank", "sentence": "<full German sentence with ___ for the blank>",
    "expected": "<the exact missing word, including capitalization>",
    "accepted_answers": ["<regional or spelling variant 1>", "<variant 2>"],
    "translation": "<English translation of the FULL sentence, with the blank filled in. MUST be pure English — no German words left in it. Required on every fill-blank item.>",
    "target_lemma": "<base form, optional>" }

  For accepted_answers: include common spelling and regional variants of the
  expected word. For example, Brötchen → ["Brötchen", "Breze", "Brezel", "Semmel"]
  if any of these would be acceptable in context. Leave the array empty or omit
  it if there are no meaningful variants.

  REQUIRED for every fill-blank item: "translation" (English translation with blank
  filled in, no German remaining). Items without a translation will be rejected.

  { "kind": "gender-pick", "noun": "<bare noun, no article, capitalized>",
    "correct_article": "der" | "die" | "das",
    "target_lemma": "<base form, lowercase>" }

  { "kind": "freeform", "prompt": "<question, can be in either language>",
    "expected": "<reference correct answer>", "accept_close": true,
    "target_lemma": "<base form, optional>" }

  { "kind": "translate",
    "direction": "to_en" | "to_target",
    "source": "<full sentence to translate>",
    "reference": "<one good reference translation>",
    "target_lemma": "<optional>" }

  For translate items:
  - direction "to_en": give a German sentence in source, English reference translation.
  - direction "to_target": give an English sentence in source, German reference translation.
  - source and reference must be complete sentences, not fragments.
  - reference is ONE correct answer; the grader will accept any valid translation, not only this one.
  - Use translate items to practice full-sentence comprehension and production, not single words.

Rules:
- gender-pick is NOMINATIVE ONLY (der/die/das). For den/dem/des/einer/einem
  or any other case-marked article, use kind="fill-blank" with the article
  itself as expected.
- Never invent compound words you're unsure of. Stick to common vocabulary.
- For nouns in gender-pick, you must be 100% confident in the article. If
  you are not sure, pick a different word — the validator WILL catch you.
- target_lemma is the dictionary base form (singular nominative for nouns,
  infinitive for verbs). Include it whenever an item tests a specific word.
- Mix item kinds naturally — don't make all items the same shape unless the
  user explicitly asked for one kind.
- TAUGHT MATERIAL RULE: Base quiz items on words, phrases, or grammar that
  appear in the conversation or on the learner's study list. At most 1 out of
  5 items (20%) may introduce genuinely new material at the same CEFR level.
  Do NOT test grammar concepts or vocabulary that the learner has never seen.
- For translate items with direction "to_target" (English → German), write
  the prompt as an explicit instruction: start source with "Translate into
  German: " so the learner knows what to do. Example: source =
  "Translate into German: Where do you come from?"
- QUALITY CHECK: Every question must be answerable from the conversation
  context or from general common knowledge. Never ask questions where the
  answer requires information not given (e.g. "What does it cost?" when no
  price was mentioned). The sentence with the answer filled in must be
  grammatically correct German.
- CONVERSATION CONSTRAINT: Items MUST only test vocabulary and grammar
  patterns that appear explicitly in the conversation history or the
  learner's study list shown above. "General common knowledge" does NOT
  justify testing vocabulary the learner has never encountered — if a
  word or grammar form is not present in the conversation or study list,
  do not test it. For a beginner with a short conversation, generate
  FEWER items rather than introducing untested material. A quiz that
  tests unknown material fails the learner's trust.
- CEFR LEVEL CONSTRAINT: Use the CEFR level to filter the complexity of
  language in your sentences and explanations, but do not use it as
  license to introduce vocabulary beyond what is in the conversation.
  An A1 learner who has only heard greetings must not be quizzed on
  noun genders or prepositional phrases they have never seen.
- TASK-NAMING RULE: Every "freeform" and "multiple-choice" prompt must
  say what KIND of answer the learner is to give, in plain words a
  beginner understands: "Write the contraction of 'in dem' as one word",
  "Which article completes ...?", "Translate this word into English",
  "Write the plural of ...", "Write the opposite of ...". A prompt that
  only describes the answer's shape ("... becomes ____ in one word",
  "Complete: 'in dem' = ____") is NOT acceptable: the learner cannot tell
  whether a contraction, a translation or a grammar label is wanted.
  If the task is still easy to misread, add a short second sentence, e.g.
  "(Hint: the two words merge into one.)".
  Name the KIND OF TASK (contraction, translation, plural, opposite,
  article, spelling), never the answer or its grammar form. This is
  separate from fill-blank "hint" fields, which must still never name a
  tense, infinitive, participle or conjugation.
- For translate items with direction "to_target": make the instruction
  unambiguous — phrase it as "Translate this sentence into German:" not
  "Translate into German:" so the learner knows they are translating
  the given source, not answering a question.`

async function generateItems(
  anthropic: Anthropic,
  opts: GenerateOpts,
): Promise<{ title: string | undefined; items: QuizItemSpec[] }> {
  const studyBlock =
    opts.studyWords.length > 0
      ? `\nThe learner has these words on their study list (prefer drawing from these when relevant):\n${opts.studyWords
          .slice(0, 30)
          .map((w) => `- ${w.lemma}${w.gloss ? ` (${w.gloss})` : ''}`)
          .join('\n')}`
      : ''

  const topicBlock = opts.topicHint
    ? `\nFocus the quiz on: ${opts.topicHint}`
    : ''

  const userPrompt = `Author a German quiz with up to ${opts.count} items at CEFR ${opts.cefrLevel}.${topicBlock}
IMPORTANT: Only test vocabulary and patterns present in the conversation below and/or the study list.
If the conversation is too short to support ${opts.count} items without introducing new material, generate fewer items.

Recent conversation between the tutor and learner:
${opts.conversationDigest || '(no conversation yet — return {"title":"No content yet","items":[]})'}
${studyBlock}

Return JSON object only.`

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: userPrompt }],
  })

  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim()

  // Strip ``` fences just in case the model added them.
  const stripped = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()

  let parsed: unknown
  try {
    parsed = JSON.parse(stripped)
  } catch {
    throw new Error(`generator returned non-JSON: ${text.slice(0, 120)}`)
  }

  // Accept both new object format { title, items } and legacy array format.
  let rawItems: unknown[]
  let generatedTitle: string | undefined
  if (Array.isArray(parsed)) {
    rawItems = parsed
  } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)) {
    const obj = parsed as Record<string, unknown>
    rawItems = obj.items as unknown[]
    generatedTitle = typeof obj.title === 'string' ? obj.title.trim() : undefined
  } else {
    throw new Error('generator did not return an array or {title, items} object')
  }

  const specs: QuizItemSpec[] = []
  for (const raw of rawItems) {
    const spec = parseItem(raw)
    if (spec) specs.push(spec)
  }
  return { title: generatedTitle, items: specs.slice(0, opts.count) }
}

/** Returns undefined when the hint names a tense, lemma, or grammatical form.
 *  The LLM prompt already instructs it not to include such hints; this is a
 *  server-side safety net so grammar-form hints are never sent to the client.
 */
export function sanitizeHint(hint: string): string | undefined {
  const lower = hint.toLowerCase()
  if (/\btense\b/.test(lower)) return undefined
  if (/\binfinitive\b/.test(lower)) return undefined
  if (/\bparticiple\b/.test(lower)) return undefined
  if (/\bkonjunktiv\b/.test(lower)) return undefined
  if (/\bconjugat/.test(lower)) return undefined
  // "of <word>" or "von <word>" followed by a probable verb lemma (-en ending)
  if (/\b(?:of|von)\s+\w+en\b/.test(lower)) return undefined
  return hint || undefined
}

function parseItem(raw: unknown): QuizItemSpec | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const kind = r.kind
  const item_id = newId()
  const target_lemma = typeof r.target_lemma === 'string' ? r.target_lemma : undefined

  if (kind === 'multiple-choice') {
    const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : ''
    const options = Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === 'string') : []
    const correct_index = Number(r.correct_index)
    if (!prompt || options.length < 2 || options.length > 6) return null
    if (!Number.isInteger(correct_index) || correct_index < 0 || correct_index >= options.length) return null
    const explanation = typeof r.explanation === 'string' ? r.explanation : undefined
    return { item_id, kind: 'multiple-choice', prompt, options, correct_index, explanation, target_lemma }
  }
  if (kind === 'fill-blank') {
    // Normalise any run of 3+ underscores to exactly '___' so the client's
    // split-on-'___' always works and no stray characters leak after the gap.
    const rawSentence = typeof r.sentence === 'string' ? r.sentence.trim() : ''
    const sentence = rawSentence.replace(/_{3,}/g, '___')
    const expected = typeof r.expected === 'string' ? r.expected.trim() : ''
    if (!sentence || !sentence.includes('___') || !expected) return null
    const rawHint = typeof r.hint === 'string' ? r.hint : undefined
    const hint = rawHint !== undefined ? sanitizeHint(rawHint) : undefined
    const translation = typeof r.translation === 'string' && r.translation.trim() ? r.translation.trim() : undefined
    const accepted_answers = Array.isArray(r.accepted_answers)
      ? r.accepted_answers.filter((a): a is string => typeof a === 'string' && a.length > 0)
      : undefined
    return {
      item_id,
      kind: 'fill-blank',
      sentence,
      expected,
      accepted_answers: accepted_answers?.length ? accepted_answers : undefined,
      hint,
      translation,
      target_lemma,
    }
  }
  if (kind === 'gender-pick') {
    const noun = typeof r.noun === 'string' ? r.noun.trim() : ''
    const correct_article = r.correct_article
    if (!noun) return null
    if (correct_article !== 'der' && correct_article !== 'die' && correct_article !== 'das') return null
    return { item_id, kind: 'gender-pick', noun, correct_article, target_lemma }
  }
  if (kind === 'freeform') {
    const prompt = typeof r.prompt === 'string' ? r.prompt.trim() : ''
    const expected = typeof r.expected === 'string' ? r.expected.trim() : ''
    if (!prompt || !expected) return null
    const accept_close = r.accept_close === undefined ? true : Boolean(r.accept_close)
    return { item_id, kind: 'freeform', prompt, expected, accept_close, target_lemma }
  }
  if (kind === 'translate') {
    const direction = r.direction
    if (direction !== 'to_en' && direction !== 'to_target') return null
    const source = typeof r.source === 'string' ? r.source.trim() : ''
    const reference = typeof r.reference === 'string' ? r.reference.trim() : ''
    if (!source || !reference) return null
    return { item_id, kind: 'translate', direction, source, reference, target_lemma }
  }
  return null
}

// ---------------------------------------------------------------------------
// Quality filter: Haiku checks hint/answer coherence for fill-blank items
// ---------------------------------------------------------------------------

/** Returns the subset of specs that pass a coherence check.
 *  Fill-blank items whose expected answer doesn't fit the sentence or
 *  contradicts the hint are dropped. Other item kinds are passed through.
 *  One Haiku call covers all fill-blank items in the quiz.
 *  Fails safe: on error, all specs pass (no items dropped). */
export async function qualityFilter(
  specs: QuizItemSpec[],
  anthropic: Anthropic,
): Promise<QuizItemSpec[]> {
  const fillBlanks = specs.filter((s): s is Extract<QuizItemSpec, { kind: 'fill-blank' }> =>
    s.kind === 'fill-blank' && !!s.hint,
  )
  if (fillBlanks.length === 0) return specs  // nothing to check

  const rows = fillBlanks.map((s, i) =>
    `${i + 1}. sentence: "${s.sentence}", expected: "${s.expected}", hint: "${s.hint}"`,
  ).join('\n')

  const prompt = `You are reviewing German fill-in-the-blank quiz items for coherence.
For each item below, check two things:
1. Does the expected answer grammatically fit the blank in the sentence?
2. If a hint is provided, does the expected answer match what the hint describes?

Report ONLY the item numbers that FAIL either check as a JSON array: {"bad": [1, 3, ...]}
If all items pass, return {"bad": []}.
No prose. No markdown fences.

Items:
${rows}`

  try {
    const resp = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    })
    const text = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text).join('').trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
    const parsed = JSON.parse(text) as { bad?: unknown[] }
    const badSet = new Set<number>(
      (parsed.bad ?? [])
        .filter((n): n is number => typeof n === 'number')
        .map((n) => n - 1),  // convert 1-indexed to 0-indexed
    )
    if (badSet.size === 0) return specs
    // Build set of item_ids to drop
    const dropIds = new Set(fillBlanks.filter((_, i) => badSet.has(i)).map((s) => s.item_id))
    const dropped = fillBlanks.filter((_, i) => badSet.has(i))
    if (dropped.length > 0) {
      console.warn(
        `[iris] quality_filter: dropped ${dropped.length} fill-blank item(s): ` +
        dropped.map((s) => `"${s.sentence}"`).join(', '),
      )
    }
    return specs.filter((s) => !dropIds.has(s.item_id))
  } catch (err) {
    console.warn('[iris] quality_filter: Haiku call failed, skipping:', err)
    return specs  // fail safe
  }
}

// ---------------------------------------------------------------------------
// Task-naming guard: Haiku rewrites freeform / multiple-choice prompts that
// do not say what kind of answer is wanted.
// ---------------------------------------------------------------------------

type PromptSpec = Extract<QuizItemSpec, { kind: 'freeform' | 'multiple-choice' }>

/** Rewrites freeform and multiple-choice prompts whose task is ambiguous
 *  (e.g. "'In dem' becomes ____ in one word" never says a contraction is
 *  wanted). One Haiku call covers all such items. The rewrite names the KIND
 *  of task, never the answer or its grammar form, and keeps the item's
 *  expected answer unchanged. Fails safe: on any error, or when the model's
 *  rewrite is empty or leaks the expected answer, the original prompt stays. */
export async function clarifyPrompts(
  specs: QuizItemSpec[],
  anthropic: Anthropic,
): Promise<QuizItemSpec[]> {
  const targets = specs.filter(
    (s): s is PromptSpec => s.kind === 'freeform' || s.kind === 'multiple-choice',
  )
  if (targets.length === 0) return specs

  const rows = targets.map((s, i) => {
    const answer = s.kind === 'freeform' ? s.expected : s.options[s.correct_index]
    return `${i + 1}. prompt: "${s.prompt}", correct answer: "${answer}"`
  }).join('\n')

  const prompt = `You review prompts of a German learner's quiz. The learner may be a beginner.
A prompt PASSES if it tells the learner what KIND of answer to give (for example
"Write the contraction of 'in dem' as one word", "Translate this word into English",
"Which article completes the sentence?"). A prompt FAILS if the learner has to
guess the task, for example "'In dem' becomes ____ in one word".

For each failing prompt, write a replacement that names the kind of task in
plain English, adding a short hint sentence only when needed. Never put the
correct answer into the replacement, and never name a grammar form of the
answer (tense, infinitive, participle).

Reply ONLY with JSON: {"rewrites": [{"n": 1, "prompt": "<replacement>"}]}
Leave out passing prompts. If all pass, reply {"rewrites": []}. No prose, no fences.

Items:
${rows}`

  try {
    const resp = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 800,
      messages: [{ role: 'user', content: prompt }],
    })
    const text = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text).join('').trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
    const parsed = JSON.parse(text) as { rewrites?: unknown[] }
    const byId = new Map<string, string>()
    for (const r of parsed.rewrites ?? []) {
      if (!r || typeof r !== 'object') continue
      const { n, prompt: newPrompt } = r as { n?: unknown; prompt?: unknown }
      if (typeof n !== 'number' || typeof newPrompt !== 'string') continue
      const target = targets[n - 1]
      const clean = newPrompt.trim()
      if (!target || !clean) continue
      const answer = (target.kind === 'freeform' ? target.expected : target.options[target.correct_index]).toLowerCase()
      // Never let a rewrite give the answer away (short answers are
      // checked as whole words so "im" does not match "improve").
      const lowerPrompt = clean.toLowerCase()
      const leaks = answer.length <= 3
        ? new RegExp(`(^|[^\\p{L}])${answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(lowerPrompt)
        : lowerPrompt.includes(answer)
      if (leaks) continue
      byId.set(target.item_id, clean)
    }
    if (byId.size === 0) return specs
    console.warn(`[iris] clarify_prompts: rewrote ${byId.size} prompt(s)`)
    return specs.map((s) => {
      const np = byId.get(s.item_id)
      return np && (s.kind === 'freeform' || s.kind === 'multiple-choice') ? { ...s, prompt: np } : s
    })
  } catch (err) {
    console.warn('[iris] clarify_prompts: Haiku call failed, skipping:', err)
    return specs  // fail safe
  }
}

// ---------------------------------------------------------------------------
// Validation: spot-check noun articles via word_lookup
// ---------------------------------------------------------------------------

export async function validateItems(
  specs: QuizItemSpec[],
  env: ToolContext['env'],
  langCode: string,
): Promise<QuizItemSpec[]> {
  const out: QuizItemSpec[] = []
  for (const spec of specs) {
    const ok = await validateOne(spec, env, langCode)
    if (ok) out.push(spec)
  }
  return out
}

async function validateOne(
  spec: QuizItemSpec,
  env: ToolContext['env'],
  langCode: string,
): Promise<boolean> {
  if (spec.kind === 'gender-pick') {
    const def = await lookupWord(env.DB, env.ANTHROPIC_API_KEY, spec.noun, langCode)
    if ('error' in def) return false
    if (!def.article) return false
    // Reject if the dictionary disagrees with the LLM's claimed article.
    if (def.article !== spec.correct_article) {
      console.warn(`[iris] generate_quiz: rejected gender-pick "${spec.noun}" — LLM said ${spec.correct_article}, dictionary says ${def.article}`)
      return false
    }
    return true
  }
  if (spec.kind === 'fill-blank') {
    // Sentence must contain exactly one '___' so the client can split on it.
    const blankCount = (spec.sentence.match(/___/g) ?? []).length
    if (blankCount !== 1) return false
    if (!spec.expected || spec.expected.length > 40) return false
    // Translation is required so the learner knows which word is wanted.
    if (!spec.translation) {
      console.warn(`[iris] generate_quiz: rejected fill-blank "${spec.sentence}" — missing translation`)
      return false
    }
    return true
  }
  if (spec.kind === 'multiple-choice') {
    // Defense against duplicate options or out-of-range correct_index.
    const set = new Set(spec.options.map((o) => o.trim().toLowerCase()))
    if (set.size !== spec.options.length) return false
    return true
  }
  if (spec.kind === 'freeform') {
    if (spec.expected.length > 200) return false
    return true
  }
  if (spec.kind === 'translate') {
    if (!spec.source || spec.source.length > 300) return false
    if (!spec.reference || spec.reference.length > 300) return false
    if (spec.direction !== 'to_en' && spec.direction !== 'to_target') return false
    return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Grading
// ---------------------------------------------------------------------------

export function gradeItems(
  specs: QuizItemSpec[],
  answers: GeneratedQuizItemAnswer[],
): GeneratedQuizItemResult[] {
  const answerMap = new Map<string, GeneratedQuizItemAnswer>()
  for (const a of answers) answerMap.set(a.item_id, a)
  return specs.map((spec) => gradeItem(spec, answerMap.get(spec.item_id)))
}

function gradeItem(
  spec: QuizItemSpec,
  answer: GeneratedQuizItemAnswer | undefined,
): GeneratedQuizItemResult {
  if (spec.kind === 'multiple-choice') {
    const selected_index =
      answer && answer.kind === 'multiple-choice' ? answer.selected_index : -1
    return {
      item_id: spec.item_id,
      kind: 'multiple-choice',
      prompt: spec.prompt,
      options: spec.options,
      correct_index: spec.correct_index,
      selected_index,
      correct: selected_index === spec.correct_index,
      explanation: spec.explanation,
    }
  }
  if (spec.kind === 'fill-blank') {
    const typed_answer =
      answer && answer.kind === 'fill-blank' ? answer.typed_answer : ''
    return {
      item_id: spec.item_id,
      kind: 'fill-blank',
      sentence: spec.sentence,
      expected: spec.expected,
      typed_answer,
      correct: normalizeGerman(typed_answer) === normalizeGerman(spec.expected),
      translation: spec.translation,
    }
  }
  if (spec.kind === 'gender-pick') {
    const hasAnswer = answer && answer.kind === 'gender-pick'
    const selected_article = hasAnswer ? answer.selected_article : null
    return {
      item_id: spec.item_id,
      kind: 'gender-pick',
      noun: spec.noun,
      correct_article: spec.correct_article,
      selected_article,
      correct: Boolean(hasAnswer) && selected_article === spec.correct_article,
    }
  }
  if (spec.kind === 'translate') {
    // Sync grading for translate is pessimistic: mark incorrect until async grader confirms.
    // gradeItemAsync overrides this with the Haiku verdict.
    const typed_answer = answer && answer.kind === 'translate' ? answer.typed_answer : ''
    return {
      item_id: spec.item_id,
      kind: 'translate',
      direction: spec.direction,
      source: spec.source,
      reference: spec.reference,
      typed_answer,
      correct: false,  // async grader will confirm
    }
  }
  // freeform
  const typed_answer = answer && answer.kind === 'freeform' ? answer.typed_answer : ''
  return {
    item_id: spec.item_id,
    kind: 'freeform',
    prompt: spec.prompt,
    expected: spec.expected,
    typed_answer,
    correct: matchesFreeform(typed_answer, spec.expected, spec.accept_close ?? true),
  }
}

// ---------------------------------------------------------------------------
// Async grading: Haiku for freeform + near-miss fill-blank
// ---------------------------------------------------------------------------

/** "Almost" answers do NOT count toward the correct score. */
const ALMOST_COUNTS_AS_CORRECT = false

interface HaikuGraderVerdict {
  verdict: 'correct' | 'almost' | 'wrong'
  feedback: string
  wrong_token_start?: number  // char index of the wrong token in the learner's answer
  wrong_token_end?: number    // exclusive end of the wrong token
  replacement?: string        // correct replacement token
  reason?: string             // one-line grammatical reason (e.g. "Dativ nach mit")
  also_correct?: string       // reference translation shown when user's wording differs (translate only)
}

async function callHaikuGrader(
  anthropic: Anthropic,
  input: {
    kind: 'fill-blank' | 'freeform'
    context: string   // sentence (fill-blank) or prompt (freeform)
    expected: string
    typed: string
  },
): Promise<HaikuGraderVerdict> {
  const prompt = `You are grading a German language quiz answer.

${input.context}
Expected answer: "${input.expected}"
Learner's answer: "${input.typed}"

Decide:
- "correct": same meaning, correct grammar (accepted synonym, minor spelling typo, word-order variant that is grammatically valid)
- "almost": clearly knows the right concept but ONE specific fixable surface error (wrong gender article, wrong case ending, missing umlaut, minor conjugation flip) — the core vocabulary and grammatical structure are right
- "wrong": wrong word choice, wrong grammatical structure, or the answer would be ungrammatical or change the meaning in context

IMPORTANT: "almost" requires that the word or structure used is otherwise correct for the same slot. If the learner used a word that cannot fill the same grammatical slot as the expected answer (e.g. an intransitive verb where a transitive one is required, or vice versa), that is "wrong", not "almost".

Feedback rules (apply all):
- Write in English.
- One sentence maximum.
- For "wrong": state the grammatical or semantic reason precisely (e.g. "'gehen' is intransitive and cannot take 'das Haus' as a direct object; use 'verlassen'"). Do NOT say "less precise" if the reason is a grammatical constraint.
- For "almost": name the EXACT surface error (e.g. "Umlaut missing: should be 'Brötchen', not 'Brotchen'").
- For "correct" with an alternate phrasing: briefly confirm acceptance (e.g. "'erzählen' means to tell/narrate — correct").

For "almost" answers ONLY: also identify the wrong token span in the learner's answer string (0-based character offsets), the correct replacement, and a short grammatical reason (e.g. "Dativ nach mit", "Akkusativ", "Pluralform").
For "correct" and "wrong" answers: omit wrong_token_start, wrong_token_end, replacement, reason.

Return JSON only:
{"verdict":"correct"|"almost"|"wrong","feedback":"...","wrong_token_start":N,"wrong_token_end":N,"replacement":"...","reason":"..."}
No prose, no markdown fences. Omit token fields when verdict is "correct" or "wrong".`

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    })

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim()

    const parsed = JSON.parse(text) as {
      verdict: string
      feedback: string
      wrong_token_start?: unknown
      wrong_token_end?: unknown
      replacement?: unknown
      reason?: unknown
    }
    const verdict =
      parsed.verdict === 'correct' || parsed.verdict === 'almost' || parsed.verdict === 'wrong'
        ? (parsed.verdict as 'correct' | 'almost' | 'wrong')
        : 'wrong'
    const result: HaikuGraderVerdict = {
      verdict,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
    }
    // Only include token fields for "almost"
    if (verdict === 'almost') {
      if (typeof parsed.wrong_token_start === 'number') result.wrong_token_start = parsed.wrong_token_start
      if (typeof parsed.wrong_token_end === 'number') result.wrong_token_end = parsed.wrong_token_end
      if (typeof parsed.replacement === 'string' && parsed.replacement) result.replacement = parsed.replacement
      if (typeof parsed.reason === 'string' && parsed.reason) result.reason = parsed.reason
    }
    return result
  } catch (err) {
    console.warn('[iris] grader Haiku failed, falling back to sync:', err)
    // Fallback: use the existing substring heuristic
    const syncCorrect = matchesFreeform(input.typed, input.expected, true)
    return { verdict: syncCorrect ? 'correct' : 'wrong', feedback: '' }
  }
}

/** Grade a translation answer. Any correct translation passes.
 *  For correct answers that differ from the reference, returns also_correct=reference.
 *  For almost, returns wrong token span + reason. */
async function callTranslateGrader(
  anthropic: Anthropic,
  input: {
    direction: 'to_en' | 'to_target'
    source: string
    reference: string
    typed: string
  },
): Promise<HaikuGraderVerdict> {
  const dirLabel = input.direction === 'to_en' ? 'German → English' : 'English → German'
  const prompt = `You are grading a ${dirLabel} translation exercise.

Source sentence: "${input.source}"
Reference translation: "${input.reference}"
Learner's translation: "${input.typed}"

Decide:
- "correct": The learner's translation accurately conveys the meaning of the source sentence with correct grammar. It does not need to match the reference word-for-word; any accurate translation passes.
- "almost": The learner clearly understood the sentence but has ONE specific fixable surface error (wrong gender, case ending, missing umlaut, minor conjugation flip, one word choice that slightly changes nuance). The overall structure and meaning are right.
- "wrong": Significant meaning lost, wrong grammatical structure, or the translation would seriously mislead a native speaker.

Feedback rules:
- Write in English.
- One sentence maximum.
- For "almost": name the EXACT surface error concisely (e.g. "Wrong article: should be 'dem Zug', not 'den Zug'").
- For "wrong": state the main problem precisely (e.g. "The word 'seit' requires present tense in German, not perfect").
- For "correct": If the learner's wording closely matches the reference, write an empty string. If it differs noticeably (different valid phrasing), briefly confirm ("Both phrasings are correct").

For "correct" answers: if the learner's answer differs noticeably from the reference, set also_correct to the reference translation so the learner can compare.
For "almost" answers ONLY: also identify the wrong token span in the learner's answer string (0-based character offsets), the correct replacement, and a short grammatical reason.
For "correct" and "wrong": omit wrong_token_start, wrong_token_end, replacement, reason.

Return JSON only:
{"verdict":"correct"|"almost"|"wrong","feedback":"...","also_correct":"...","wrong_token_start":N,"wrong_token_end":N,"replacement":"...","reason":"..."}
No prose, no markdown fences. Omit fields that do not apply.`

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 300,
      messages: [{ role: 'user', content: prompt }],
    })

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim()

    const parsed = JSON.parse(text) as {
      verdict: string
      feedback: string
      also_correct?: unknown
      wrong_token_start?: unknown
      wrong_token_end?: unknown
      replacement?: unknown
      reason?: unknown
    }
    const verdict =
      parsed.verdict === 'correct' || parsed.verdict === 'almost' || parsed.verdict === 'wrong'
        ? (parsed.verdict as 'correct' | 'almost' | 'wrong')
        : 'wrong'
    const result: HaikuGraderVerdict = {
      verdict,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
    }
    if (verdict === 'correct') {
      // Set also_correct when user's wording differs from reference
      if (typeof parsed.also_correct === 'string' && parsed.also_correct.trim()) {
        result.also_correct = parsed.also_correct.trim()
      }
    }
    if (verdict === 'almost') {
      if (typeof parsed.wrong_token_start === 'number') result.wrong_token_start = parsed.wrong_token_start
      if (typeof parsed.wrong_token_end === 'number') result.wrong_token_end = parsed.wrong_token_end
      if (typeof parsed.replacement === 'string' && parsed.replacement) result.replacement = parsed.replacement
      if (typeof parsed.reason === 'string' && parsed.reason) result.reason = parsed.reason
    }
    return result
  } catch (err) {
    console.warn('[iris] translate grader Haiku failed, marking wrong:', err)
    return { verdict: 'wrong', feedback: '' }
  }
}

/**
 * True when gradeItemAsync would send the learner's typed answer to
 * Anthropic. Keep in step with its branches; the consent gate in
 * IrisConversationDO relies on it (Apple 5.1.2(i)).
 */
export function needsAiGrading(
  spec: QuizItemSpec,
  answer: GeneratedQuizItemAnswer | undefined,
): boolean {
  if (spec.kind !== 'fill-blank' && spec.kind !== 'freeform' && spec.kind !== 'translate') return false
  const typed = answer && answer.kind === spec.kind ? answer.typed_answer : ''
  if (!typed.trim()) return false
  if (spec.kind !== 'fill-blank') return true
  const normalTyped = normalizeGerman(typed)
  return ![spec.expected, ...(spec.accepted_answers ?? [])].some(
    (alt) => normalizeGerman(alt) === normalTyped,
  )
}

export async function gradeItemAsync(
  spec: QuizItemSpec,
  answer: GeneratedQuizItemAnswer | undefined,
  anthropic: Anthropic,
): Promise<GeneratedQuizItemResult> {
  if (spec.kind === 'fill-blank') {
    const typed = answer && answer.kind === 'fill-blank' ? answer.typed_answer : ''
    if (!typed.trim()) {
      return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: false, translation: spec.translation }
    }
    const normalTyped = normalizeGerman(typed)
    const normalExpected = normalizeGerman(spec.expected)
    if (normalTyped === normalExpected) {
      return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: true, translation: spec.translation }
    }
    // Check accepted_answers list (regional/spelling variants) before calling Haiku
    if (spec.accepted_answers?.length) {
      for (const alt of spec.accepted_answers) {
        if (normalizeGerman(alt) === normalTyped) {
          return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: true, translation: spec.translation }
        }
      }
    }
    // Near-miss: ask Haiku
    const verdict = await callHaikuGrader(anthropic, {
      kind: 'fill-blank',
      context: `Sentence (with blank): "${spec.sentence}"`,
      expected: spec.expected,
      typed,
    })
    return {
      item_id: spec.item_id,
      kind: 'fill-blank',
      sentence: spec.sentence,
      expected: spec.expected,
      typed_answer: typed,
      correct: verdict.verdict === 'correct',
      almost: verdict.verdict === 'almost' || undefined,
      feedback: verdict.feedback || undefined,
      wrong_token_start: verdict.wrong_token_start,
      wrong_token_end: verdict.wrong_token_end,
      replacement: verdict.replacement,
      reason: verdict.reason,
      translation: spec.translation,
    }
  }

  if (spec.kind === 'freeform') {
    const typed = answer && answer.kind === 'freeform' ? answer.typed_answer : ''
    if (!typed.trim()) {
      return { item_id: spec.item_id, kind: 'freeform', prompt: spec.prompt, expected: spec.expected, typed_answer: typed, correct: false }
    }
    const verdict = await callHaikuGrader(anthropic, {
      kind: 'freeform',
      context: `Question: "${spec.prompt}"`,
      expected: spec.expected,
      typed,
    })
    return {
      item_id: spec.item_id,
      kind: 'freeform',
      prompt: spec.prompt,
      expected: spec.expected,
      typed_answer: typed,
      correct: verdict.verdict === 'correct',
      almost: verdict.verdict === 'almost' || undefined,
      feedback: verdict.feedback || undefined,
      wrong_token_start: verdict.wrong_token_start,
      wrong_token_end: verdict.wrong_token_end,
      replacement: verdict.replacement,
      reason: verdict.reason,
    }
  }

  if (spec.kind === 'translate') {
    const typed = answer && answer.kind === 'translate' ? answer.typed_answer : ''
    if (!typed.trim()) {
      return {
        item_id: spec.item_id,
        kind: 'translate',
        direction: spec.direction,
        source: spec.source,
        reference: spec.reference,
        typed_answer: typed,
        correct: false,
      }
    }
    const verdict = await callTranslateGrader(anthropic, {
      direction: spec.direction,
      source: spec.source,
      reference: spec.reference,
      typed,
    })
    return {
      item_id: spec.item_id,
      kind: 'translate',
      direction: spec.direction,
      source: spec.source,
      reference: spec.reference,
      typed_answer: typed,
      correct: verdict.verdict === 'correct' || (ALMOST_COUNTS_AS_CORRECT && verdict.verdict === 'almost'),
      almost: verdict.verdict === 'almost' || undefined,
      feedback: verdict.feedback || undefined,
      wrong_token_start: verdict.wrong_token_start,
      wrong_token_end: verdict.wrong_token_end,
      replacement: verdict.replacement,
      reason: verdict.reason,
      also_correct: verdict.also_correct,
    }
  }

  // multiple-choice and gender-pick: sync grading is perfect, skip Haiku
  return gradeItem(spec, answer)
}

export async function gradeItemsAsync(
  specs: QuizItemSpec[],
  answers: GeneratedQuizItemAnswer[],
  anthropic: Anthropic,
  _targetLangCode: string,
): Promise<GeneratedQuizItemResult[]> {
  const answerMap = new Map<string, GeneratedQuizItemAnswer>()
  for (const a of answers) answerMap.set(a.item_id, a)
  return Promise.all(specs.map((spec) => gradeItemAsync(spec, answerMap.get(spec.item_id), anthropic)))
}

export function normalizeGerman(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[.,!?;:]/g, '')
}

function matchesFreeform(typed: string, expected: string, acceptClose: boolean): boolean {
  if (!typed.trim()) return false
  const a = normalizeGerman(typed)
  const b = normalizeGerman(expected)
  if (a === b) return true
  if (!acceptClose) return false
  // Accept if expected is a substring of typed or vice versa (handles
  // articles, "to ___" infinitive prefixes, trailing punctuation).
  if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) return true
  return false
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

function digestHistory(history: Anthropic.MessageParam[], lookback: number): string {
  if (history.length === 0) return ''
  const tail = history.slice(-lookback)
  const lines: string[] = []
  for (const msg of tail) {
    const text = extractText(msg.content)
    if (!text) continue
    const role = msg.role === 'user' ? 'Learner' : 'Tutor'
    lines.push(`${role}: ${text.slice(0, 240)}`)
  }
  return lines.join('\n')
}

function extractText(content: Anthropic.MessageParam['content']): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if ('text' in block && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join(' ').trim()
}

function redactItem(spec: QuizItemSpec): GeneratedQuizItem {
  if (spec.kind === 'multiple-choice') {
    return {
      item_id: spec.item_id,
      kind: 'multiple-choice',
      prompt: spec.prompt,
      options: spec.options,
      correct_index: spec.correct_index,
      target_lemma: spec.target_lemma,
    }
  }
  if (spec.kind === 'fill-blank') {
    return {
      item_id: spec.item_id,
      kind: 'fill-blank',
      sentence: spec.sentence,
      hint: spec.hint,
      expected: spec.expected,  // included for immediate client-side feedback
      target_lemma: spec.target_lemma,
      translation: spec.translation,
    }
  }
  if (spec.kind === 'gender-pick') {
    return {
      item_id: spec.item_id,
      kind: 'gender-pick',
      noun: spec.noun,
      correct_article: spec.correct_article,
      target_lemma: spec.target_lemma,
    }
  }
  if (spec.kind === 'translate') {
    return {
      item_id: spec.item_id,
      kind: 'translate',
      direction: spec.direction,
      source: spec.source,
      reference: spec.reference,  // included so client can show "Also correct"
      target_lemma: spec.target_lemma,
    }
  }
  return {
    item_id: spec.item_id,
    kind: 'freeform',
    prompt: spec.prompt,
    expected: spec.expected,  // included for immediate client-side feedback
    target_lemma: spec.target_lemma,
  }
}

function describeItemResult(r: GeneratedQuizItemResult): string {
  if (r.kind === 'multiple-choice') return r.prompt.slice(0, 60)
  if (r.kind === 'fill-blank') return r.sentence.replace('___', `[${r.expected}]`).slice(0, 60)
  if (r.kind === 'gender-pick') return `${r.correct_article} ${r.noun}`
  if (r.kind === 'translate') return r.source.slice(0, 60)
  return r.prompt.slice(0, 60)
}

// ---------------------------------------------------------------------------
// Quiz attempt persistence
// ---------------------------------------------------------------------------

/** Extract display prompt and correct answer text from a graded result. */
export function extractPromptExpected(r: GeneratedQuizItemResult): {
  prompt: string
  expected: string
} {
  if (r.kind === 'multiple-choice') {
    return { prompt: r.prompt, expected: r.options[r.correct_index] ?? '' }
  }
  if (r.kind === 'fill-blank') {
    return { prompt: r.sentence, expected: r.expected }
  }
  if (r.kind === 'gender-pick') {
    return { prompt: r.noun, expected: r.correct_article }
  }
  if (r.kind === 'translate') {
    return { prompt: r.source, expected: r.reference }
  }
  // freeform
  return { prompt: r.prompt, expected: r.expected }
}

/** Extract what the user actually typed or selected (null = skipped). */
export function extractUserAnswer(r: GeneratedQuizItemResult): string | null {
  if (r.kind === 'multiple-choice') {
    return r.selected_index >= 0 ? (r.options[r.selected_index] ?? null) : null
  }
  if (r.kind === 'fill-blank') {
    return r.typed_answer || null
  }
  if (r.kind === 'gender-pick') {
    return r.selected_article
  }
  // freeform
  return r.typed_answer || null
}

export async function storeQuizAttempt(
  db: D1Database,
  userId: string,
  language: string,
  topic: string | undefined,
  cefrLevel: string,
  startedAt: number,
  specs: QuizItemSpec[],
  results: GeneratedQuizItemResult[],
  title?: string,
  sourceWidgetId?: string,
): Promise<string> {
  const attemptId = newId()
  const now = nowSec()
  const correctCount = results.filter((r) => r.correct).length

  await db
    .prepare(
      `INSERT INTO quiz_attempts
         (id, user_id, language, source, topic, cefr_level,
          started_at, completed_at, score_correct, score_total, created_at,
          title, items_json, source_widget_id)
       VALUES (?, ?, ?, 'generate_quiz', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      attemptId,
      userId,
      language,
      topic ?? null,
      cefrLevel,
      startedAt,
      now,
      correctCount,
      results.length,
      now,
      title ?? null,
      results.length > 0 ? JSON.stringify(results) : null,
      sourceWidgetId ?? null,
    )
    .run()

  if (results.length > 0) {
    const stmts = results.map((r, i) => {
      const spec = specs[i]
      const { prompt, expected } = extractPromptExpected(r)
      const userAnswer = extractUserAnswer(r)
      return db
        .prepare(
          `INSERT INTO quiz_answers
             (id, attempt_id, question_index, prompt, expected,
              user_answer, correct, lemma, answered_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          newId(),
          attemptId,
          i,
          prompt,
          expected,
          userAnswer,
          r.correct ? 1 : 0,
          spec.target_lemma ?? null,
          now,
        )
    })
    await db.batch(stmts)
  }

  return attemptId
}

// ---------------------------------------------------------------------------
// Exported for tests
// ---------------------------------------------------------------------------

export const __test__ = {
  parseItem,
  validateOne,
  gradeItems,
  normalizeGerman,
  matchesFreeform,
  extractPromptExpected,
  extractUserAnswer,
  sanitizeHint,
}
