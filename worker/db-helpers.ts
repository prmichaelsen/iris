/// <reference types="@cloudflare/workers-types" />
/**
 * db-helpers.ts — shared D1 database helpers used by both the main worker
 * and IrisConversationDO. Extracted from worker/index.ts so the DO can
 * import without a circular dependency.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { ContentBlock } from '../shared/types/widgets'
import { CUT_OFF_NOTE } from '../shared/live-cutoff'
import type { VocabCard } from './tools/shared'
import { newId, nowSec } from './auth'
import { getCharacter } from './characters'

// ---- Text dedup helpers ----

export function deduplicateRepeatedText(text: string): string {
  const paras = text.split('\n\n')
  const out: string[] = []
  for (const p of paras) {
    if (p.trim() && out[out.length - 1]?.trim() !== p.trim()) {
      out.push(p)
    }
  }
  return out.join('\n\n')
}

const HALLUCINATION_PATTERNS = [
  /nochmal\s+aktiviert/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+karl/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+mila/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+karl/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+mila/i,
  /switching\s+(into|to)\s+karl/i,
  /switching\s+(into|to)\s+mila/i,
  /karl\s+ist\s+(jetzt\s+)?bereit/i,
  /als\s+karl\s+(spreche|antwort)/i,
  /\bsiehst\s+du\s+es\s+jetzt\b/i,
  /\banzeigeproblem\b/i,
  /\bapp\s+kurz\s+zu\s+schlie[sß]en\b/i,
  /\bneu\s+zu\s+[öo]ffnen\b/i,
  /\bich\s+hab(?:e\s+es|[']\s*s)\s+gestartet\b/i,
  /quiz\s+(wurde\s+)?(schon\s+)?gestartet/i,
  /\b(nochmals?|nochmal)\s+gestartet\b/i,
  /\bdisplay\s+(problem|issue)\b/i,
  /\breload\s+(the\s+)?app\b/i,
  /\brestart\s+(the\s+)?app\b/i,
]

export function hasHallucinationPattern(text: string): boolean {
  return HALLUCINATION_PATTERNS.some((re) => re.test(text))
}

// ---- Conversation helpers ----

export async function getOrCreateConversationForLanguage(
  db: D1Database,
  userId: string,
  langCode: string | null,
): Promise<string> {
  if (langCode) {
    const existing = await db
      .prepare('SELECT id FROM conversations WHERE user_id = ? AND lang_code = ? ORDER BY updated_at DESC LIMIT 1')
      .bind(userId, langCode)
      .first<{ id: string }>()
    if (existing) return existing.id
    const id = newId()
    const t = nowSec()
    await db
      .prepare('INSERT INTO conversations (id, user_id, title, lang_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, userId, null, langCode, t, t)
      .run()
    return id
  } else {
    const existing = await db
      .prepare('SELECT id FROM conversations WHERE user_id = ? AND lang_code IS NULL ORDER BY updated_at DESC LIMIT 1')
      .bind(userId)
      .first<{ id: string }>()
    if (existing) return existing.id
    const id = newId()
    const t = nowSec()
    await db
      .prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, userId, null, t, t)
      .run()
    return id
  }
}

export async function sendUserChats(db: D1Database, userId: string, ws: { send: (data: string) => void }): Promise<void> {
  const rows = await db
    .prepare(`
      SELECT lang_code, MAX(updated_at) AS last_used
      FROM conversations
      WHERE user_id = ? AND lang_code IS NOT NULL
      GROUP BY lang_code
      ORDER BY last_used DESC
    `)
    .bind(userId)
    .all<{ lang_code: string }>()
  try {
    ws.send(JSON.stringify({
      type: 'user_chats',
      lang_codes: (rows.results || []).map((r) => r.lang_code),
    }))
  } catch { /* socket closed */ }
}

// ---- Message persistence ----

export async function persistMessage(
  db: D1Database,
  conversationId: string,
  role: 'user' | 'assistant',
  content: string | ContentBlock[],
  characterId = 'iris',
  status: 'complete' | 'streaming' | 'abandoned' = 'complete',
  clientMsgId: string | null = null,
  sceneId: string | null = null,
): Promise<string> {
  const id = newId()
  const t = nowSec()
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  await db.batch([
    db
      .prepare(
        'INSERT INTO messages (id, conversation_id, role, content, character, scene_id, status, client_msg_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, conversationId, role, serialized, characterId, sceneId, status, clientMsgId, t, t),
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
  ])
  return id
}

export async function appendMessageContent(
  db: D1Database,
  messageId: string,
  content: string | ContentBlock[],
): Promise<void> {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  await db
    .prepare('UPDATE messages SET content = ?, updated_at = ? WHERE id = ? AND status = ?')
    .bind(serialized, nowSec(), messageId, 'streaming')
    .run()
    .catch(() => {})
}

export async function completeMessage(
  db: D1Database,
  conversationId: string,
  messageId: string,
  content: string | ContentBlock[],
): Promise<void> {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  const t = nowSec()
  await db.batch([
    db
      .prepare(`UPDATE messages SET content = ?, status = 'complete', updated_at = ? WHERE id = ?`)
      .bind(serialized, t, messageId),
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
  ])
}

export async function abandonMessage(db: D1Database, messageId: string): Promise<void> {
  await db
    .prepare(`UPDATE messages SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'streaming'`)
    .bind(nowSec(), messageId)
    .run()
    .catch(() => {})
}

// ---- History loading ----

interface HistoryMessage {
  id?: string
  role: 'user' | 'assistant'
  content: string
  content_blocks?: ContentBlock[] | null
  status?: string | null
}

export interface HistoryMessageWithCharacter extends HistoryMessage {
  character?: string | null
  /** 1 when the learner cut this live reply off (messages.cut_off). */
  cut_off?: number | null
}

export async function loadHistory(
  db: D1Database,
  conversationId: string,
): Promise<Anthropic.MessageParam[]> {
  const STALE_THRESHOLD_S = 300
  const staleCutoff = nowSec() - STALE_THRESHOLD_S
  await db
    .prepare(
      `UPDATE messages SET status = 'abandoned', updated_at = ?
       WHERE conversation_id = ? AND status = 'streaming'
         AND (
           (updated_at IS NOT NULL AND updated_at < ?)
           OR (updated_at IS NULL AND created_at < ?)
         )`,
    )
    .bind(nowSec(), conversationId, staleCutoff, staleCutoff)
    .run()
    .catch(() => {})

  const result = await db
    .prepare(
      `SELECT role, content, character, cut_off FROM messages
       WHERE conversation_id = ? AND status = 'complete'
       ORDER BY created_at ASC`,
    )
    .bind(conversationId)
    .all<{ role: 'user' | 'assistant'; content: string; character: string | null; cut_off?: number | null }>()

  const rows = result.results || []
  const params: Anthropic.MessageParam[] = []

  for (const r of rows) {
    if (r.character === '__tool_use__' || r.character === '__tool_result__') {
      if (r.content.startsWith('[')) {
        try {
          const blocks = JSON.parse(r.content)
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const sanitized = (blocks as any[]).map((b: any) => {
            if (b.type === 'text' && typeof b.text === 'string') {
              return { ...b, text: deduplicateRepeatedText(b.text) }
            }
            return b
          })
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          params.push({ role: r.role, content: sanitized as any })
        } catch { /* malformed JSON — skip */ }
      }
      continue
    }

    // Scene rows: __scene_start__, __scene_end__, and scene character lines
    // (lena/max/sophie) are pre-authored content, not model output.  They are
    // excluded from model history to avoid context pollution and authorship
    // confusion.  The __scene_note__ row (user role, plain text) carries the
    // actual German lines and is included as a plain user message below.
    const isSceneInternalRow =
      r.character === '__scene_start__' ||
      r.character === '__scene_end__' ||
      r.character === 'lena' ||
      r.character === 'max' ||
      r.character === 'sophie'
    if (isSceneInternalRow) continue

    // __scene_note__: user-role plain text — pass through as a user message.
    if (r.character === '__scene_note__') {
      params.push({ role: 'user', content: r.content })
      continue
    }

    let content = r.content
    if (r.content.startsWith('[')) {
      try {
        const blocks = JSON.parse(r.content) as Array<{ type: string; text?: string }>
        const text = blocks
          .filter((b) => b.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text as string)
          .join('')
        content = deduplicateRepeatedText(text.trim()) || '(tool interaction)'
      } catch { /* not valid JSON */ }
    }

    if (r.role === 'assistant') {
      // Speaker identity is communicated via quest tool-result speaker notes
      // (injected at quest start/complete) and via a hidden user-side note when
      // the session heals stale character state at connect. The [Name:] prefix
      // approach caused the model to echo the prefix in new replies.
      const charId = r.character
      if ((!charId || charId === 'iris') && hasHallucinationPattern(content)) {
        content = '(prior assistant turn sanitized — contained a narration error)'
      }
      // iris-live-webrtc unit 1: the learner interrupted; only this part was heard.
      if (r.cut_off) content = content.trim() ? `${content}\n\n${CUT_OFF_NOTE}` : CUT_OFF_NOTE
    }

    params.push({ role: r.role, content })
  }

  return params
}

const CLIENT_HISTORY_CAP = 100

export function loadHistoryForClient(
  db: D1Database,
  conversationId: string,
): Promise<HistoryMessageWithCharacter[]> {
  // Excluded characters:
  //   __tool_use__, __tool_result__, __widget_finish__ — existing internals
  //   __scene_note__ — user-role model history note (model sees it; client does not)
  // __scene_start__, __scene_end__, and scene character rows (lena/max/sophie)
  // pass through so the client can render the scene bar and per-line bubbles.
  return db
    .prepare(
      `SELECT id, role, content, character, status, cut_off
       FROM messages
       WHERE conversation_id = ?
         AND character NOT IN ('__tool_use__', '__tool_result__', '__widget_finish__', '__scene_note__')
         AND status = 'complete'
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(conversationId, CLIENT_HISTORY_CAP)
    .all<{ id: string; role: 'user' | 'assistant'; content: string; character: string | null; status: string | null; cut_off: number | null }>()
    .then((result) =>
      (result.results || [])
        .reverse()
        .map((r) => {
          let contentBlocks: ContentBlock[] | null = null
          if (r.content.startsWith('[')) {
            try { contentBlocks = JSON.parse(r.content) as ContentBlock[] } catch {}
          }
          return { id: r.id, role: r.role, content: r.content, content_blocks: contentBlocks, character: r.character, status: r.status, cut_off: r.cut_off ?? null }
        }),
    )
}

// ---- Vocab progress ----

/**
 * Mark vocab cards as seen; upserts user_vocab_progress so the spaced-
 * repetition schedule advances correctly after each conversation turn.
 *
 * Rule: markVocabSeen MUST NOT set due_at or first_seen_at. A word is only
 * due when the learner has actually drilled it (SM-2 upsert in shared.ts) or
 * the introduce_words tool has explicitly introduced it. Words Iris merely
 * mentions in conversation are "seen" (last_seen_at) but never "due".
 */
export async function markVocabSeen(
  db: D1Database,
  userId: string,
  cards: VocabCard[],
): Promise<void> {
  if (cards.length === 0) return
  const now = nowSec()
  const stmts = cards.map((c) =>
    db
      .prepare(
        `INSERT INTO user_vocab_progress
           (user_id, vocab_item_id, last_seen_at, correct_count)
         SELECT ?, v.id, ?, 0
         FROM vocab_items v
         WHERE v.lemma = ? AND v.language = 'deu' AND v.source = 'goethe'
         LIMIT 1
         ON CONFLICT (user_id, vocab_item_id)
         DO UPDATE SET last_seen_at = excluded.last_seen_at`,
      )
      .bind(userId, now, c.lemma),
  )
  await db.batch(stmts)
}
