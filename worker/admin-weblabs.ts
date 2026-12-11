/// <reference types="@cloudflare/workers-types" />
/**
 * Admin weblab endpoints for iris.
 *
 * All routes gated by isAdmin() — returns 404 to non-admins to avoid
 * revealing the surface exists. Audit writes use the admin's email,
 * not 'admin-script'.
 *
 * Routes registered in worker/index.ts:
 *   GET  /api/admin/weblabs
 *   GET  /api/admin/weblabs/:key
 *   POST /api/admin/weblabs/:key/override
 *   POST /api/admin/weblabs/:key/rollout
 */
import type { Env } from './tools'
import {
  startRollout,
  pauseRollout,
  resumeRollout,
  launchRollout,
  killFeature,
  reviveFeature,
  setRamp,
} from './weblab'

// ---- Types ----------------------------------------------------------------

interface WeblabRow {
  feature_key: string
  description: string | null
  rollout_state: string
  ramp_bp: number
  kill_switch: number
  default_treatment: string | null
  rollout_next_step_at: string | null
}

interface TreatmentRow {
  feature_key: string
  treatment_key: string
  allocation_bp: number
}

interface OverrideRow {
  email: string
  treatment: string
  created_at: string
}

interface AuditRow {
  feature_key: string
  changed_at: string
  changed_by: string
  field_changed: string
  old_value: string | null
  new_value: string | null
}

// ---- Helpers ---------------------------------------------------------------

function notFound(): Response {
  return new Response('Not Found', { status: 404 })
}

function badRequest(msg: string): Response {
  return Response.json({ error: msg }, { status: 400 })
}

function jsonOk(data: unknown): Response {
  return Response.json(data, { status: 200 })
}

/** Emit a weblab_audit row. changedBy should be the acting admin's email. */
async function emitAudit(
  db: D1Database,
  featureKey: string,
  changedBy: string,
  fieldChanged: string,
  oldValue: string | null,
  newValue: string | null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO weblab_audit
         (feature_key, changed_at, changed_by, field_changed, old_value, new_value)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(featureKey, new Date().toISOString(), changedBy, fieldChanged, oldValue, newValue)
    .run()
}

// ---- GET /api/admin/weblabs ------------------------------------------------
// Returns all weblabs with treatment list, active override count, and state.

export async function handleAdminWeblabsList(
  _request: Request,
  env: Env,
): Promise<Response> {
  const { results: features } = await env.DB
    .prepare(
      `SELECT feature_key, description, rollout_state, ramp_bp, kill_switch,
              default_treatment, rollout_next_step_at
       FROM weblab_features ORDER BY feature_key ASC`,
    )
    .all<WeblabRow>()

  const { results: treatments } = await env.DB
    .prepare(
      `SELECT feature_key, treatment_key, allocation_bp
       FROM weblab_treatments ORDER BY feature_key ASC, treatment_key ASC`,
    )
    .all<TreatmentRow>()

  // Count active overrides per feature
  const { results: overrideCounts } = await env.DB
    .prepare(
      `SELECT feature_key, COUNT(*) AS cnt
       FROM weblab_email_overrides
       WHERE revoked_at IS NULL
       GROUP BY feature_key`,
    )
    .all<{ feature_key: string; cnt: number }>()

  const treatmentMap = new Map<string, TreatmentRow[]>()
  for (const t of treatments) {
    const arr = treatmentMap.get(t.feature_key) ?? []
    arr.push(t)
    treatmentMap.set(t.feature_key, arr)
  }

  const overrideCountMap = new Map<string, number>()
  for (const oc of overrideCounts) {
    overrideCountMap.set(oc.feature_key, oc.cnt)
  }

  const weblabs = features.map((f) => ({
    key: f.feature_key,
    description: f.description ?? '',
    state: f.rollout_state,
    ramp_bp: f.ramp_bp,
    kill_switch: f.kill_switch === 1,
    default_treatment: f.default_treatment,
    rollout_next_step_at: f.rollout_next_step_at,
    override_count: overrideCountMap.get(f.feature_key) ?? 0,
    treatments: (treatmentMap.get(f.feature_key) ?? []).map((t) => ({
      key: t.treatment_key,
      allocation_bp: t.allocation_bp,
    })),
  }))

  return jsonOk({ weblabs })
}

// ---- GET /api/admin/weblabs/:key -------------------------------------------
// Returns a single weblab with full detail: treatments, overrides, audit.

export async function handleAdminWeblabDetail(
  _request: Request,
  env: Env,
  featureKey: string,
): Promise<Response> {
  const feature = await env.DB
    .prepare(
      `SELECT feature_key, description, rollout_state, ramp_bp, kill_switch,
              default_treatment, rollout_next_step_at
       FROM weblab_features WHERE feature_key = ?`,
    )
    .bind(featureKey)
    .first<WeblabRow>()

  if (!feature) return notFound()

  const { results: treatments } = await env.DB
    .prepare(
      `SELECT treatment_key, allocation_bp
       FROM weblab_treatments WHERE feature_key = ? ORDER BY treatment_key ASC`,
    )
    .bind(featureKey)
    .all<{ treatment_key: string; allocation_bp: number }>()

  const { results: overrides } = await env.DB
    .prepare(
      `SELECT email, treatment, created_at
       FROM weblab_email_overrides
       WHERE feature_key = ? AND revoked_at IS NULL
       ORDER BY email ASC`,
    )
    .bind(featureKey)
    .all<OverrideRow>()

  const { results: audit } = await env.DB
    .prepare(
      `SELECT feature_key, changed_at, changed_by, field_changed, old_value, new_value
       FROM weblab_audit WHERE feature_key = ?
       ORDER BY changed_at DESC LIMIT 50`,
    )
    .bind(featureKey)
    .all<AuditRow>()

  return jsonOk({
    key: feature.feature_key,
    description: feature.description ?? '',
    state: feature.rollout_state,
    ramp_bp: feature.ramp_bp,
    kill_switch: feature.kill_switch === 1,
    default_treatment: feature.default_treatment,
    rollout_next_step_at: feature.rollout_next_step_at,
    treatments: treatments.map((t) => ({
      key: t.treatment_key,
      allocation_bp: t.allocation_bp,
    })),
    overrides: overrides.map((o) => ({
      email: o.email,
      treatment: o.treatment,
      granted_at: o.created_at,
    })),
    audit: audit.map((a) => ({
      at: a.changed_at,
      by: a.changed_by,
      field: a.field_changed,
      old: a.old_value,
      new: a.new_value,
    })),
  })
}

// ---- POST /api/admin/weblabs/:key/override ---------------------------------
// Body: { email: string, treatment: string | 'auto' }
// 'auto' revokes the override (sets revoked_at). Otherwise creates/updates.
// Emails are stored lowercased.

export async function handleAdminWeblabOverride(
  request: Request,
  env: Env,
  featureKey: string,
  adminEmail: string,
): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return badRequest('Invalid JSON')
  }
  if (
    typeof body !== 'object' ||
    body === null ||
    typeof (body as Record<string, unknown>).email !== 'string' ||
    typeof (body as Record<string, unknown>).treatment !== 'string'
  ) {
    return badRequest('email and treatment are required')
  }

  const email = ((body as Record<string, string>).email).trim().toLowerCase()
  const treatment = (body as Record<string, string>).treatment

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return badRequest('Invalid email')
  }

  // Validate feature exists
  const feature = await env.DB
    .prepare('SELECT feature_key FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ feature_key: string }>()
  if (!feature) return notFound()

  if (treatment === 'auto') {
    // Revoke: set revoked_at on any active override for this email+feature
    const existing = await env.DB
      .prepare(
        `SELECT id FROM weblab_email_overrides
         WHERE feature_key = ? AND email = ? AND revoked_at IS NULL`,
      )
      .bind(featureKey, email).first<{ id: number }>()
    if (existing) {
      await env.DB
        .prepare(
          `UPDATE weblab_email_overrides SET revoked_at = ? WHERE id = ?`,
        )
        .bind(new Date().toISOString(), existing.id).run()
      await emitAudit(env.DB, featureKey, adminEmail, 'email_override', email, null)
    }
    return jsonOk({ ok: true, action: 'revoked', email })
  }

  // Validate treatment exists for this feature
  const treatmentRow = await env.DB
    .prepare(
      `SELECT treatment_key FROM weblab_treatments
       WHERE feature_key = ? AND treatment_key = ?`,
    )
    .bind(featureKey, treatment).first<{ treatment_key: string }>()
  if (!treatmentRow) return badRequest('Unknown treatment for this feature')

  // Revoke any existing override first
  const existing = await env.DB
    .prepare(
      `SELECT id, treatment FROM weblab_email_overrides
       WHERE feature_key = ? AND email = ? AND revoked_at IS NULL`,
    )
    .bind(featureKey, email)
    .first<{ id: number; treatment: string }>()

  const now = new Date().toISOString()

  if (existing) {
    if (existing.treatment === treatment) {
      // No change needed
      return jsonOk({ ok: true, action: 'unchanged', email, treatment })
    }
    await env.DB
      .prepare(`UPDATE weblab_email_overrides SET revoked_at = ? WHERE id = ?`)
      .bind(now, existing.id).run()
  }

  // Insert new override
  await env.DB
    .prepare(
      `INSERT INTO weblab_email_overrides
         (feature_key, email, treatment, created_by, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(featureKey, email, treatment, adminEmail, now).run()

  const action = existing ? 'updated' : 'created'
  await emitAudit(env.DB, featureKey, adminEmail, 'email_override', existing?.treatment ?? null, treatment)

  return jsonOk({ ok: true, action, email, treatment })
}

// ---- DELETE /api/admin/weblabs/:key/override/:email -----------------------
// Revokes the override for a specific email.

export async function handleAdminWeblabRevokeOverride(
  _request: Request,
  env: Env,
  featureKey: string,
  email: string,
  adminEmail: string,
): Promise<Response> {
  const normalEmail = email.trim().toLowerCase()

  const existing = await env.DB
    .prepare(
      `SELECT id, treatment FROM weblab_email_overrides
       WHERE feature_key = ? AND email = ? AND revoked_at IS NULL`,
    )
    .bind(featureKey, normalEmail)
    .first<{ id: number; treatment: string }>()

  if (!existing) {
    return jsonOk({ ok: true, action: 'noop' })
  }

  await env.DB
    .prepare(`UPDATE weblab_email_overrides SET revoked_at = ? WHERE id = ?`)
    .bind(new Date().toISOString(), existing.id).run()

  await emitAudit(env.DB, featureKey, adminEmail, 'email_override', normalEmail, null)
  return jsonOk({ ok: true, action: 'revoked', email: normalEmail })
}

// ---- POST /api/admin/weblabs/:key/rollout ----------------------------------
// Body: { action: 'start'|'pause'|'resume'|'launch'|'kill'|'restore'|'ramp',
//         ramp_bp?: number }
// Actions that change what real users see require a confirm step in the UI;
// the server accepts them directly — the confirm lives in the client.

export async function handleAdminWeblabRollout(
  request: Request,
  env: Env,
  featureKey: string,
  adminEmail: string,
): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return badRequest('Invalid JSON')
  }
  if (typeof body !== 'object' || body === null) return badRequest('Invalid body')
  const action = (body as Record<string, unknown>).action

  // Validate feature exists
  const feature = await env.DB
    .prepare('SELECT feature_key FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ feature_key: string }>()
  if (!feature) return notFound()

  try {
    switch (action) {
      case 'start':
        await startRollout(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'start')
        break
      case 'pause':
        await pauseRollout(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'pause')
        break
      case 'resume':
        await resumeRollout(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'resume')
        break
      case 'launch':
        await launchRollout(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'launch')
        break
      case 'kill':
        await killFeature(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'kill')
        break
      case 'restore':
        await reviveFeature(env.DB, featureKey)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, 'restore')
        break
      case 'ramp': {
        const rampBp = (body as Record<string, unknown>).ramp_bp
        if (typeof rampBp !== 'number' || !Number.isInteger(rampBp) || rampBp < 0 || rampBp > 10000) {
          return badRequest('ramp_bp must be an integer 0–10000')
        }
        await setRamp(env.DB, featureKey, rampBp)
        await emitAudit(env.DB, featureKey, adminEmail, 'rollout_action', null, `ramp:${rampBp}`)
        break
      }
      default:
        return badRequest('Unknown action')
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return Response.json({ error: msg }, { status: 409 })
  }

  return jsonOk({ ok: true, action })
}
