/// Shared types and helpers for all tool executors.
import Anthropic from '@anthropic-ai/sdk'
import type {
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { newId, nowSec } from '../auth'
import { xpToNextLevel } from '../../shared/xp'

export interface Env {
  ANTHROPIC_API_KEY: string
  ELEVENLABS_API_KEY: string
  ELEVENLABS_VOICE_ID?: string
  /**
   * iris-live-webrtc spike: ElevenLabs ConvAI agent that calls back into
   * /api/live-webrtc/llm/chat/completions as its custom LLM (wrangler var).
   */
  IRIS_LIVE_AGENT_ID?: string
  /**
   * iris-live-webrtc spike: shared secret. ElevenLabs sends it as the
   * custom-LLM Bearer token; it also signs per-session tokens (secret).
   */
  IRIS_LIVE_LLM_SECRET?: string
  /**
   * iris-live-webrtc spike: key of the ElevenLabs account that owns the
   * agent, used to mint conversation tokens (secret). Falls back to
   * ELEVENLABS_API_KEY.
   */
  IRIS_LIVE_EL_API_KEY?: string
  /** iris-gemini-live weblab: Gemini API key (secret). Never logged or sent to the browser. */
  GEMINI_API_KEY?: string
  /** iris-gemini-live: model override (default gemini-3.8-live). */
  IRIS_GEMINI_LIVE_MODEL?: string
  /** iris-gemini-live: total US dollars of Gemini spend before new calls are refused (default 10). */
  IRIS_GEMINI_LIVE_CAP_USD?: string
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  /** Apple in-app purchase (worker/apple-iap.ts). Off until all three are set. */
  APPLE_IAP_KEY?: string
  APPLE_IAP_KEY_ID?: string
  APPLE_IAP_ISSUER_ID?: string
  /** "on" offers Apple purchases to everyone in the iPhone app. */
  IRIS_APPLE_IAP?: string
  /** Comma-separated user ids that may redeem sandbox purchases. */
  IRIS_APPLE_SANDBOX_USER_IDS?: string
  MANDRILL_API_KEY?: string
  /** Admin email for provider balance / secret-expiry alert notifications. */
  ADMIN_ALERT_EMAIL?: string
  TURNSTILE_SECRET?: string
  IRIS_AUTOMATION_SECRET?: string
  /** JSON object overriding default alert thresholds. See provider-checks.ts. */
  PROVIDER_ALERT_THRESHOLDS_JSON?: string
  /** Bearer token protecting GET /api/admin/secret-expiry. */
  ADMIN_API_TOKEN?: string
  ASSETS: { fetch: (req: Request) => Promise<Response> }
  DB: D1Database
  /** Durable Object namespace for v2 conversation DOs (one per user). */
  IRIS_CONVERSATION: DurableObjectNamespace
  /**
   * Comma-separated list of userId values that are allowed to send 'reset'
   * messages. Only E2E test accounts should be in this list. Absent or
   * empty → reset is rejected for all users.
   */
  IRIS_E2E_USER_IDS?: string
  /**
   * Comma-separated list of userId values with admin access.
   * Currently gates GET /api/admin/components-access (component gallery).
   */
  ADMIN_USER_IDS?: string
  /** Azure Cognitive Services Speech key — for Pronunciation Assessment (de-DE). */
  AZURE_SPEECH_KEY?: string
  /** Azure region for speech endpoint (e.g. "westus2"). */
  AZURE_SPEECH_REGION?: string
  /**
   * Cloudflare Queue for the background content validator.
   * Producer binding: enqueues item+field messages from the seeder cron.
   * Consumer processes each message in its own invocation.
   */
  VALIDATOR_QUEUE?: Queue<import('../content-validator').ValidatorMsg>
}

export interface VocabCard {
  lemma: string
  display: string
  article: string | null
  cefr_level: string
  sentence_de: string
  sentence_en: string
}

export interface ToolContext {
  env: Env
  userId: string
  /** User's email address — required for weblab email-override checks. */
  email?: string | null
  server: WebSocket
  send: (payload: Record<string, unknown>) => void
  targetLang: { code: string; name: string; english: string } | null
  turnWidgetBlocks: WidgetContentBlock[]
  conversationHistory?: Anthropic.MessageParam[]
  /** D1 conversation ID for the current session. */
  conversationId: string
  /** D1 message ID for the currently-open streaming assistant row. */
  currentAssistantMsgId: string
  /** User's preferred TTS speed (0.7–1.2). Default 1.0 = normal. */
  ttsSpeed?: number
}

export interface ToolRegistration {
  tool: Anthropic.Tool
  execute: (input: Record<string, unknown>, ctx: ToolContext) => Promise<string>
}

export async function pickVocab(
  db: D1Database,
  userId: string,
  langCode: string,
  count = 5,
  cefrLevel?: string,
  seenOnly = false,
): Promise<VocabCard[]> {
  const cefrFilter = cefrLevel ? `AND v.cefr_level = '${cefrLevel}'` : ''

  // When seenOnly is requested, enforce that only introduced words are drilled.
  // Safety valve: if the user has zero introduced words (brand-new user pre-tutorial),
  // fall back to the unrestricted query so the tutorial can introduce + drill in one
  // turn without an empty result blocking the flow.
  let seenFilter = ''
  if (seenOnly) {
    const countRow = await db
      .prepare(
        `SELECT COUNT(*) AS c FROM user_vocab_progress
         WHERE user_id = ? AND first_seen_at IS NOT NULL`,
      )
      .bind(userId)
      .first<{ c: number }>()
    if ((countRow?.c ?? 0) > 0) {
      seenFilter = 'AND p.first_seen_at IS NOT NULL'
    }
  }

  // Use a subquery to pick one example sentence per vocab item so that
  // vocab items with multiple examples don't appear as duplicates in the
  // result (the original LEFT JOIN on vocab_examples multiplied rows).
  const result = await db
    .prepare(
      `SELECT v.lemma, v.display, v.article, v.cefr_level,
              (SELECT e2.sentence_de FROM vocab_examples e2
               WHERE e2.vocab_item_id = v.id LIMIT 1) AS sentence_de,
              (SELECT e2.sentence_en FROM vocab_examples e2
               WHERE e2.vocab_item_id = v.id LIMIT 1) AS sentence_en
       FROM vocab_items v
       LEFT JOIN user_vocab_progress p ON p.vocab_item_id = v.id AND p.user_id = ?
       WHERE v.language = ? ${cefrFilter} ${seenFilter}
       ORDER BY
         CASE WHEN p.due_at IS NULL THEN 0 ELSE 1 END,
         CASE WHEN p.due_at IS NOT NULL AND p.due_at <= ? THEN 0 ELSE 1 END,
         v.cefr_level ASC,
         RANDOM()
       LIMIT ?`,
    )
    .bind(userId, langCode, nowSec(), count)
    .all<{
      lemma: string
      display: string
      article: string | null
      cefr_level: string
      sentence_de: string | null
      sentence_en: string | null
    }>()

  // Deduplicate by lemma: a vocab_item with multiple vocab_examples rows produces
  // duplicate rows in the JOIN above. Keep only the first occurrence of each lemma
  // so a flashcard set never shows the same word twice (e.g. "bitte" appearing
  // twice because it has two example sentences).
  const seenLemmas = new Set<string>()
  return (result.results || [])
    .filter((r) => {
      if (seenLemmas.has(r.lemma)) return false
      seenLemmas.add(r.lemma)
      return true
    })
    .map((r) => ({
      lemma: r.lemma,
      display: r.display,
      article: r.article,
      cefr_level: r.cefr_level,
      sentence_de: r.sentence_de ?? '',
      sentence_en: r.sentence_en ?? '',
    }))
}

export async function updateSm2(
  db: D1Database,
  userId: string,
  lemma: string,
  langCode: string,
  correct: boolean,
): Promise<void> {
  const now = nowSec()
  const prev = await db
    .prepare(
      `SELECT p.ease, p.interval_days FROM user_vocab_progress p
       JOIN vocab_items v ON v.id = p.vocab_item_id
       WHERE p.user_id = ? AND v.lemma = ? AND v.language = ?
       LIMIT 1`,
    )
    .bind(userId, lemma, langCode)
    .first<{ ease: number; interval_days: number }>()

  const ease = prev?.ease ?? 2.5
  const interval = prev?.interval_days ?? 0

  let newEase: number
  let newInterval: number
  if (correct) {
    newInterval = interval === 0 ? 1 : interval === 1 ? 6 : Math.round(interval * ease)
    newEase = Math.max(1.3, ease + 0.1)
  } else {
    newInterval = 0
    newEase = Math.max(1.3, ease - 0.2)
  }

  const dueAt = now + newInterval * 86400

  await db
    .prepare(
      `INSERT INTO user_vocab_progress (user_id, vocab_item_id, ease, interval_days, due_at, last_seen_at, first_seen_at, correct_count, incorrect_count)
       SELECT ?, v.id, ?, ?, ?, ?, ?, ?, ?
       FROM vocab_items v WHERE v.lemma = ? AND v.language = ? AND v.source = 'goethe' LIMIT 1
       ON CONFLICT (user_id, vocab_item_id)
       DO UPDATE SET ease = excluded.ease, interval_days = excluded.interval_days,
         due_at = excluded.due_at, last_seen_at = excluded.last_seen_at,
         first_seen_at = COALESCE(user_vocab_progress.first_seen_at, excluded.first_seen_at),
         correct_count = correct_count + excluded.correct_count,
         incorrect_count = incorrect_count + excluded.incorrect_count`,
    )
    .bind(userId, newEase, newInterval, dueAt, now, now, correct ? 1 : 0, correct ? 0 : 1, lemma, langCode)
    .run()
}

export async function ensureGlossesAndDistractors(
  env: Env,
  vocabCards: VocabCard[],
  langCode: string,
): Promise<void> {
  const Anthropic = (await import('@anthropic-ai/sdk')).default

  const needsGloss: { id: number; lemma: string; article: string | null }[] = []
  for (const vc of vocabCards) {
    const row = await env.DB
      .prepare("SELECT id, gloss_en FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1")
      .bind(vc.lemma, langCode)
      .first<{ id: number; gloss_en: string | null }>()
    if (!row) continue
    if (!row.gloss_en) {
      needsGloss.push({ id: row.id, lemma: vc.lemma, article: vc.article })
      continue
    }
    const dCount = await env.DB
      .prepare('SELECT COUNT(*) AS c FROM vocab_distractors WHERE vocab_item_id = ?')
      .bind(row.id)
      .first<{ c: number }>()
    if (!dCount || dCount.c < 3) {
      needsGloss.push({ id: row.id, lemma: vc.lemma, article: vc.article })
    }
  }

  if (needsGloss.length === 0) return

  console.log(`[iris] generating glosses + distractors for ${needsGloss.length} words`)
  const wordList = needsGloss
    .map((w) => `${w.id}|${w.article ? w.article + ' ' : ''}${w.lemma}`)
    .join('\n')

  const glossClient = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const response = await glossClient.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: `For each German word, provide:
1. A short English gloss (1-3 words, like a dictionary entry)
2. Three plausible-but-wrong English distractors (similar category/difficulty, 1-3 words each)

Format each line as: ID|gloss|distractor1|distractor2|distractor3
No extra text, just the lines.

Example:
123|greeting|farewell|question|answer
456|departure|arrival|entrance|delay

Words:
${wordList}`,
      },
    ],
  })

  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => (b as { type: 'text'; text: string }).text)
    .join('')

  for (const line of text.split('\n')) {
    const parts = line.trim().split('|')
    if (parts.length < 4) continue
    const id = parseInt(parts[0], 10)
    if (isNaN(id)) continue
    const gloss = parts[1].trim()
    const d1 = parts[2]?.trim()
    const d2 = parts[3]?.trim()
    const d3 = parts[4]?.trim()

    const item = needsGloss.find((w) => w.id === id)
    if (gloss && item) {
      // Update ALL rows for this lemma (handles duplicates across CEFR levels)
      await env.DB
        .prepare("UPDATE vocab_items SET gloss_en = ? WHERE lemma = ? AND language = ? AND gloss_en IS NULL")
        .bind(gloss, item.lemma, langCode)
        .run()
    }
    for (const d of [d1, d2, d3]) {
      if (d) {
        await env.DB
          .prepare('INSERT OR IGNORE INTO vocab_distractors (vocab_item_id, distractor_en) VALUES (?, ?)')
          .bind(id, d)
          .run()
          .catch(() => {})
      }
    }
  }
  console.log(`[iris] cached glosses + distractors for ${needsGloss.length} words`)
}

/**
 * Idempotently ensures that user_progress and user_points rows exist for
 * the given user. Must be called before any INSERT into a table whose
 * FOREIGN KEY points at user_progress (user_quests, user_badges,
 * user_points, user_regions, user_character_relationships,
 * character_interactions, user_pen_pals, pen_pal_letters,
 * user_collectibles, user_fotos, user_fairy_tales, vocab_mastery,
 * point_transactions).
 *
 * Safe to call multiple times — INSERT OR IGNORE is a no-op when the row
 * already exists.
 */
export async function ensureUserProgress(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO user_progress (user_id, level, xp_current, xp_to_next_level)
       VALUES (?, 1, 0, ?)`,
    )
    .bind(userId, xpToNextLevel(1))
    .run()

  await db
    .prepare(
      `INSERT OR IGNORE INTO user_points (user_id, total_earned, current_balance)
       VALUES (?, 0, 0)`,
    )
    .bind(userId)
    .run()
}

/**
 * Before starting a new widget session, mark every other in_progress session
 * in the same conversation as abandoned and tell the client so it can render
 * them collapsed/read-only.
 *
 * Call this BEFORE the INSERT for the new session, passing the new widget's
 * ID so it is excluded from the update.
 */
export async function abandonOtherSessions(
  db: D1Database,
  conversationId: string,
  newWidgetId: string,
  send: (payload: Record<string, unknown>) => void,
): Promise<void> {
  const existing = await db
    .prepare(
      `SELECT id FROM widget_sessions
       WHERE conversation_id = ? AND status = 'in_progress' AND id != ?`,
    )
    .bind(conversationId, newWidgetId)
    .all<{ id: string }>()

  if (!existing.results?.length) return

  const ids = existing.results.map((r) => r.id)

  await db
    .prepare(
      `UPDATE widget_sessions SET status = 'abandoned'
       WHERE conversation_id = ? AND status = 'in_progress' AND id != ?`,
    )
    .bind(conversationId, newWidgetId)
    .run()

  send({ type: 'widget_abandoned', widget_ids: ids })
}

export { newId, nowSec }
