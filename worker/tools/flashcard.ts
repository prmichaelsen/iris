import Anthropic from '@anthropic-ai/sdk'
import type {
  FlashcardMatchingWidget,
  FlashcardMatchingCard,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { pickVocab, ensureGlossesAndDistractors, newId, nowSec, abandonOtherSessions, type ToolContext, type ToolRegistration } from './shared'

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

  const vocabCards = await pickVocab(env.DB, userId, targetLang.code, count, cefrLevel, true)
  if (vocabCards.length === 0) {
    return `No vocabulary available for ${targetLang.english}. Try a different CEFR level.`
  }

  await ensureGlossesAndDistractors(env, vocabCards, targetLang.code)

  const widgetId = newId()
  const cards: FlashcardMatchingCard[] = []
  // valid_answers starts as [correctAnswer]; Haiku may extend it with synonyms below.
  const correctMap: Record<string, {
    correct_index: number
    correct_answer: string
    word: string
    valid_answers: string[]
  }> = {}
  // Track each card's source lemma so we can query replacement distractors
  // if synonym removal shrinks a card below 4 options.
  const cardLemmaMap: Record<string, string> = {}

  for (const vc of vocabCards) {
    const cardId = newId()
    const vocabRow = await env.DB
      .prepare("SELECT id, gloss_en FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1")
      .bind(vc.lemma, targetLang.code)
      .first<{ id: number; gloss_en: string | null }>()

    if (!vocabRow?.gloss_en) continue
    const correctAnswer = vocabRow.gloss_en
    const word = vc.article ? `${vc.article} ${vc.lemma}` : vc.lemma
    cardLemmaMap[cardId] = vc.lemma

    // Collect distractors, deduplicating against correctAnswer and each other
    // (case-insensitive) to prevent valid answers appearing as wrong options.
    const normalizedCorrect = correctAnswer.toLowerCase().trim()
    const seen = new Set([normalizedCorrect])
    let distractors: string[] = []

    if (vocabRow) {
      const dResult = await env.DB
        .prepare('SELECT distractor_en FROM vocab_distractors WHERE vocab_item_id = ? ORDER BY RANDOM() LIMIT 6')
        .bind(vocabRow.id)
        .all<{ distractor_en: string }>()
      for (const r of dResult.results || []) {
        if (distractors.length >= 3) break
        const nd = r.distractor_en.toLowerCase().trim()
        if (!seen.has(nd)) {
          seen.add(nd)
          distractors.push(r.distractor_en)
        }
      }
    }

    // Fill up to 3 with fallbacks, deduplicating as well.
    // Prefer same-level words to keep distractors learner-appropriate.
    let fallbackAttempts = 0
    while (distractors.length < 3 && fallbackAttempts < 10) {
      fallbackAttempts++
      // First try same CEFR level; then any level if same-level runs out.
      const levelFilter = fallbackAttempts <= 5 ? `AND cefr_level = '${vc.cefr_level}'` : ''
      const fallback = await env.DB
        .prepare(`SELECT gloss_en FROM vocab_items WHERE language = ? AND lemma != ? AND gloss_en IS NOT NULL ${levelFilter} ORDER BY RANDOM() LIMIT 1`)
        .bind(targetLang.code, vc.lemma)
        .first<{ gloss_en: string }>()
      const fb = fallback?.gloss_en
      if (fb) {
        const nfb = fb.toLowerCase().trim()
        if (!seen.has(nfb)) {
          seen.add(nfb)
          distractors.push(fb)
        }
      } else {
        distractors.push(`option ${distractors.length + 2}`)
        break
      }
    }

    // Form-matching: if the correct answer is an English infinitive ("to ..."),
    // all distractors must also be English infinitives. This prevents the correct
    // answer from giving itself away by its grammatical form (e.g. "to save" vs
    // "earn money / spend money / borrow money" is an obvious tell).
    // Also guards against adjectives/nouns appearing as distractors on verb cards.
    const isInfinitive = (s: string) => /^to\s+\w/i.test(s.trim())
    if (isInfinitive(correctAnswer)) {
      const usedNorm = new Set([normalizedCorrect])
      // Keep only infinitive-form distractors
      const matched = distractors.filter((d) => {
        if (!isInfinitive(d)) return false
        const nd = d.toLowerCase().trim()
        if (usedNorm.has(nd)) return false
        usedNorm.add(nd)
        return true
      })
      // Fill remaining slots with infinitives from DB
      let refillAttempts = 0
      while (matched.length < 3 && refillAttempts < 20) {
        refillAttempts++
        const fb = await env.DB
          .prepare("SELECT gloss_en FROM vocab_items WHERE language = ? AND lemma != ? AND gloss_en LIKE 'to %' AND gloss_en IS NOT NULL ORDER BY RANDOM() LIMIT 1")
          .bind(targetLang.code, vc.lemma)
          .first<{ gloss_en: string }>()
        if (!fb?.gloss_en) break
        const nfb = fb.gloss_en.toLowerCase().trim()
        if (!usedNorm.has(nfb)) {
          usedNorm.add(nfb)
          matched.push(fb.gloss_en)
        }
      }
      // Apply only when we collected enough form-matched distractors.
      // If the vocab table lacks enough infinitives, fall back to the original
      // mixed set rather than presenting an incomplete card.
      if (matched.length >= 3) {
        distractors = matched
      }
    }

    const options = [correctAnswer, ...distractors.slice(0, 3)]
    const shuffled = options
      .map((o, i) => ({ o, sort: Math.random(), origIdx: i }))
      .sort((a, b) => a.sort - b.sort)
    const shuffledOptions = shuffled.map((s) => s.o)
    const correctIndex = shuffled.findIndex((s) => s.origIdx === 0)

    cards.push({ card_id: cardId, word, options: shuffledOptions })
    correctMap[cardId] = {
      correct_index: correctIndex,
      correct_answer: correctAnswer,
      word,
      valid_answers: [correctAnswer],
    }
  }

  if (cards.length === 0) {
    return 'No vocabulary with glosses available. Try a different level or topic.'
  }

  // Validate distractors for synonyms in one batched Haiku call.
  // Any distractor that is also a valid English translation of the German word
  // is added to valid_answers so grading accepts it.
  try {
    const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
    const validationInput = cards.map((c) => ({
      card_id: c.card_id,
      german: c.word,
      correct: correctMap[c.card_id].correct_answer,
      distractors: c.options.filter(
        (o) => o.toLowerCase().trim() !== correctMap[c.card_id].correct_answer.toLowerCase().trim()
      ),
    }))

    const resp = await anthropic.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 512,
      messages: [
        {
          role: 'user',
          content: `You are validating flashcard distractors for a German vocabulary app.
For each card, the "correct" field is the primary English translation.
Identify any "distractors" that are ALSO valid English translations of the German word (synonyms count).
Return ONLY valid JSON, no prose: {"results":[{"card_id":"...","valid_distractors":["..."]}]}
Only include cards where at least one distractor is also valid. If none qualify, return {"results":[]}.

Cards: ${JSON.stringify(validationInput)}`,
        },
      ],
    })

    const responseText = resp.content[0]?.type === 'text' ? resp.content[0].text : ''
    const jsonMatch = responseText.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as { results?: Array<{ card_id: string; valid_distractors?: string[] }> }
      for (const r of parsed.results ?? []) {
        const cm = correctMap[r.card_id]
        const card = cards.find((c) => c.card_id === r.card_id)
        if (cm && card && r.valid_distractors?.length) {
          // 1. Add synonyms to valid_answers so grading accepts any of them.
          cm.valid_answers = [cm.correct_answer, ...r.valid_distractors]

          // 2. Remove synonym distractors from displayed options (originator rule:
          //    no card may show two correct answers — the synonyms are valid answers
          //    so they must not appear as separate selectable distractors).
          const synonymSet = new Set(r.valid_distractors.map((d) => d.toLowerCase().trim()))
          const newOptions = card.options.filter(
            (o) => !synonymSet.has(o.toLowerCase().trim()),
          )
          if (newOptions.length < card.options.length) {
            const ci = newOptions.findIndex(
              (o) => o.toLowerCase().trim() === cm.correct_answer.toLowerCase().trim(),
            )
            if (ci !== -1) {
              cm.correct_index = ci
              card.options = newOptions

              // Refill to exactly 4 options when synonyms reduced the count.
              // Pull replacements from vocab_items, deduped against all current
              // options AND valid_answers so we never re-introduce a synonym.
              if (card.options.length < 4) {
                const lemma = cardLemmaMap[card.card_id]
                const usedNorm = new Set([
                  ...card.options.map((o) => o.toLowerCase().trim()),
                  ...cm.valid_answers.map((va) => va.toLowerCase().trim()),
                ])
                let refillAttempts = 0
                while (card.options.length < 4 && refillAttempts < 15) {
                  refillAttempts++
                  const fallback = await env.DB
                    .prepare('SELECT gloss_en FROM vocab_items WHERE language = ? AND lemma != ? AND gloss_en IS NOT NULL ORDER BY RANDOM() LIMIT 1')
                    .bind(targetLang.code, lemma)
                    .first<{ gloss_en: string }>()
                  const fb = fallback?.gloss_en
                  if (fb) {
                    const nfb = fb.toLowerCase().trim()
                    if (!usedNorm.has(nfb)) {
                      usedNorm.add(nfb)
                      card.options.push(fb)
                    }
                  } else {
                    break
                  }
                }
                // Re-shuffle so replacement options don't always appear last.
                if (card.options.length >= 2) {
                  const shuffledFill = card.options
                    .map((o, i) => ({ o, isCorrect: i === cm.correct_index }))
                    .sort(() => Math.random() - 0.5)
                  card.options = shuffledFill.map((s) => s.o)
                  cm.correct_index = shuffledFill.findIndex((s) => s.isCorrect)
                }
              }
            }
          }
        }
      }
    }
  } catch {
    // Synonym validation failed — proceed with just the primary correct answer.
    // Grading will still accept exact-index matches; only synonym acceptance is lost.
  }

  // Safety filter: drop any card that ended up with fewer than 4 options
  // (should be very rare — only if DB had no suitable replacement distractors).
  {
    const before = cards.length
    const shortCards = cards.filter((c) => c.options.length !== 4)
    if (shortCards.length > 0) {
      for (const c of shortCards) delete correctMap[c.card_id]
      cards.splice(0, cards.length, ...cards.filter((c) => c.options.length === 4))
      console.warn(`[flashcard] dropped ${before - cards.length} card(s) with < 4 options`)
    }
  }

  const cefrLevelActual = vocabCards[0]?.cefr_level || 'A1'
  const widget: FlashcardMatchingWidget = {
    type: 'flashcard-matching',
    widget_id: widgetId,
    cards,
    cefr_level: cefrLevelActual,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  // Push a WidgetContentBlock so the assistant message is always completed
  // (not abandoned). An abandoned message has no entry in loadHistoryForClient,
  // making injectWidgetIntoTurn a no-op on reload. Belt-and-suspenders: widget
  // restores via BOTH history content_blocks AND widget_sessions injection.
  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'flashcard-matching',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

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
