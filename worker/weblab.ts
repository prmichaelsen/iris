/// <reference types="@cloudflare/workers-types" />
/**
 * Weblab v2 — feature-flag and experiment system for iris.
 *
 * Implements specs S-WLv2-4 (evaluation engine), S-WLv2-5 (exposure
 * ledger), S-WLv2-6 (rollout scheduler), S-WLv2-7 (monitor gate —
 * MonitorFn, checkMonitors, monitorRegistry), and S-WLv2-9 (client
 * bundle).
 *
 * Evaluation precedence (first match wins):
 *   1. Kill switch   → treatment null
 *   2. Email override
 *   3. Entity grant — business
 *   4. Entity grant — user
 *   5. Ramp + treatment assignment (FNV-32 bucketing)
 *   6. Default treatment
 *   7. Fail safe (D1 error path)
 */

// ---------------------------------------------------------------------------
// S-WLv2-2 FR5 — FNV-32 hash (Fowler-Noll-Vo 1a, 32-bit)
// ---------------------------------------------------------------------------

function fnv32(input: string): number {
  const FNV_OFFSET = 2166136261 // 0x811c9dc5
  const FNV_PRIME  = 16777619   // 0x01000193
  const bytes = new TextEncoder().encode(input)
  let hash = FNV_OFFSET >>> 0
  for (const b of bytes) {
    hash = ((hash ^ b) >>> 0)
    // Multiply by prime, keeping within 32 bits.
    // JavaScript bitwise ops truncate to 32-bit signed int; use Math.imul
    // for the lower 32 bits of the multiplication.
    hash = Math.imul(hash, FNV_PRIME) >>> 0
  }
  return hash >>> 0 // unsigned 32-bit
}

// ---------------------------------------------------------------------------
// S-WLv2-4 FR2 — EvalResult type
// ---------------------------------------------------------------------------

export interface EvalContext {
  userId?: string | null
  businessId?: string | null
  email?: string | null
}

export interface EvalResult {
  treatment: string | null
  source:
    | 'kill_switch'
    | 'email_override'
    | 'entity_grant'
    | 'ramp'
    | 'default'
    | 'fail_safe'
  enrolled: boolean   // true only when source === 'ramp'
  bucket: number | null  // 0–9999 when source === 'ramp', null otherwise
}

// ---------------------------------------------------------------------------
// S-WLv2-4 — evaluateFeature
// ---------------------------------------------------------------------------

export async function evaluateFeature(
  db: D1Database,
  featureKey: string,
  context: EvalContext = {},
  env?: { WEBLAB_FAIL_MODE?: string },
): Promise<EvalResult> {
  try {
    // Fetch the feature row (all needed columns in one query)
    const feature = await db
      .prepare(
        `SELECT kill_switch, fail_mode, default_treatment, ramp_bp
         FROM weblab_features WHERE feature_key = ?`,
      )
      .bind(featureKey)
      .first<{
        kill_switch: number
        fail_mode: string
        default_treatment: string
        ramp_bp: number
      }>()

    if (!feature) {
      // Unknown feature — fail safe using env var
      const mode = env?.WEBLAB_FAIL_MODE ?? 'closed'
      return {
        treatment: mode === 'open' ? 'control' : null,
        source: 'fail_safe',
        enrolled: false,
        bucket: null,
      }
    }

    // Step 1: Kill switch
    if (feature.kill_switch === 1) {
      return { treatment: null, source: 'kill_switch', enrolled: false, bucket: null }
    }

    // Step 2: Email override
    if (context.email) {
      const override = await db
        .prepare(
          `SELECT treatment FROM weblab_email_overrides
           WHERE feature_key = ? AND email = ? AND revoked_at IS NULL LIMIT 1`,
        )
        .bind(featureKey, context.email.toLowerCase())
        .first<{ treatment: string }>()
      if (override) {
        return { treatment: override.treatment, source: 'email_override', enrolled: false, bucket: null }
      }
    }

    // Step 3: Entity grant — business
    if (context.businessId) {
      const grant = await db
        .prepare(
          `SELECT treatment FROM weblab_entity_grants
           WHERE feature_key = ? AND entity_type = 'business'
             AND entity_id = ? AND revoked_at IS NULL LIMIT 1`,
        )
        .bind(featureKey, context.businessId)
        .first<{ treatment: string }>()
      if (grant) {
        return {
          treatment: grant.treatment === 'off' ? null : grant.treatment,
          source: 'entity_grant',
          enrolled: false,
          bucket: null,
        }
      }
    }

    // Step 4: Entity grant — user
    if (context.userId) {
      const grant = await db
        .prepare(
          `SELECT treatment FROM weblab_entity_grants
           WHERE feature_key = ? AND entity_type = 'user'
             AND entity_id = ? AND revoked_at IS NULL LIMIT 1`,
        )
        .bind(featureKey, context.userId)
        .first<{ treatment: string }>()
      if (grant) {
        return {
          treatment: grant.treatment === 'off' ? null : grant.treatment,
          source: 'entity_grant',
          enrolled: false,
          bucket: null,
        }
      }
    }

    // Step 5: Ramp
    if (feature.ramp_bp > 0 && (context.userId || context.businessId)) {
      const entityId = context.userId ?? context.businessId!
      const enrollmentBucket = fnv32(entityId + ':' + featureKey) % 10000
      if (enrollmentBucket < feature.ramp_bp) {
        // Enrolled — assign treatment
        const rows = await db
          .prepare(
            `SELECT treatment_key, allocation_bp FROM weblab_treatments
             WHERE feature_key = ? ORDER BY treatment_key ASC`,
          )
          .bind(featureKey)
          .all<{ treatment_key: string; allocation_bp: number }>()
        const treatments = rows.results ?? []
        const sumAlloc = treatments.reduce((s, t) => s + t.allocation_bp, 0)
        if (sumAlloc > 0) {
          const treatmentBucket = fnv32(entityId + ':' + featureKey + ':treatment') % sumAlloc
          let cum = 0
          for (const t of treatments) {
            cum += t.allocation_bp
            if (treatmentBucket < cum) {
              return { treatment: t.treatment_key, source: 'ramp', enrolled: true, bucket: enrollmentBucket }
            }
          }
        }
        // sum_alloc = 0: fall through to default
      }
      // Not enrolled: fall through to default
    }

    // Step 6: Default
    return {
      treatment: feature.default_treatment,
      source: 'default',
      enrolled: false,
      bucket: null,
    }

  } catch (err) {
    console.error(`[weblab] evaluateFeature error for ${featureKey}:`, err)
    // Step 7: Fail safe
    return { treatment: null, source: 'fail_safe', enrolled: false, bucket: null }
  }
}

// ---------------------------------------------------------------------------
// S-WLv2-5 — writeExposure
// ---------------------------------------------------------------------------

export async function writeExposure(
  db: D1Database,
  result: EvalResult,
  context: {
    featureKey: string
    entityType: 'user' | 'business'
    entityId: string | null
    requestId?: string
  },
): Promise<void> {
  // INV-EXP-ANON-SKIP: skip anonymous entities
  if (!context.entityId) return
  // Skip kill_switch exposures to reduce noise
  if (result.source === 'kill_switch') return
  try {
    await db
      .prepare(
        `INSERT INTO weblab_exposures
           (feature_key, entity_type, entity_id, evaluated_at, bucket,
            treatment, source, request_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        context.featureKey,
        context.entityType,
        context.entityId,
        new Date().toISOString(),
        result.bucket,
        result.treatment ?? '',
        result.source,
        context.requestId ?? null,
      )
      .run()
  } catch (err) {
    // INV-EXP-NOTHROW: swallow errors; must not fail request path
    console.error('[weblab] writeExposure error:', err)
  }
}

// ---------------------------------------------------------------------------
// S-WLv2-9 — Client bundle
// ---------------------------------------------------------------------------

export const FEATURE_KEYS_FOR_CLIENT = ['iris-barge-in', 'iris-speaking-speed', 'iris-race-mode', 'iris-multi-language', 'iris-pronunciation-check', 'iris-character-scenes', 'iris-live-webrtc'] as const

export interface ClientBundleContext {
  userId: string | null
  businessId: string | null  // null for iris (no business entity)
  email: string | null
  featureKeys: readonly string[]
}

export interface ClientBundle {
  features: Record<string, { treatment: string | null; enrolled: boolean }>
}

export async function buildClientBundle(
  db: D1Database,
  ctx: ClientBundleContext,
  executionCtx?: ExecutionContext,
): Promise<ClientBundle> {
  const bundle: ClientBundle = { features: {} }
  const evalCtx: EvalContext = {
    userId: ctx.userId ?? undefined,
    businessId: ctx.businessId ?? undefined,
    email: ctx.email ?? undefined,
  }
  for (const featureKey of ctx.featureKeys) {
    const result = await evaluateFeature(db, featureKey, evalCtx)
    bundle.features[featureKey] = { treatment: result.treatment, enrolled: result.enrolled }
    // Write exposure non-blocking if we have an entity ID
    if (executionCtx && ctx.userId) {
      executionCtx.waitUntil(
        writeExposure(db, result, {
          featureKey,
          entityType: 'user',
          entityId: ctx.userId,
        }),
      )
    }
  }
  return bundle
}

// ---------------------------------------------------------------------------
// S-WLv2-6 — Rollout state machine
// ---------------------------------------------------------------------------

const EXPERIMENT_STEPS: number[] = [100, 500, 1000, 2500, 5000]
const LAUNCH_STEPS: number[] = [5000, 6250, 7500, 8750, 10000]
const H24 = 24 * 60 * 60 * 1000
const H48 = 48 * 60 * 60 * 1000

function isoNow(): string { return new Date().toISOString() }
function isoPlus(ms: number): string { return new Date(Date.now() + ms).toISOString() }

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
    .bind(featureKey, isoNow(), changedBy, fieldChanged, oldValue, newValue)
    .run()
}

/** S-WLv2-6 FR4 — start rollout experiment */
export async function startRollout(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT rollout_state FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ rollout_state: string }>()
  if (!row || row.rollout_state !== 'off') throw new Error(`start: state must be 'off', got '${row?.rollout_state}'`)
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET
         rollout_state = 'experiment', rollout_step_index = 0, ramp_bp = 100,
         rollout_started_at = ?, rollout_next_step_at = ?, updated_at = ?
       WHERE feature_key = ?`,
    )
    .bind(now, isoPlus(H24), now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', 'off', 'experiment')
}

/** S-WLv2-6 FR6 — transition experiment_hold → launch */
export async function launchRollout(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT rollout_state FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ rollout_state: string }>()
  if (!row || row.rollout_state !== 'experiment_hold') throw new Error(`launch: state must be 'experiment_hold', got '${row?.rollout_state}'`)
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET
         rollout_state = 'launch', rollout_step_index = 0,
         rollout_next_step_at = ?, updated_at = ?
       WHERE feature_key = ?`,
    )
    .bind(isoPlus(H48), now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', 'experiment_hold', 'launch')
}

/** S-WLv2-6 FR7 — pause rollout */
export async function pauseRollout(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT rollout_state FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ rollout_state: string }>()
  if (!row || !['experiment', 'launch'].includes(row.rollout_state)) {
    throw new Error(`pause: state must be experiment or launch, got '${row?.rollout_state}'`)
  }
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET rollout_state = 'paused', rollout_next_step_at = NULL,
         updated_at = ? WHERE feature_key = ?`,
    )
    .bind(now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', row.rollout_state, 'paused')
}

/** S-WLv2-6 FR8 — resume rollout (recovers prior state from audit) */
export async function resumeRollout(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT rollout_state FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ rollout_state: string }>()
  if (!row || row.rollout_state !== 'paused') {
    throw new Error(`resume: state must be 'paused', got '${row?.rollout_state}'`)
  }
  // Recover prior active state from audit
  const audit = await db
    .prepare(
      `SELECT new_value FROM weblab_audit
       WHERE feature_key = ? AND field_changed = 'rollout_state'
         AND new_value IN ('experiment', 'launch')
       ORDER BY changed_at DESC LIMIT 1`,
    )
    .bind(featureKey).first<{ new_value: string }>()
  const prior = audit?.new_value ?? 'experiment'
  const interval = prior === 'launch' ? H48 : H24
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET rollout_state = ?, rollout_next_step_at = ?,
         updated_at = ? WHERE feature_key = ?`,
    )
    .bind(prior, isoPlus(interval), now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', 'paused', prior)
}

/** S-WLv2-6 FR9 — kill feature (sets kill_switch=1) */
export async function killFeature(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT kill_switch FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ kill_switch: number }>()
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET kill_switch = 1, rollout_state = 'killed',
         rollout_next_step_at = NULL, updated_at = ? WHERE feature_key = ?`,
    )
    .bind(now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'kill_switch', String(row?.kill_switch ?? 0), '1')
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', null, 'killed')
}

/** Revive a killed feature (clears kill_switch) */
export async function reviveFeature(db: D1Database, featureKey: string): Promise<void> {
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET kill_switch = 0, rollout_state = 'off',
         updated_at = ? WHERE feature_key = ?`,
    )
    .bind(now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'kill_switch', '1', '0')
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', 'killed', 'off')
}

/** Reset rollout to 'off' state */
export async function resetRollout(db: D1Database, featureKey: string): Promise<void> {
  const row = await db
    .prepare('SELECT rollout_state FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ rollout_state: string }>()
  const now = isoNow()
  await db
    .prepare(
      `UPDATE weblab_features SET rollout_state = 'off', ramp_bp = 0, rollout_step_index = 0,
         rollout_started_at = NULL, rollout_next_step_at = NULL, updated_at = ?
       WHERE feature_key = ?`,
    )
    .bind(now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'rollout_state', row?.rollout_state ?? null, 'off')
}

/** Set ramp_bp directly (manual override) */
export async function setRamp(db: D1Database, featureKey: string, rampBp: number): Promise<void> {
  if (rampBp < 0 || rampBp > 10000) throw new Error(`ramp_bp must be 0–10000, got ${rampBp}`)
  const row = await db
    .prepare('SELECT ramp_bp FROM weblab_features WHERE feature_key = ?')
    .bind(featureKey).first<{ ramp_bp: number }>()
  const now = isoNow()
  await db
    .prepare(`UPDATE weblab_features SET ramp_bp = ?, updated_at = ? WHERE feature_key = ?`)
    .bind(rampBp, now, featureKey).run()
  await emitAudit(db, featureKey, 'admin-script', 'ramp_bp', String(row?.ramp_bp ?? 0), String(rampBp))
}

// ---------------------------------------------------------------------------
// S-WLv2-7 — Monitor Gate
// ---------------------------------------------------------------------------

/**
 * MonitorFn — a function that inspects runtime signal and returns
 * green (advance OK) or red (hold this cron cycle).
 * Implementations are registered in monitorRegistry at startup; the
 * D1 table (weblab_monitors) stores which keys are active per feature.
 */
export type MonitorFn = (
  db: D1Database,
  featureKey: string,
) => Promise<{ green: boolean; detail?: string }>

/**
 * Product-level monitor registry.  Ships empty (MVP posture):
 * all rollout steps auto-advance because there are no active monitors
 * in the weblab_monitors table.  Wire in monitor functions here as
 * they are built (e.g. error-rate monitoring, latency gates).
 */
export const monitorRegistry = new Map<string, MonitorFn>()

/**
 * checkMonitors — queries weblab_monitors for active rows on this
 * feature, calls each registered MonitorFn, returns false if any
 * returns red.  Unregistered keys are treated as green (forward-compat).
 * D1 errors are caught and treated as green (safe default: advance,
 * not block forever).
 *
 * Implements spec.weblab-monitor-gate~f80e220f FR3.
 */
export async function checkMonitors(
  db: D1Database,
  registry: Map<string, MonitorFn>,
  featureKey: string,
): Promise<boolean> {
  try {
    const rows = await db
      .prepare(
        `SELECT monitor_key FROM weblab_monitors
         WHERE feature_key = ? AND is_active = 1`,
      )
      .bind(featureKey)
      .all<{ monitor_key: string }>()

    const activeKeys = rows.results ?? []
    if (activeKeys.length === 0) return true  // No active monitors → auto-advance

    for (const { monitor_key } of activeKeys) {
      const fn = registry.get(monitor_key)
      if (!fn) continue  // Unregistered key → green (INV-MG-UNREGISTERED-GREEN)
      const result = await fn(db, featureKey)
      if (!result.green) {
        console.log(`[weblab] monitor ${monitor_key} red for ${featureKey}: ${result.detail ?? ''}`)
        return false  // Any red → skip this cycle (INV-MG-SKIP-NOT-PAUSE)
      }
    }
    return true
  } catch (err) {
    // D1 error — treat as green (INV-MG-NOTHROW)
    console.warn(`[weblab] checkMonitors error for ${featureKey}:`, err)
    return true
  }
}

// ---------------------------------------------------------------------------
// S-WLv2-6 FR5 — advance() — cron-driven step advancement
// ---------------------------------------------------------------------------

interface FeatureRow {
  feature_key: string
  rollout_state: string
  rollout_step_index: number
  rollout_next_step_at: string | null
  ramp_bp: number
}

async function advanceFeature(
  db: D1Database,
  f: FeatureRow,
  registry: Map<string, MonitorFn>,
): Promise<void> {
  const now = Date.now()
  const nextAt = f.rollout_next_step_at ? new Date(f.rollout_next_step_at).getTime() : null
  if (!nextAt || now < nextAt) return  // Pre-condition 1: timing

  const isExperiment = f.rollout_state === 'experiment'
  const isLaunch = f.rollout_state === 'launch'
  if (!isExperiment && !isLaunch) return  // Pre-condition 2: active rollout state

  // Pre-condition 3: monitor gate (S-WLv2-7)
  const allGreen = await checkMonitors(db, registry, f.feature_key)
  if (!allGreen) {
    console.log(`[weblab] monitor hold — skipping advance for ${f.feature_key}`)
    return
  }

  const steps = isExperiment ? EXPERIMENT_STEPS : LAUNCH_STEPS
  const stepInterval = isExperiment ? H24 : H48
  const idx = f.rollout_step_index

  if (idx < 4) {
    // Advance to next step
    const newIdx = idx + 1
    const newRamp = steps[newIdx]
    const nextStep = isoPlus(stepInterval)
    const nowIso = isoNow()
    await db
      .prepare(
        `UPDATE weblab_features SET ramp_bp = ?, rollout_step_index = ?,
           rollout_next_step_at = ?, updated_at = ? WHERE feature_key = ?`,
      )
      .bind(newRamp, newIdx, nextStep, nowIso, f.feature_key).run()
    await emitAudit(db, f.feature_key, 'cron-advance', 'ramp_bp', String(f.ramp_bp), String(newRamp))
    await emitAudit(db, f.feature_key, 'cron-advance', 'rollout_step_index', String(idx), String(newIdx))
    console.log(`[weblab] advanced ${f.feature_key}: step ${newIdx}, ramp_bp ${newRamp}`)
  } else {
    // Final step — transition state
    const nowIso = isoNow()
    if (isExperiment) {
      // experiment step 4 → experiment_hold at 50%
      await db
        .prepare(
          `UPDATE weblab_features SET rollout_state = 'experiment_hold', ramp_bp = 5000,
             rollout_next_step_at = NULL, updated_at = ? WHERE feature_key = ?`,
        )
        .bind(nowIso, f.feature_key).run()
      await emitAudit(db, f.feature_key, 'cron-advance', 'rollout_state', 'experiment', 'experiment_hold')
      console.log(`[weblab] ${f.feature_key}: transitioned to experiment_hold (50%)`)
    } else {
      // launch step 4 → full at 100%
      await db
        .prepare(
          `UPDATE weblab_features SET rollout_state = 'full', ramp_bp = 10000,
             rollout_next_step_at = NULL, updated_at = ? WHERE feature_key = ?`,
        )
        .bind(nowIso, f.feature_key).run()
      await emitAudit(db, f.feature_key, 'cron-advance', 'rollout_state', 'launch', 'full')
      console.log(`[weblab] ${f.feature_key}: transitioned to full (100%)`)
    }
  }
}

/** Run all pending rollout step advances. Called by the cron handler. */
export async function runWeblabRolloutAdvances(
  db: D1Database,
  registry: Map<string, MonitorFn> = monitorRegistry,
): Promise<void> {
  try {
    const rows = await db
      .prepare(
        `SELECT feature_key, rollout_state, rollout_step_index, rollout_next_step_at, ramp_bp
         FROM weblab_features
         WHERE rollout_state IN ('experiment', 'launch')
           AND rollout_next_step_at IS NOT NULL
           AND rollout_next_step_at <= datetime('now')`,
      )
      .all<FeatureRow>()
    for (const row of rows.results ?? []) {
      await advanceFeature(db, row, registry).catch((e) =>
        console.error(`[weblab] advance error for ${row.feature_key}:`, e),
      )
    }
  } catch (err) {
    console.error('[weblab] runWeblabRolloutAdvances error:', err)
  }
}

// ---------------------------------------------------------------------------
// Legacy compatibility — the Weblab class wraps evaluateFeature
// (kept so existing callers compile; prefer evaluateFeature directly)
// ---------------------------------------------------------------------------

/** @deprecated Use evaluateFeature() directly. */
export class Weblab {
  constructor(private readonly db: D1Database) {}
  async evaluate(
    featureKey: string,
    opts: { email?: string | null } = {},
  ): Promise<{ treatment: string | null; source: string }> {
    const result = await evaluateFeature(this.db, featureKey, { email: opts.email })
    return result
  }
}
