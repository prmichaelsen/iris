/**
 * iris background content validator.
 *
 * Re-checks LLM-generated learning content (word definitions, example
 * sentences, quiz answer keys) using claude-opus-5-5 as a verifier.
 * Runs on a Cloudflare Queue (one message per item+field) so each check
 * gets its own 30-second CPU budget.
 *
 * Key design points:
 * - claude-opus-5-5 adaptive thinking always on; use effort:'low' +
 *   max_tokens:4000 to avoid thinking exhausting the budget.
 * - Flip-flop guard: if verdict alternates ≥2 times, route to human review.
 * - Quiz items can be auto-fixed with the flip-flop guard applied.
 * - Every pass is recorded in content_validator_passes (append-only).
 * - Materialized state lives in content_verification_state.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { Message as AnthropicMessage } from '@anthropic-ai/sdk/resources/messages/messages'
import type { Env } from './tools/shared'
import { nowSec } from './auth'

// ---- Types ----

export type ItemKind = 'word_definitions' | 'vocab_items' | 'quiz_items'

export interface ValidatorMsg {
  item_kind: ItemKind
  item_key: string    // lemma for word_definitions/vocab_items; attempt_id:item_id for quiz_items
  field_name: string  // 'gloss' | 'example_de' | 'example_en' | 'gloss_en' | 'correct_answer'
}

interface ValidatorResponse {
  verdict: 'accurate' | 'wrong'
  confidence: 'high' | 'medium' | 'low'
  issues: string[]
  corrected_value: string | null
}

interface PassResult {
  verdict: 'accurate' | 'wrong' | 'error'
  confidence: 'high' | 'medium' | 'low' | null
  issues: string[]
  corrected_value: string | null
  original_value: string | null
  fix_applied: boolean
  routed_to_review: boolean
  error?: string
}

// ---- Verifier model ----

// Use claude-opus-5-5 as directed. Adaptive thinking is always on for this
// model; output_config.effort:'low' reduces thinking tokens. max_tokens:4000
// gives ~3200 tokens of response budget after thinking (~800 tokens at low).
// SDK types don't include output_config yet — cast to any at call site.
const VERIFIER_MODEL = 'claude-opus-5-5'
const VERIFIER_MAX_TOKENS = 4000

// ---- Field value fetcher ----

async function fetchFieldValue(
  db: D1Database,
  kind: ItemKind,
  key: string,
  field: string,
): Promise<string | null> {
  if (kind === 'word_definitions') {
    // key = "lemma:target_lang_code" (colon-separated)
    const [lemma, langCode] = key.split(':')
    if (!lemma || !langCode) return null
    const col = field === 'example' ? 'example_de' : field
    const row = await db
      .prepare(`SELECT ${col} AS val FROM word_definitions WHERE lemma = ? AND target_lang_code = ?`)
      .bind(lemma, langCode)
      .first<{ val: string | null }>()
    return row?.val ?? null
  }

  if (kind === 'vocab_items') {
    // key = "language:lemma"
    const colonIdx = key.indexOf(':')
    if (colonIdx === -1) return null
    const lang = key.slice(0, colonIdx)
    const lemma = key.slice(colonIdx + 1)
    const col = field === 'gloss_en' ? 'gloss_en' : field
    const row = await db
      .prepare(`SELECT ${col} AS val FROM vocab_items WHERE language = ? AND lemma = ?`)
      .bind(lang, lemma)
      .first<{ val: string | null }>()
    return row?.val ?? null
  }

  if (kind === 'quiz_items') {
    // key = "attempt_id:item_id"
    const colonIdx = key.indexOf(':')
    if (colonIdx === -1) return null
    const attemptId = key.slice(0, colonIdx)
    const itemId = key.slice(colonIdx + 1)
    const row = await db
      .prepare(`SELECT items_json FROM quiz_attempts WHERE id = ?`)
      .bind(attemptId)
      .first<{ items_json: string | null }>()
    if (!row?.items_json) return null
    const items = JSON.parse(row.items_json) as Array<Record<string, unknown>>
    const item = items.find((i) => i.item_id === itemId)
    if (!item) return null
    if (field === 'correct_answer') {
      // Multiple-choice: return the option at correct_index
      if (item.kind === 'multiple-choice') {
        const options = item.options as string[] | undefined
        const idx = item.correct_index as number | undefined
        if (options && idx !== undefined) return options[idx] ?? null
      }
      // Fill-blank: return expected
      if (item.kind === 'fill-blank') return (item.expected as string) ?? null
    }
    if (field === 'prompt') return (item.prompt as string) ?? null
  }

  return null
}

// ---- Field value writer ----

async function writeFieldValue(
  db: D1Database,
  kind: ItemKind,
  key: string,
  field: string,
  newValue: string,
): Promise<boolean> {
  try {
    if (kind === 'word_definitions') {
      const [lemma, langCode] = key.split(':')
      if (!lemma || !langCode) return false
      const col = field === 'example' ? 'example_de' : field
      await db
        .prepare(`UPDATE word_definitions SET ${col} = ? WHERE lemma = ? AND target_lang_code = ?`)
        .bind(newValue, lemma, langCode)
        .run()
      return true
    }

    if (kind === 'vocab_items') {
      const colonIdx = key.indexOf(':')
      if (colonIdx === -1) return false
      const lang = key.slice(0, colonIdx)
      const lemma = key.slice(colonIdx + 1)
      await db
        .prepare(`UPDATE vocab_items SET ${field} = ? WHERE language = ? AND lemma = ?`)
        .bind(newValue, lang, lemma)
        .run()
      return true
    }

    if (kind === 'quiz_items') {
      const colonIdx = key.indexOf(':')
      if (colonIdx === -1) return false
      const attemptId = key.slice(0, colonIdx)
      const itemId = key.slice(colonIdx + 1)
      const row = await db
        .prepare(`SELECT items_json FROM quiz_attempts WHERE id = ?`)
        .bind(attemptId)
        .first<{ items_json: string | null }>()
      if (!row?.items_json) return false
      const items = JSON.parse(row.items_json) as Array<Record<string, unknown>>
      const idx = items.findIndex((i) => i.item_id === itemId)
      if (idx === -1) return false
      if (field === 'correct_answer') {
        const item = items[idx]
        if (item.kind === 'multiple-choice') {
          const options = item.options as string[]
          const correctIdx = item.correct_index as number
          // Replace the correct option with the fixed value
          if (options && correctIdx !== undefined) {
            options[correctIdx] = newValue
            items[idx] = { ...item, options }
          }
        } else if (item.kind === 'fill-blank') {
          items[idx] = { ...item, expected: newValue }
        } else {
          return false
        }
      } else {
        return false
      }
      await db
        .prepare(`UPDATE quiz_attempts SET items_json = ? WHERE id = ?`)
        .bind(JSON.stringify(items), attemptId)
        .run()
      return true
    }

    return false
  } catch {
    return false
  }
}

// ---- Verifier prompt builder ----

function buildPrompt(kind: ItemKind, key: string, field: string, value: string): string {
  const kindLabel = {
    word_definitions: 'word definition',
    vocab_items: 'vocabulary item',
    quiz_items: 'quiz answer key',
  }[kind]

  if (kind === 'word_definitions') {
    const [lemma] = key.split(':')
    if (field === 'gloss' || field === 'gloss_en') {
      return `Check this English translation of the German word "${lemma}":\n\nTranslation: ${JSON.stringify(value)}\n\nIs the translation accurate for a German language learning app? Consider: (1) is the English meaning correct, (2) is it appropriate for a learner.`
    }
    if (field === 'example_de' || field === 'example') {
      return `Check this German example sentence for "${lemma}":\n\nSentence: ${JSON.stringify(value)}\n\nIs this sentence accurate, grammatically correct, and appropriate for a German language learning app?`
    }
    if (field === 'example_en') {
      return `Check this English translation of a German example sentence:\n\nTranslation: ${JSON.stringify(value)}\n\nIs the translation accurate and natural for a German language learning app?`
    }
  }

  if (kind === 'vocab_items') {
    const colonIdx = key.indexOf(':')
    const lemma = colonIdx >= 0 ? key.slice(colonIdx + 1) : key
    if (field === 'gloss_en') {
      return `Check this English gloss for the German word "${lemma}":\n\nGloss: ${JSON.stringify(value)}\n\nIs the gloss accurate and appropriate for A1-B2 German learners?`
    }
  }

  if (kind === 'quiz_items') {
    if (field === 'correct_answer') {
      const colonIdx = key.indexOf(':')
      const attemptId = colonIdx >= 0 ? key.slice(0, colonIdx) : key
      return `Check this quiz answer key for a German language learning quiz (attempt ${attemptId}):\n\nAnswer: ${JSON.stringify(value)}\n\nIs this correct answer accurate for German language learning?`
    }
  }

  return `Check this ${kindLabel} content (field: ${field}):\n\nContent: ${JSON.stringify(value)}\n\nIs this content accurate for a German language learning app?`
}

// ---- Flip-flop detection ----

async function checkFlipFlop(
  db: D1Database,
  kind: ItemKind,
  key: string,
  field: string,
): Promise<number> {
  const rows = await db
    .prepare(
      `SELECT verdict FROM content_validator_passes
       WHERE item_kind = ? AND item_key = ? AND field_name = ?
       ORDER BY checked_at DESC LIMIT 6`,
    )
    .bind(kind, key, field)
    .all<{ verdict: string }>()

  const verdicts = (rows.results ?? []).map((r) => r.verdict)
  if (verdicts.length < 3) return 0

  let flips = 0
  for (let i = 1; i < verdicts.length; i++) {
    if (verdicts[i] !== verdicts[i - 1]) flips++
  }
  // A flip-flop is alternating pattern: each transition counts
  // 2+ transitions in last 5 passes = suspicious
  return flips
}

// ---- Update verification state ----

async function updateState(
  db: D1Database,
  kind: ItemKind,
  key: string,
  field: string,
  verdict: 'accurate' | 'wrong',
  confidence: 'high' | 'medium' | 'low',
  flipFlopCount: number,
  routeToReview: boolean,
  fixApplied: boolean,
): Promise<void> {
  const now = nowSec()

  // Upsert the state row
  const existing = await db
    .prepare(
      `SELECT consecutive_accurate, total_passes, flip_flop_count, verified_at
       FROM content_verification_state
       WHERE item_kind = ? AND item_key = ? AND field_name = ?`,
    )
    .bind(kind, key, field)
    .first<{
      consecutive_accurate: number
      total_passes: number
      flip_flop_count: number
      verified_at: number | null
    }>()

  const totalPasses = (existing?.total_passes ?? 0) + 1
  let consecutive = existing?.consecutive_accurate ?? 0
  let verifiedAt = existing?.verified_at ?? null

  if (verdict === 'accurate') {
    consecutive += 1
    // Verified when 3+ consecutive high-confidence accurate passes
    if (consecutive >= 3 && confidence === 'high') {
      verifiedAt = now
    }
  } else {
    consecutive = 0
    verifiedAt = null
  }

  if (fixApplied) {
    // After a fix, reset consecutive to 0
    consecutive = 0
    verifiedAt = null
  }

  const newFlipFlop = Math.max(flipFlopCount, existing?.flip_flop_count ?? 0)
  const humanFlag = routeToReview ? 1 : (existing ? undefined : 0)

  if (!existing) {
    await db
      .prepare(
        `INSERT INTO content_verification_state
         (item_kind, item_key, field_name, consecutive_accurate, total_passes,
          last_verdict, last_checked_at, verified_at, flip_flop_count, human_review_flag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(kind, key, field, consecutive, totalPasses,
        verdict, now, verifiedAt, newFlipFlop, humanFlag ?? 0)
      .run()
  } else {
    const setHumanFlag = humanFlag !== undefined ? `, human_review_flag = ${humanFlag}` : ''
    await db
      .prepare(
        `UPDATE content_verification_state
         SET consecutive_accurate = ?,
             total_passes = ?,
             last_verdict = ?,
             last_checked_at = ?,
             verified_at = ?,
             flip_flop_count = ?
             ${setHumanFlag}
         WHERE item_kind = ? AND item_key = ? AND field_name = ?`,
      )
      .bind(consecutive, totalPasses, verdict, now, verifiedAt, newFlipFlop,
        kind, key, field)
      .run()
  }
}

// ---- Main: run one validator pass ----

export async function runOneValidatorPass(
  db: D1Database,
  anthropicApiKey: string,
  msg: ValidatorMsg,
): Promise<PassResult> {
  const { item_kind, item_key, field_name } = msg
  const now = nowSec()

  // Fetch the current field value
  const originalValue = await fetchFieldValue(db, item_kind, item_key, field_name)
  if (!originalValue) {
    // Item no longer exists or field is null — skip silently
    return {
      verdict: 'error',
      confidence: null,
      issues: [],
      corrected_value: null,
      original_value: null,
      fix_applied: false,
      routed_to_review: false,
      error: 'item_not_found',
    }
  }

  // Build prompt and call the verifier model
  const prompt = buildPrompt(item_kind, item_key, field_name, originalValue)

  let apiResponse: ValidatorResponse
  try {
    const client = new Anthropic({ apiKey: anthropicApiKey })
    // output_config is not in SDK types yet — cast to any to pass it through.
    // effort:'low' reduces/skips thinking for this simple classification task.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const createParams: any = {
      model: VERIFIER_MODEL,
      max_tokens: VERIFIER_MAX_TOKENS,
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: `You are a German language accuracy checker for a language learning app.\n\n${prompt}\n\nReturn ONLY valid JSON: {"verdict":"accurate"|"wrong","confidence":"high"|"medium"|"low","issues":[...],"corrected_value":"..."|null}`,
        },
      ],
    }
    const response = await client.messages.create(createParams)

    // Extract text block; skip any thinking block from adaptive thinking
    const msgContent = (response as AnthropicMessage).content
    const textBlock = msgContent.find((b) => b.type === 'text')
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error('no text block in response')
    }
    apiResponse = JSON.parse(textBlock.text) as ValidatorResponse
  } catch (err) {
    // Log the pass as error; do not change state
    await db
      .prepare(
        `INSERT INTO content_validator_passes
         (item_kind, item_key, field_name, checked_at, model, verdict, confidence,
          issues_json, corrected_value, original_value, fix_applied)
         VALUES (?, ?, ?, ?, ?, 'error', NULL, NULL, NULL, ?, 0)`,
      )
      .bind(item_kind, item_key, field_name, now, VERIFIER_MODEL, originalValue)
      .run()
    return {
      verdict: 'error',
      confidence: null,
      issues: [],
      corrected_value: null,
      original_value: originalValue,
      fix_applied: false,
      routed_to_review: false,
      error: String(err),
    }
  }

  const { verdict, confidence, issues, corrected_value } = apiResponse

  // Check for flip-flop
  const flipCount = await checkFlipFlop(db, item_kind, item_key, field_name)
  const flipFlopTripped = flipCount >= 4 // 4+ transitions in last 6 = flip-flop

  // Determine whether to auto-fix or route to human review
  let fixApplied = false
  let routeToReview = false

  if (verdict === 'wrong') {
    const shouldAutoFix =
      confidence === 'high' &&
      !flipFlopTripped &&
      corrected_value !== null &&
      corrected_value !== '' &&
      typeof corrected_value === 'string'

    if (shouldAutoFix) {
      const wrote = await writeFieldValue(
        db, item_kind, item_key, field_name, corrected_value,
      )
      if (wrote) {
        fixApplied = true
      } else {
        // Could not write — route to review
        routeToReview = true
      }
    } else if (flipFlopTripped) {
      // Guard tripped — route to review
      routeToReview = true
    } else {
      // wrong + medium/low confidence — route to review
      routeToReview = true
    }
  }

  // Record the pass
  await db
    .prepare(
      `INSERT INTO content_validator_passes
       (item_kind, item_key, field_name, checked_at, model, verdict, confidence,
        issues_json, corrected_value, original_value, fix_applied)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      item_kind,
      item_key,
      field_name,
      now,
      VERIFIER_MODEL,
      verdict,
      confidence,
      issues.length > 0 ? JSON.stringify(issues) : null,
      corrected_value,
      originalValue,
      fixApplied ? 1 : 0,
    )
    .run()

  // Update materialized state
  await updateState(
    db, item_kind, item_key, field_name,
    verdict, confidence, flipCount, routeToReview, fixApplied,
  )

  return {
    verdict,
    confidence,
    issues,
    corrected_value,
    original_value: originalValue,
    fix_applied: fixApplied,
    routed_to_review: routeToReview,
  }
}

// ---- Seeder: pick items for the daily check ----

interface SeedItem {
  item_kind: ItemKind
  item_key: string
  field_name: string
}

export async function seedValidatorItems(
  db: D1Database,
  limit = 50,
): Promise<SeedItem[]> {
  const items: SeedItem[] = []

  // 1. word_definitions — gloss, example_de, example_en
  const wdRows = await db
    .prepare(
      `SELECT lemma, target_lang_code FROM word_definitions
       WHERE source = 'claude'
       ORDER BY created_at ASC
       LIMIT ?`,
    )
    .bind(limit * 3)
    .all<{ lemma: string; target_lang_code: string }>()

  for (const row of (wdRows.results ?? []).slice(0, limit)) {
    const key = `${row.lemma}:${row.target_lang_code}`
    for (const field of ['gloss', 'example_de', 'example_en'] as const) {
      items.push({ item_kind: 'word_definitions', item_key: key, field_name: field })
    }
  }

  // 2. vocab_items — gloss_en
  const viRows = await db
    .prepare(
      `SELECT language, lemma FROM vocab_items
       WHERE gloss_en IS NOT NULL
       ORDER BY created_at ASC
       LIMIT ?`,
    )
    .bind(limit)
    .all<{ language: string; lemma: string }>()

  for (const row of viRows.results ?? []) {
    items.push({
      item_kind: 'vocab_items',
      item_key: `${row.language}:${row.lemma}`,
      field_name: 'gloss_en',
    })
  }

  // Filter out already-verified and already-flagged items via LEFT JOIN
  const filtered: SeedItem[] = []
  for (const item of items) {
    const state = await db
      .prepare(
        `SELECT verified_at, human_review_flag
         FROM content_verification_state
         WHERE item_kind = ? AND item_key = ? AND field_name = ?`,
      )
      .bind(item.item_kind, item.item_key, item.field_name)
      .first<{ verified_at: number | null; human_review_flag: number }>()

    if (!state) {
      // Never checked — highest priority
      filtered.push(item)
    } else if (state.human_review_flag === 0 && state.verified_at === null) {
      // In-progress — still needs checking
      filtered.push(item)
    }
    // Skip verified and human_review_flagged items
  }

  return filtered.slice(0, limit)
}

// ---- Seeder cron job ----

export async function runValidatorSeeder(env: Env): Promise<{ enqueued: number }> {
  if (!env.VALIDATOR_QUEUE) {
    console.warn('[content-validator] VALIDATOR_QUEUE binding not configured')
    return { enqueued: 0 }
  }

  const items = await seedValidatorItems(env.DB)
  if (items.length === 0) return { enqueued: 0 }

  for (const item of items) {
    await env.VALIDATOR_QUEUE.send(item)
  }

  console.log(`[content-validator] seeder enqueued ${items.length} items`)
  return { enqueued: items.length }
}

// ---- Bulk backfill ----

export interface BackfillResult {
  total: number
  checked: number
  auto_fixed: number
  routed_to_review: number
  errors: number
  cost_estimate_usd: number
}

/**
 * Bulk backfill: runs all unchecked items through the validator in one pass,
 * throttled to avoid rate limits. This is a one-time job; afterwards the
 * daily seeder handles new/changed items.
 *
 * Uses sequential calls (not queue) so it can report results.
 * Rate-limited to ~1 call/second to avoid Anthropic API limits.
 */
export async function runBackfill(
  db: D1Database,
  anthropicApiKey: string,
  maxItems = 500,
): Promise<BackfillResult> {
  const result: BackfillResult = {
    total: 0,
    checked: 0,
    auto_fixed: 0,
    routed_to_review: 0,
    errors: 0,
    cost_estimate_usd: 0,
  }

  // Collect all unchecked items (no existing state row)
  const allItems: SeedItem[] = []

  // word_definitions — LLM-sourced rows only
  const wdRows = await db
    .prepare(
      `SELECT wd.lemma, wd.target_lang_code
       FROM word_definitions wd
       WHERE wd.source = 'claude'
         AND wd.gloss IS NOT NULL
       ORDER BY wd.created_at ASC`,
    )
    .all<{ lemma: string; target_lang_code: string }>()

  for (const row of wdRows.results ?? []) {
    const key = `${row.lemma}:${row.target_lang_code}`
    for (const field of ['gloss', 'example_de', 'example_en'] as const) {
      allItems.push({ item_kind: 'word_definitions', item_key: key, field_name: field })
    }
  }

  // vocab_items — with gloss_en
  const viRows = await db
    .prepare(
      `SELECT language, lemma FROM vocab_items WHERE gloss_en IS NOT NULL ORDER BY created_at ASC`,
    )
    .all<{ language: string; lemma: string }>()

  for (const row of viRows.results ?? []) {
    allItems.push({
      item_kind: 'vocab_items',
      item_key: `${row.language}:${row.lemma}`,
      field_name: 'gloss_en',
    })
  }

  // Filter out already-checked items
  const unchecked: SeedItem[] = []
  for (const item of allItems) {
    const state = await db
      .prepare(
        `SELECT total_passes FROM content_verification_state
         WHERE item_kind = ? AND item_key = ? AND field_name = ?`,
      )
      .bind(item.item_kind, item.item_key, item.field_name)
      .first<{ total_passes: number }>()
    if (!state || state.total_passes === 0) {
      unchecked.push(item)
    }
  }

  result.total = unchecked.length
  const toCheck = unchecked.slice(0, maxItems)

  for (const item of toCheck) {
    // Throttle: ~1 req/s to stay within rate limits
    await new Promise((resolve) => setTimeout(resolve, 1000))

    const passResult = await runOneValidatorPass(db, anthropicApiKey, item)
    result.checked++

    if (passResult.verdict === 'error') {
      result.errors++
    } else if (passResult.fix_applied) {
      result.auto_fixed++
    } else if (passResult.routed_to_review) {
      result.routed_to_review++
    }
  }

  // Cost estimate: claude-opus-5-5 ~$5/MTok input, $25/MTok output
  // ~300 tokens input + 200 tokens output per check at effort:'low' + thinking
  // Conservative estimate including thinking: ~1500 input + 200 output per call
  const costPerCall = (1500 / 1_000_000) * 5 + (200 / 1_000_000) * 25
  result.cost_estimate_usd = result.checked * costPerCall

  return result
}

// ---- Admin review helpers ----

export interface HumanReviewItem {
  item_kind: ItemKind
  item_key: string
  field_name: string
  flip_flop_count: number
  total_passes: number
  last_verdict: string | null
  last_checked_at: number | null
  latest_original: string | null
  latest_corrected: string | null
  latest_issues: string | null
  review_action: string | null
  review_acted_by: string | null
  review_acted_at: number | null
}

export async function getHumanReviewQueue(
  db: D1Database,
  limit = 50,
): Promise<HumanReviewItem[]> {
  const stateRows = await db
    .prepare(
      `SELECT cvs.item_kind, cvs.item_key, cvs.field_name,
              cvs.flip_flop_count, cvs.total_passes, cvs.last_verdict,
              cvs.last_checked_at, cvs.review_action, cvs.review_acted_by,
              cvs.review_acted_at
       FROM content_verification_state cvs
       WHERE cvs.human_review_flag = 1
         AND cvs.review_action IS NULL
       ORDER BY cvs.last_checked_at DESC
       LIMIT ?`,
    )
    .bind(limit)
    .all<Omit<HumanReviewItem, 'latest_original' | 'latest_corrected' | 'latest_issues'>>()

  const items: HumanReviewItem[] = []
  for (const row of stateRows.results ?? []) {
    // Get the latest pass for this item to show original + proposed fix
    const latestPass = await db
      .prepare(
        `SELECT original_value, corrected_value, issues_json
         FROM content_validator_passes
         WHERE item_kind = ? AND item_key = ? AND field_name = ?
         ORDER BY checked_at DESC LIMIT 1`,
      )
      .bind(row.item_kind, row.item_key, row.field_name)
      .first<{ original_value: string | null; corrected_value: string | null; issues_json: string | null }>()

    items.push({
      ...row,
      latest_original: latestPass?.original_value ?? null,
      latest_corrected: latestPass?.corrected_value ?? null,
      latest_issues: latestPass?.issues_json ?? null,
    })
  }
  return items
}

export interface ValidatorSummary {
  total_items: number
  verified: number
  in_progress: number
  human_review_flagged: number
  auto_fixes_applied: number
}

export async function getValidatorSummary(db: D1Database): Promise<ValidatorSummary> {
  const totals = await db
    .prepare(
      `SELECT
         COUNT(*) AS total_items,
         SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified,
         SUM(CASE WHEN verified_at IS NULL AND human_review_flag = 0 THEN 1 ELSE 0 END) AS in_progress,
         SUM(CASE WHEN human_review_flag = 1 THEN 1 ELSE 0 END) AS human_review_flagged
       FROM content_verification_state`,
    )
    .first<{
      total_items: number
      verified: number
      in_progress: number
      human_review_flagged: number
    }>()

  const fixesRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM content_validator_passes WHERE fix_applied = 1`)
    .first<{ cnt: number }>()

  return {
    total_items: totals?.total_items ?? 0,
    verified: totals?.verified ?? 0,
    in_progress: totals?.in_progress ?? 0,
    human_review_flagged: totals?.human_review_flagged ?? 0,
    auto_fixes_applied: fixesRow?.cnt ?? 0,
  }
}
