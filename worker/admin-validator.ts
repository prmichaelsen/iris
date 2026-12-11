/**
 * Admin API endpoints for the content validator review UI.
 *
 * All endpoints gated on ADMIN_USER_IDS via session auth.
 * Routes:
 *   GET  /api/admin/validator           — summary + review queue
 *   GET  /api/admin/validator/passes    — pass history for one item
 *   POST /api/admin/validator/accept    — accept proposed fix
 *   POST /api/admin/validator/keep      — keep original (dismiss flag)
 *   POST /api/admin/validator/edit      — accept custom edited value
 *   POST /api/admin/validator/backfill  — trigger one-time backfill
 */

import { getCurrentUser } from './auth'
import { nowSec } from './auth'
import {
  getHumanReviewQueue,
  getValidatorSummary,
  runBackfill,
  type ItemKind,
} from './content-validator'
import type { Env } from './tools/shared'

function isAdmin(userId: string, env: Env): boolean {
  const ids = (env.ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return ids.includes(userId)
}

function jsonError(msg: string, status = 400): Response {
  return Response.json({ error: msg }, { status })
}

// ---- GET /api/admin/validator ----

export async function handleAdminValidatorGet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  const summary = await getValidatorSummary(env.DB)
  const humanReviewQueue = await getHumanReviewQueue(env.DB, 50)

  // Recent auto-fixes (last 20)
  const recentFixes = await env.DB
    .prepare(
      `SELECT item_kind, item_key, field_name, original_value, corrected_value,
              checked_at, model
       FROM content_validator_passes
       WHERE fix_applied = 1
       ORDER BY checked_at DESC LIMIT 20`,
    )
    .all<{
      item_kind: string
      item_key: string
      field_name: string
      original_value: string | null
      corrected_value: string | null
      checked_at: number
      model: string
    }>()

  return Response.json({
    summary,
    human_review_queue: humanReviewQueue,
    recent_fixes: recentFixes.results ?? [],
  })
}

// ---- GET /api/admin/validator/passes?item_kind=...&item_key=...&field_name=... ----

export async function handleAdminValidatorPasses(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  const url = new URL(request.url)
  const itemKind = url.searchParams.get('item_kind')
  const itemKey = url.searchParams.get('item_key')
  const fieldName = url.searchParams.get('field_name')

  if (!itemKind || !itemKey || !fieldName) {
    return jsonError('item_kind, item_key, field_name required', 400)
  }

  const passes = await env.DB
    .prepare(
      `SELECT id, verdict, confidence, issues_json, corrected_value,
              original_value, fix_applied, checked_at, model
       FROM content_validator_passes
       WHERE item_kind = ? AND item_key = ? AND field_name = ?
       ORDER BY checked_at DESC LIMIT 20`,
    )
    .bind(itemKind, itemKey, fieldName)
    .all<{
      id: number
      verdict: string
      confidence: string | null
      issues_json: string | null
      corrected_value: string | null
      original_value: string | null
      fix_applied: number
      checked_at: number
      model: string
    }>()

  return Response.json({ passes: passes.results ?? [] })
}

// ---- POST /api/admin/validator/accept ----
// Body: { item_kind, item_key, field_name }
// Applies the most recent proposed fix from the passes log.

export async function handleAdminValidatorAccept(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  let body: { item_kind?: unknown; item_key?: unknown; field_name?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const itemKind = typeof body.item_kind === 'string' ? body.item_kind as ItemKind : null
  const itemKey = typeof body.item_key === 'string' ? body.item_key : null
  const fieldName = typeof body.field_name === 'string' ? body.field_name : null
  if (!itemKind || !itemKey || !fieldName) {
    return jsonError('item_kind, item_key, field_name required', 400)
  }

  // Get the most recent corrected_value for this item
  const latestPass = await env.DB
    .prepare(
      `SELECT corrected_value FROM content_validator_passes
       WHERE item_kind = ? AND item_key = ? AND field_name = ?
         AND verdict = 'wrong' AND corrected_value IS NOT NULL
       ORDER BY checked_at DESC LIMIT 1`,
    )
    .bind(itemKind, itemKey, fieldName)
    .first<{ corrected_value: string }>()

  if (!latestPass?.corrected_value) {
    return jsonError('No corrected value found for this item', 404)
  }

  // Apply the fix using the local helper
  const wrote = await applyFieldFix(env.DB, itemKind, itemKey, fieldName, latestPass.corrected_value)
  if (!wrote) return jsonError('Could not apply fix', 500)

  // Record the review action
  await recordReviewAction(env.DB, itemKind, itemKey, fieldName, 'accepted', session.user.id)

  return Response.json({ ok: true, applied_value: latestPass.corrected_value })
}

// ---- POST /api/admin/validator/keep ----
// Body: { item_kind, item_key, field_name }
// Dismisses the human_review_flag without changing the value.

export async function handleAdminValidatorKeep(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  let body: { item_kind?: unknown; item_key?: unknown; field_name?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const itemKind = typeof body.item_kind === 'string' ? body.item_kind as ItemKind : null
  const itemKey = typeof body.item_key === 'string' ? body.item_key : null
  const fieldName = typeof body.field_name === 'string' ? body.field_name : null
  if (!itemKind || !itemKey || !fieldName) {
    return jsonError('item_kind, item_key, field_name required', 400)
  }

  await recordReviewAction(env.DB, itemKind, itemKey, fieldName, 'kept', session.user.id)
  return Response.json({ ok: true })
}

// ---- POST /api/admin/validator/edit ----
// Body: { item_kind, item_key, field_name, corrected_value }
// Applies a human-edited value.

export async function handleAdminValidatorEdit(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  let body: {
    item_kind?: unknown; item_key?: unknown;
    field_name?: unknown; corrected_value?: unknown
  }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const itemKind = typeof body.item_kind === 'string' ? body.item_kind as ItemKind : null
  const itemKey = typeof body.item_key === 'string' ? body.item_key : null
  const fieldName = typeof body.field_name === 'string' ? body.field_name : null
  const correctedValue = typeof body.corrected_value === 'string' ? body.corrected_value : null

  if (!itemKind || !itemKey || !fieldName || !correctedValue) {
    return jsonError('item_kind, item_key, field_name, corrected_value required', 400)
  }

  const wrote = await applyFieldFix(env.DB, itemKind, itemKey, fieldName, correctedValue)
  if (!wrote) return jsonError('Could not apply fix', 500)

  // Log the human edit as a pass with fix_applied=1
  await env.DB
    .prepare(
      `INSERT INTO content_validator_passes
       (item_kind, item_key, field_name, checked_at, model, verdict, confidence,
        issues_json, corrected_value, original_value, fix_applied)
       VALUES (?, ?, ?, ?, 'human-edit', 'wrong', 'high', NULL, ?, NULL, 1)`,
    )
    .bind(itemKind, itemKey, fieldName, nowSec(), correctedValue)
    .run()

  await recordReviewAction(env.DB, itemKind, itemKey, fieldName, 'edited', session.user.id)
  return Response.json({ ok: true, applied_value: correctedValue })
}

// ---- POST /api/admin/validator/backfill ----
// Triggers one-time bulk backfill. Admin only.

export async function handleAdminValidatorBackfill(
  request: Request,
  env: Env,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  // This runs in a waitUntil so we can return immediately
  // For safety, limit to 200 items per backfill trigger
  const result = await runBackfill(env.DB, env.ANTHROPIC_API_KEY, 200)
  return Response.json({ ok: true, ...result })
}

// ---- Helpers ----

async function applyFieldFix(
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
      const item = items[idx]
      if (field === 'correct_answer') {
        if (item.kind === 'multiple-choice') {
          const opts = item.options as string[]
          const ci = item.correct_index as number
          if (opts && ci !== undefined) { opts[ci] = newValue; items[idx] = { ...item, options: opts } }
        } else if (item.kind === 'fill-blank') {
          items[idx] = { ...item, expected: newValue }
        } else { return false }
      } else { return false }
      await db
        .prepare(`UPDATE quiz_attempts SET items_json = ? WHERE id = ?`)
        .bind(JSON.stringify(items), attemptId)
        .run()
      return true
    }
    return false
  } catch { return false }
}

async function recordReviewAction(
  db: D1Database,
  kind: ItemKind,
  key: string,
  field: string,
  action: 'accepted' | 'kept' | 'edited',
  userId: string,
): Promise<void> {
  const now = nowSec()
  await db
    .prepare(
      `UPDATE content_verification_state
       SET human_review_flag = 0,
           review_action = ?,
           review_acted_by = ?,
           review_acted_at = ?,
           consecutive_accurate = 0
       WHERE item_kind = ? AND item_key = ? AND field_name = ?`,
    )
    .bind(action, userId, now, kind, key, field)
    .run()
}
