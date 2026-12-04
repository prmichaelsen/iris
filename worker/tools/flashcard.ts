import type {
  FlashcardMatchingWidget,
  FlashcardMatchingCard,
} from '../../shared/types/widgets'
import { pickVocab, ensureGlossesAndDistractors, newId, nowSec, type ToolContext, type ToolRegistration } from './shared'

export const flashcardTool: ToolRegistration = {
  tool: {
    name: 'flashcard',
    description: `Start an interactive quiz widget. Available modes: matching (show German word, pick English translation from 4 options), gender-pick (show German noun without article, pick der/die/das). Use matching for vocabulary practice. Use gender-pick when the user asks about noun genders, articles, der/die/das, or gender quizzes. Always try the tool — never tell the user a mode is unavailable without calling it first.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        mode: {
          type: 'string',
          enum: ['matching', 'gender-pick'],
          description: 'Quiz mode. matching: translate vocab; gender-pick: choose der/die/das for German nouns.',
        },
        count: { type: 'integer', minimum: 1, maximum: 20, description: 'Number of cards (1-20). Default 10.' },
        cefr_level: { type: 'string', enum: ['A1', 'A2', 'B1'], description: 'Target CEFR level. Omit to auto-detect.' },
      },
      required: ['mode'],
    },
  },
  execute: executeFlashcard,
}

async function executeFlashcard(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send, targetLang, conversationId, currentAssistantMsgId } = ctx

  if (!targetLang) return 'Please select a language first.'
  const mode = input.mode as string
  if (mode !== 'matching') return 'Only matching mode is supported by this executor.'
  const count = Math.max(1, Math.min(20, Number(input.count) || 10))
  const cefrLevel = (input.cefr_level as string) || undefined

  const vocabCards = await pickVocab(env.DB, userId, targetLang.code, count, cefrLevel)
  if (vocabCards.length === 0) {
    return `No vocabulary available for ${targetLang.english}. Try a different CEFR level.`
  }

  await ensureGlossesAndDistractors(env, vocabCards, targetLang.code)

  const widgetId = newId()
  const cards: FlashcardMatchingCard[] = []
  const correctMap: Record<string, { correct_index: number; correct_answer: string; word: string }> = {}

  for (const vc of vocabCards) {
    const cardId = newId()
    const vocabRow = await env.DB
      .prepare("SELECT id, gloss_en FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1")
      .bind(vc.lemma, targetLang.code)
      .first<{ id: number; gloss_en: string | null }>()

    if (!vocabRow?.gloss_en) continue
    const correctAnswer = vocabRow.gloss_en
    const word = vc.article ? `${vc.article} ${vc.lemma}` : vc.lemma

    let distractors: string[] = []
    if (vocabRow) {
      const dResult = await env.DB
        .prepare('SELECT distractor_en FROM vocab_distractors WHERE vocab_item_id = ? ORDER BY RANDOM() LIMIT 3')
        .bind(vocabRow.id)
        .all<{ distractor_en: string }>()
      distractors = (dResult.results || []).map((r) => r.distractor_en)
    }

    while (distractors.length < 3) {
      const fallback = await env.DB
        .prepare('SELECT gloss_en FROM vocab_items WHERE language = ? AND lemma != ? AND gloss_en IS NOT NULL ORDER BY RANDOM() LIMIT 1')
        .bind(targetLang.code, vc.lemma)
        .first<{ gloss_en: string }>()
      distractors.push(fallback?.gloss_en || `option ${distractors.length + 2}`)
    }

    const options = [correctAnswer, ...distractors.slice(0, 3)]
    const shuffled = options
      .map((o, i) => ({ o, sort: Math.random(), origIdx: i }))
      .sort((a, b) => a.sort - b.sort)
    const shuffledOptions = shuffled.map((s) => s.o)
    const correctIndex = shuffled.findIndex((s) => s.origIdx === 0)

    cards.push({ card_id: cardId, word, options: shuffledOptions })
    correctMap[cardId] = { correct_index: correctIndex, correct_answer: correctAnswer, word }
  }

  if (cards.length === 0) {
    return 'No vocabulary with glosses available. Try a different level or topic.'
  }

  const cefrLevelActual = vocabCards[0]?.cefr_level || 'A1'
  const widget: FlashcardMatchingWidget = {
    type: 'flashcard-matching',
    widget_id: widgetId,
    cards,
    cefr_level: cefrLevelActual,
  }

  send({ type: 'widget', widget })

  const t = nowSec()
  const content = JSON.stringify({
    type: 'flashcard-matching',
    cefr_level: cefrLevelActual,
    cards,
    correct_map: correctMap,
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'flashcard-matching', ?, 'in_progress', ?, 0, ?)`
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  return `Flashcard matching widget started — ${cards.length} cards ready.`
}
