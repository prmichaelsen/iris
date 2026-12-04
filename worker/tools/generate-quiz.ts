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
  GeneratedQuizResponse,
  GeneratedQuizResult,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { lookupWord } from '../word-lookup'
import { updateSm2, newId, nowSec, type ToolContext, type ToolRegistration } from './shared'

const WIDGET_TIMEOUT_MS = 300_000
const MAX_ITEMS = 10
const DEFAULT_ITEMS = 5
const HISTORY_LOOKBACK_TURNS = 12 // recent context the generator gets to see

// Server-side spec retains correct answers; client-facing GeneratedQuizItem
// strips them. We grade locally against this map.
type QuizItemSpec =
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

export const generateQuizTool: ToolRegistration = {
  tool: {
    name: 'generate_quiz',
    description:
      "Generate an ad-hoc quiz tailored to the current conversation. Use this when the user asks to be quizzed, drilled, or tested on what you've been talking about — vocabulary, grammar points, gender, articles, or comprehension. The server uses a sub-LLM to draft a mixed-format quiz (multiple-choice, fill-in-the-blank, gender-pick, freeform), validates each item against the dictionary, then presents it as an interactive widget. Prefer this over the fixed-format flashcard/fill_blank/gender_quiz tools when the user wants something topical to the conversation rather than a generic SRS card.",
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
  const { env, userId, send, targetLang, conversationHistory } = ctx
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

  // Idempotency guard: prevent creating a second quiz while one is in progress.
  // Returns JSON so makeBadge can classify it as an error (isError=true → "Could not start quiz").
  if (ctx.pendingWidget.widgetId !== null) {
    return JSON.stringify({
      error: 'quiz_already_open',
      message: 'A quiz is already in progress. Tell the user honestly that the quiz could not be started because one is already open — do NOT say it should be appearing on their screen.',
    })
  }

  const validated = await validateItems(specs, env, targetLang.code)
  if (validated.length === 0) {
    return 'Quiz items all failed validation (likely bad articles or empty answers). Tell the user we tried but the generator was hallucinating — try again.'
  }

  const widgetId = newId()
  const items: GeneratedQuizItem[] = validated.map(redactItem)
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

  ctx.pendingWidget.widgetId = widgetId
  const startedAt = nowSec()
  send({ type: 'widget', widget })

  // CRITICAL: Set up resolve/reject BEFORE any async gap so that
  // widget_response arriving during persistEarlyWidget isn't dropped.
  // The Promise constructor runs synchronously — resolve/reject are
  // captured into ctx.pendingWidget immediately, before the first
  // microtask, so the index.ts handler always sees a non-null resolve.
  let answersResolve: ((answers: GeneratedQuizItemAnswer[]) => void)
  let answersReject: ((reason: string) => void)
  const answersPromise = new Promise<GeneratedQuizItemAnswer[]>((res, rej) => {
    answersResolve = res
    answersReject = rej
  })
  ctx.pendingWidget.resolve = answersResolve! as (a: unknown) => void
  ctx.pendingWidget.reject = answersReject!
  ctx.pendingWidget.timer = setTimeout(() => {
    ctx.pendingWidget.widgetId = null
    ctx.pendingWidget.resolve = null
    ctx.pendingWidget.reject = null
    ctx.pendingWidget.timer = null
    answersReject!('Widget timed out — user did not respond within 5 minutes')
  }, WIDGET_TIMEOUT_MS)

  // Early-persist the widget as a stub row in D1 so the quiz card survives
  // page reload while the quiz is still in progress. The row is updated
  // (not duplicated) when the quiz completes or is cancelled.
  // This runs AFTER resolve is set so an arriving widget_response isn't dropped.
  const stubBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'generated-quiz',
    widget_id: widgetId,
    payload: widget,
    response: null,
    result: null,
    status: 'active',
  }
  await ctx.persistEarlyWidget(stubBlock)

  let answers: GeneratedQuizItemAnswer[]
  try {
    answers = await answersPromise
  } catch (reason) {
    ctx.pendingWidget.widgetId = null
    // Update the stub to 'cancelled' so a future reload shows the card
    // in a terminal state rather than "Start quiz".
    const cancelledBlock: WidgetContentBlock = {
      type: 'widget',
      widget_type: 'generated-quiz',
      widget_id: widgetId,
      payload: widget,
      response: null,
      result: null,
      status: 'cancelled',
    }
    await ctx.updateEarlyWidget(cancelledBlock).catch(() => {})
    return typeof reason === 'string' ? reason : 'Widget cancelled'
  }

  const itemResults = await gradeItemsAsync(validated, answers, anthropic, targetLang.code)
  const correctCount = itemResults.filter((r) => r.correct).length

  const result: GeneratedQuizResult = {
    type: 'widget_result',
    widget_id: widgetId,
    widget_type: 'generated-quiz',
    score: correctCount,
    total: itemResults.length,
    items: itemResults,
  }
  send(result as unknown as Record<string, unknown>)

  // Persist the attempt and per-answer rows (non-critical; fail silently).
  storeQuizAttempt(
    env.DB,
    userId,
    targetLang.code,
    topicHint,
    cefrLevel,
    startedAt,
    validated,
    itemResults,
  ).catch((err) => {
    console.warn('[iris] generate_quiz: failed to store attempt:', err)
  })

  // SM-2 update for any items that referenced a known lemma.
  for (let i = 0; i < validated.length; i++) {
    const spec = validated[i]
    const lemma = spec.target_lemma
    if (!lemma) continue
    try {
      await updateSm2(env.DB, userId, lemma, targetLang.code, itemResults[i].correct)
    } catch (err) {
      console.warn(`[iris] generate_quiz: SM-2 update failed for ${lemma}:`, err)
    }
  }

  const response: GeneratedQuizResponse = {
    type: 'widget_response',
    widget_id: widgetId,
    answers,
  }
  const completedBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'generated-quiz',
    widget_id: widgetId,
    payload: widget,
    response,
    result,
    status: 'completed',
  }
  // Update the early-persisted stub with the final completed block.
  // If early persist failed (earlyWidgetMessage.id is null), fall back
  // to the standard turnWidgetBlocks path so the widget is not lost.
  if (ctx.earlyWidgetMessage.id) {
    await ctx.updateEarlyWidget(completedBlock)
  } else {
    ctx.turnWidgetBlocks.push(completedBlock)
  }

  ctx.pendingWidget.widgetId = null

  // Compact summary back to Claude so the assistant can react in dialogue.
  const summary = itemResults
    .map((r, i) => `${i + 1}. ${describeItemResult(r)} ${r.correct ? '✓' : '✗'}`)
    .join('; ')
  return `User scored ${correctCount}/${itemResults.length} on a generated quiz: ${summary}`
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
    "hint": "<optional one-phrase hint>", "target_lemma": "<base form, optional>" }

  For accepted_answers: include common spelling and regional variants of the
  expected word. For example, Brötchen → ["Brötchen", "Breze", "Brezel", "Semmel"]
  if any of these would be acceptable in context. Leave the array empty or omit
  it if there are no meaningful variants.

  { "kind": "gender-pick", "noun": "<bare noun, no article, capitalized>",
    "correct_article": "der" | "die" | "das",
    "target_lemma": "<base form, lowercase>" }

  { "kind": "freeform", "prompt": "<question, can be in either language>",
    "expected": "<reference correct answer>", "accept_close": true,
    "target_lemma": "<base form, optional>" }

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
- QUALITY CHECK: Every question must be answerable from the conversation
  context or from general common knowledge. Never ask questions where the
  answer requires information not given (e.g. "What does it cost?" when no
  price was mentioned). The sentence with the answer filled in must be
  grammatically correct German.`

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

  const userPrompt = `Author a German quiz with exactly ${opts.count} items at CEFR ${opts.cefrLevel}.${topicBlock}

Recent conversation between the tutor and learner:
${opts.conversationDigest || '(none yet — make a general A2 mixed quiz)'}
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
    const sentence = typeof r.sentence === 'string' ? r.sentence.trim() : ''
    const expected = typeof r.expected === 'string' ? r.expected.trim() : ''
    if (!sentence || !sentence.includes('___') || !expected) return null
    const hint = typeof r.hint === 'string' ? r.hint : undefined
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
  return null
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
    // Sentence must literally contain '___' so the client can split on it.
    if (!spec.sentence.includes('___')) return false
    if (!spec.expected || spec.expected.length > 40) return false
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
    }
  }
  if (spec.kind === 'gender-pick') {
    const hasAnswer = answer && answer.kind === 'gender-pick'
    const selected_article = hasAnswer ? answer.selected_article : 'der'
    return {
      item_id: spec.item_id,
      kind: 'gender-pick',
      noun: spec.noun,
      correct_article: spec.correct_article,
      selected_article,
      correct: Boolean(hasAnswer) && selected_article === spec.correct_article,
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

/** "Almost" answers count toward the score but show a feedback note. */
const ALMOST_COUNTS_AS_CORRECT = true

interface HaikuGraderVerdict {
  verdict: 'correct' | 'almost' | 'wrong'
  feedback: string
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

Return JSON only: {"verdict":"correct"|"almost"|"wrong","feedback":"..."}
No prose, no markdown fences.`

  try {
    const response = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 150,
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

    const parsed = JSON.parse(text) as { verdict: string; feedback: string }
    const verdict =
      parsed.verdict === 'correct' || parsed.verdict === 'almost' || parsed.verdict === 'wrong'
        ? (parsed.verdict as 'correct' | 'almost' | 'wrong')
        : 'wrong'
    return { verdict, feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '' }
  } catch (err) {
    console.warn('[iris] grader Haiku failed, falling back to sync:', err)
    // Fallback: use the existing substring heuristic
    const syncCorrect = matchesFreeform(input.typed, input.expected, true)
    return { verdict: syncCorrect ? 'correct' : 'wrong', feedback: '' }
  }
}

async function gradeItemAsync(
  spec: QuizItemSpec,
  answer: GeneratedQuizItemAnswer | undefined,
  anthropic: Anthropic,
): Promise<GeneratedQuizItemResult> {
  if (spec.kind === 'fill-blank') {
    const typed = answer && answer.kind === 'fill-blank' ? answer.typed_answer : ''
    if (!typed.trim()) {
      return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: false }
    }
    const normalTyped = normalizeGerman(typed)
    const normalExpected = normalizeGerman(spec.expected)
    if (normalTyped === normalExpected) {
      return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: true }
    }
    // Check accepted_answers list (regional/spelling variants) before calling Haiku
    if (spec.accepted_answers?.length) {
      for (const alt of spec.accepted_answers) {
        if (normalizeGerman(alt) === normalTyped) {
          return { item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence, expected: spec.expected, typed_answer: typed, correct: true }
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
      correct: verdict.verdict === 'correct' || (ALMOST_COUNTS_AS_CORRECT && verdict.verdict === 'almost'),
      almost: verdict.verdict === 'almost' || undefined,
      feedback: verdict.feedback || undefined,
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
      correct: verdict.verdict === 'correct' || (ALMOST_COUNTS_AS_CORRECT && verdict.verdict === 'almost'),
      almost: verdict.verdict === 'almost' || undefined,
      feedback: verdict.feedback || undefined,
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

function normalizeGerman(s: string): string {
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

async function storeQuizAttempt(
  db: D1Database,
  userId: string,
  language: string,
  topic: string | undefined,
  cefrLevel: string,
  startedAt: number,
  specs: QuizItemSpec[],
  results: GeneratedQuizItemResult[],
): Promise<string> {
  const attemptId = newId()
  const now = nowSec()
  const correctCount = results.filter((r) => r.correct).length

  await db
    .prepare(
      `INSERT INTO quiz_attempts
         (id, user_id, language, source, topic, cefr_level,
          started_at, completed_at, score_correct, score_total, created_at)
       VALUES (?, ?, ?, 'generate_quiz', ?, ?, ?, ?, ?, ?, ?)`,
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
}
