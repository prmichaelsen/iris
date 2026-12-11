// gender-pick is a mode of the unified `flashcard` tool (see ./flashcard.ts).
// This file exports only the execution entry point; the dispatcher in
// ./index.ts routes `flashcard` tool calls with mode='gender-pick' here.

import type {
  GenderPickWidget,
  GenderPickCard,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { newId, nowSec, abandonOtherSessions, type ToolContext } from './shared'

export async function executeGenderPick(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send, targetLang, conversationId, currentAssistantMsgId } = ctx

  if (!targetLang) return 'Please select a language first.'

  if (targetLang.code !== 'deu') {
    return 'Gender-pick mode is only available for German'
  }

  const mode = input.mode as string
  if (mode !== 'gender-pick') return 'This tool only handles gender-pick mode.'

  const count = Math.max(1, Math.min(20, Number(input.count) || 10))
  const cefrLevel = (input.cefr_level as string) || undefined

  const nouns = await pickNouns(env.DB, userId, targetLang.code, count, cefrLevel)
  if (nouns.length === 0) {
    return `No nouns with gender data available for ${targetLang.english}`
  }

  const widgetId = newId()
  const cards: GenderPickCard[] = []
  const correctMap: Record<string, { article: string; lemma: string }> = {}

  for (const noun of nouns) {
    const cardId = newId()
    const bareNoun = stripArticle(noun.display, noun.article)
    cards.push({ card_id: cardId, noun: bareNoun })
    correctMap[cardId] = { article: noun.article, lemma: noun.lemma }
  }

  const cefrLevelActual = nouns[0]?.cefr_level || 'A1'
  const widget: GenderPickWidget = {
    type: 'gender-pick',
    widget_id: widgetId,
    cards,
    cefr_level: cefrLevelActual,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'gender-pick',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  const t = nowSec()
  const content = JSON.stringify({
    type: 'gender-pick',
    cefr_level: cefrLevelActual,
    cards,
    correct_map: correctMap,
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'gender-pick', ?, 'in_progress', ?, 0, ?)`
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  return `Gender-pick widget started — ${cards.length} nouns ready.`
}

interface NounRow {
  lemma: string
  display: string
  article: string
  cefr_level: string
}

async function pickNouns(
  db: D1Database,
  userId: string,
  langCode: string,
  count: number,
  cefrLevel?: string,
): Promise<NounRow[]> {
  const cefrFilter = cefrLevel ? `AND v.cefr_level = '${cefrLevel}'` : ''
  const now = nowSec()

  // Enforce seen-only filter: only drill words the learner has been introduced to.
  // Falls back to unrestricted if no introduced words exist (brand-new user).
  const seenCountRow = await db
    .prepare('SELECT COUNT(*) AS c FROM user_vocab_progress WHERE user_id = ? AND first_seen_at IS NOT NULL')
    .bind(userId)
    .first<{ c: number }>()
  const seenFilter = (seenCountRow?.c ?? 0) > 0 ? 'AND p.first_seen_at IS NOT NULL' : ''

  const result = await db
    .prepare(
      `SELECT v.lemma, v.display, v.article, v.cefr_level
       FROM vocab_items v
       LEFT JOIN user_vocab_progress p ON p.vocab_item_id = v.id AND p.user_id = ?
       WHERE v.language = ?
         AND v.pos = 'noun'
         AND v.article IS NOT NULL
         ${cefrFilter} ${seenFilter}
       ORDER BY
         CASE WHEN p.due_at IS NULL THEN 0 ELSE 1 END,
         CASE WHEN p.due_at IS NOT NULL AND p.due_at <= ? THEN 0 ELSE 1 END,
         v.cefr_level ASC,
         RANDOM()
       LIMIT ?`,
    )
    .bind(userId, langCode, now, count)
    .all<NounRow>()

  return result.results || []
}

function stripArticle(display: string, article: string | null): string {
  if (!article) return display
  const prefix = article + ' '
  if (display.startsWith(prefix)) {
    return display.substring(prefix.length)
  }
  return display
}
