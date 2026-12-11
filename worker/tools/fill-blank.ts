import type {
  FillBlankWidget,
  FillBlankCard,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { newId, nowSec, abandonOtherSessions, type ToolContext, type ToolRegistration } from './shared'

/** Cheap check: returns true when the user has at least one introduced word. */
async function hasIntroducedWords(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT COUNT(*) AS c FROM user_vocab_progress WHERE user_id = ? AND first_seen_at IS NOT NULL')
    .bind(userId)
    .first<{ c: number }>()
  return (row?.c ?? 0) > 0
}

export function normalizeGerman(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
}

export const fillBlankTool: ToolRegistration = {
  tool: {
    name: 'fill_blank',
    description: 'Start a vocabulary cloze exercise. The server selects vocabulary words the user is studying and presents each word\'s example sentence with that word blanked out; the user types the missing word. Use when the user wants to practice vocabulary — reinforcing words they have learned by recalling them in context. Do not use this for grammar drills; use generate_quiz for grammar practice.',
    input_schema: {
      type: 'object' as const,
      properties: {
        count: {
          type: 'integer',
          minimum: 1,
          maximum: 10,
          description: 'Number of sentences. Default 5.'
        },
        cefr_level: {
          type: 'string',
          enum: ['A1', 'A2', 'B1'],
          description: 'Target CEFR level. Omit to use the user\'s current level.'
        },
        focus: {
          type: 'string',
          enum: ['verbs', 'articles', 'prepositions', 'mixed'],
          description: 'Focus on a specific part of speech. Omit for mixed practice.'
        },
      },
      required: [],
    },
  },
  execute: executeFillBlank,
}

async function executeFillBlank(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send, targetLang, conversationId, currentAssistantMsgId } = ctx

  if (!targetLang) return 'Please select a language first.'

  const count = Math.max(1, Math.min(10, Number(input.count) || 5))
  const cefrLevel = (input.cefr_level as string) || undefined
  const focus = (input.focus as string) || undefined

  // Build focus filter for pos
  let partOfSpeechFilter = ''
  if (focus === 'verbs') {
    partOfSpeechFilter = "AND v.pos = 'verb'"
  } else if (focus === 'articles') {
    partOfSpeechFilter = "AND v.pos = 'article'"
  } else if (focus === 'prepositions') {
    partOfSpeechFilter = "AND v.pos = 'preposition'"
  }

  const cefrFilter = cefrLevel ? `AND v.cefr_level = '${cefrLevel}'` : ''

  // Enforce seen-only filter: only drill words the learner has been introduced to.
  // Falls back to unrestricted if no introduced words exist (brand-new user).
  const seenFilter = await hasIntroducedWords(env.DB, userId) ? 'AND p.first_seen_at IS NOT NULL' : ''

  // Query vocab items that have example sentences
  const result = await env.DB
    .prepare(
      `SELECT v.id, v.lemma, v.display, v.article, v.cefr_level, v.pos,
              e.id as example_id, e.sentence_de, e.sentence_en
       FROM vocab_items v
       INNER JOIN vocab_examples e ON e.vocab_item_id = v.id
       LEFT JOIN user_vocab_progress p ON p.vocab_item_id = v.id AND p.user_id = ?
       WHERE v.language = ? ${cefrFilter} ${partOfSpeechFilter} ${seenFilter}
       ORDER BY
         CASE WHEN p.due_at IS NULL THEN 0 ELSE 1 END,
         CASE WHEN p.due_at IS NOT NULL AND p.due_at <= ? THEN 0 ELSE 1 END,
         v.cefr_level ASC,
         RANDOM()
       LIMIT ?`,
    )
    .bind(userId, targetLang.code, Math.floor(Date.now() / 1000), count * 3)
    .all<{
      id: number
      lemma: string
      display: string
      article: string | null
      cefr_level: string
      pos: string | null
      example_id: number
      sentence_de: string
      sentence_en: string | null
    }>()

  if (!result.results || result.results.length === 0) {
    if (focus) {
      return `No ${focus} available for this level with example sentences.`
    }
    return 'No example sentences available for this language/level.'
  }

  // Build cards by blanking out the lemma in each example sentence
  const cards: FillBlankCard[] = []
  const serverState: Record<string, { expected: string; vocab_id: string; lemma: string }> = {}

  for (const row of result.results) {
    if (cards.length >= count) break

    const lemma = row.lemma
    const sentence = row.sentence_de

    // Try to find the lemma (or a variant) in the sentence
    const lemmaNormalized = normalizeGerman(lemma)

    // Find the word in the sentence that matches the lemma
    const words = sentence.split(/\s+/)
    let blankIndex = -1
    let originalWord = ''

    for (let i = 0; i < words.length; i++) {
      const wordNormalized = normalizeGerman(words[i].replace(/[.,!?;:]/g, ''))
      if (wordNormalized === lemmaNormalized || wordNormalized.includes(lemmaNormalized) || lemmaNormalized.includes(wordNormalized)) {
        blankIndex = i
        originalWord = words[i].replace(/[.,!?;:]/g, '')
        break
      }
    }

    // If we couldn't find the lemma in the sentence, skip it
    if (blankIndex === -1) {
      continue
    }

    // Replace the word with ___
    const blankedWords = [...words]
    const punctuation = words[blankIndex].match(/[.,!?;:]$/)?.[0] || ''
    blankedWords[blankIndex] = '___' + punctuation
    const blankedSentence = blankedWords.join(' ')

    const cardId = newId()
    cards.push({
      card_id: cardId,
      sentence: blankedSentence,
      hint: undefined,
      vocab_id: lemma,
      translation: row.sentence_en ?? undefined,
    })

    serverState[cardId] = {
      expected: originalWord,
      vocab_id: lemma,
      lemma,
    }
  }

  if (cards.length === 0) {
    return 'Unable to generate cards — no suitable example sentences found.'
  }

  const cefrLevelActual = result.results[0]?.cefr_level || 'A1'
  const widgetId = newId()

  const widget: FillBlankWidget = {
    type: 'fill-blank',
    widget_id: widgetId,
    cards,
    cefr_level: cefrLevelActual,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'fill-blank',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  const t = nowSec()
  const content = JSON.stringify({
    type: 'fill-blank',
    cefr_level: cefrLevelActual,
    cards,
    server_state: serverState,
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'fill-blank', ?, 'in_progress', ?, 0, ?)`
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  return `Fill-in-the-blank widget started — ${cards.length} sentences ready.`
}
