/// <reference types="@cloudflare/workers-types" />
/**
 * Provider balance/quota checks and secret-expiry alerts for iris.
 *
 * Runs in two modes:
 *   proactive — called from the daily cron (scheduled handler) for each
 *               configured provider. Rate-limited to 1 email per key per 24h.
 *   reactive  — called after a provider billing error. Rate-limited to 1
 *               email per provider per hour.
 *
 * Thresholds (overridable via PROVIDER_ALERT_THRESHOLDS_JSON Worker secret):
 *   elevenlabs_low_pct   = 20   alert when < 20% chars remain
 *   elevenlabs_low_days  = 3    alert when burn rate < 3 days to reset
 *   mandrill_min_quota   = 5    alert when hourly_quota < 5
 *   secret_warn_days     = 7    alert when secret expires within 7 days
 *
 * Anthropic: no balance API is available. Turn on usage alerts in the
 * Anthropic Console (Billing → Usage alerts). Iris tracks spend via
 * debitTurn() but does not hold a running Anthropic credit balance.
 */

import { emailServiceFromEnv, type EmailService } from './email'
import { newId, nowSec } from './auth'
import type { Env } from './tools/shared'

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

export interface ProviderAlertThresholds {
  elevenlabs_low_pct: number
  elevenlabs_low_days: number
  mandrill_min_quota: number
  secret_warn_days: number
}

function defaultThresholds(): ProviderAlertThresholds {
  return {
    elevenlabs_low_pct: 20,
    elevenlabs_low_days: 3,
    mandrill_min_quota: 5,
    secret_warn_days: 7,
  }
}

export function parseThresholds(raw: string | undefined): ProviderAlertThresholds {
  if (!raw) return defaultThresholds()
  try {
    const parsed = JSON.parse(raw) as Partial<ProviderAlertThresholds>
    const def = defaultThresholds()
    return {
      elevenlabs_low_pct:  parsed.elevenlabs_low_pct  ?? def.elevenlabs_low_pct,
      elevenlabs_low_days: parsed.elevenlabs_low_days ?? def.elevenlabs_low_days,
      mandrill_min_quota:  parsed.mandrill_min_quota  ?? def.mandrill_min_quota,
      secret_warn_days:    parsed.secret_warn_days    ?? def.secret_warn_days,
    }
  } catch {
    return defaultThresholds()
  }
}

// ---------------------------------------------------------------------------
// Rate-limit helpers
// ---------------------------------------------------------------------------

export async function alertSentRecently(
  db: D1Database,
  providerKey: string,
  windowSec: number,
  now: number,
): Promise<boolean> {
  const cutoff = now - windowSec
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM provider_alert_log WHERE provider_key = ? AND sent_at > ?',
    )
    .bind(providerKey, cutoff)
    .first<{ cnt: number }>()
  return (row?.cnt ?? 0) > 0
}

async function recordAlert(
  db: D1Database,
  providerKey: string,
  kind: 'proactive' | 'reactive',
  now: number,
): Promise<void> {
  await db
    .prepare(
      'INSERT INTO provider_alert_log (id, provider_key, kind, sent_at) VALUES (?, ?, ?, ?)',
    )
    .bind(newId(), providerKey, kind, now)
    .run()
}

// ---------------------------------------------------------------------------
// ElevenLabs subscription check
// ---------------------------------------------------------------------------

export interface ElevenLabsSubscription {
  character_count: number
  character_limit: number
  next_character_count_reset_unix: number
}

export async function fetchElevenLabsSubscription(
  apiKey: string,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): Promise<ElevenLabsSubscription | null> {
  try {
    const resp = await fetchFn('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': apiKey },
    })
    if (!resp.ok) return null
    return (await resp.json()) as ElevenLabsSubscription
  } catch {
    return null
  }
}

export interface ElevenLabsCheckResult {
  ok: boolean
  reason?: string
  remaining_pct?: number
  remaining_chars?: number
  reset_date?: string
  days_at_current_rate?: number
}

export function checkElevenLabsSubscription(
  sub: ElevenLabsSubscription,
  thresholds: ProviderAlertThresholds,
  now: number,
): ElevenLabsCheckResult {
  const { character_count, character_limit, next_character_count_reset_unix } = sub
  if (character_limit === 0) return { ok: true }

  const used = character_count
  const remaining = character_limit - used
  const remaining_pct = Math.round((remaining / character_limit) * 100)

  const resetDate = new Date(next_character_count_reset_unix * 1000)
  const reset_date = resetDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  const secondsToReset = next_character_count_reset_unix - now
  const daysToReset = secondsToReset / 86400

  // Estimate daily burn rate assuming a ~30-day billing period.
  let days_at_current_rate: number | undefined
  const daysInPeriod = 30
  const daysElapsed = daysInPeriod - daysToReset
  if (daysElapsed > 1 && used > 0) {
    const dailyRate = used / daysElapsed
    days_at_current_rate = dailyRate > 0 ? remaining / dailyRate : undefined
  }

  if (remaining_pct < thresholds.elevenlabs_low_pct) {
    return { ok: false, reason: 'low_pct', remaining_pct, remaining_chars: remaining, reset_date, days_at_current_rate }
  }
  if (days_at_current_rate !== undefined && days_at_current_rate < thresholds.elevenlabs_low_days) {
    return { ok: false, reason: 'low_days', remaining_pct, remaining_chars: remaining, reset_date, days_at_current_rate }
  }
  return { ok: true, remaining_pct, remaining_chars: remaining, reset_date }
}

// ---------------------------------------------------------------------------
// Mandrill quota check
// ---------------------------------------------------------------------------

export interface MandrillInfo {
  reputation: number
  hourly_quota: number
  backlog: number
}

export async function fetchMandrillInfo(
  apiKey: string,
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): Promise<MandrillInfo | null> {
  try {
    const resp = await fetchFn('https://mandrillapp.com/api/1.0/users/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: apiKey }),
    })
    if (!resp.ok) return null
    const data = (await resp.json()) as Record<string, unknown>
    // Mandrill returns {status:'error', ...} on API key failure
    if (data.status === 'error') return null
    return data as unknown as MandrillInfo
  } catch {
    return null
  }
}

export interface MandrillCheckResult {
  ok: boolean
  reason?: string
  hourly_quota?: number
  backlog?: number
}

export function checkMandrillInfo(
  info: MandrillInfo,
  thresholds: ProviderAlertThresholds,
): MandrillCheckResult {
  if (info.hourly_quota < thresholds.mandrill_min_quota) {
    return { ok: false, reason: 'low_quota', hourly_quota: info.hourly_quota, backlog: info.backlog }
  }
  if (info.backlog > 1000) {
    return { ok: false, reason: 'high_backlog', hourly_quota: info.hourly_quota, backlog: info.backlog }
  }
  return { ok: true, hourly_quota: info.hourly_quota, backlog: info.backlog }
}

// ---------------------------------------------------------------------------
// Secret expiry check
// ---------------------------------------------------------------------------

export interface SecretExpiryRow {
  name: string
  expires_at: number
  rotated_at: number | null
  notes: string | null
}

export interface SecretExpiryCheckResult {
  ok: boolean
  name: string
  expires_at: number
  days_remaining: number
  expired: boolean
}

export function checkSecretExpiry(
  row: SecretExpiryRow,
  thresholds: ProviderAlertThresholds,
  now: number,
): SecretExpiryCheckResult {
  // If rotated to a date past expiry, no alert needed.
  if (row.rotated_at !== null && row.rotated_at > row.expires_at) {
    const days_remaining = (row.expires_at - now) / 86400
    return { ok: true, name: row.name, expires_at: row.expires_at, days_remaining, expired: false }
  }

  const days_remaining = (row.expires_at - now) / 86400
  const expired = days_remaining < 0
  const within_window = days_remaining < thresholds.secret_warn_days

  if (expired || within_window) {
    return { ok: false, name: row.name, expires_at: row.expires_at, days_remaining, expired }
  }
  return { ok: true, name: row.name, expires_at: row.expires_at, days_remaining, expired: false }
}

// ---------------------------------------------------------------------------
// Proactive check runner (daily cron)
// ---------------------------------------------------------------------------

export interface ProactiveCheckResult {
  elevenlabs: 'ok' | 'alerted' | 'skipped' | 'unavailable'
  mandrill:   'ok' | 'alerted' | 'skipped' | 'unavailable'
  anthropic:  'advisory_only'
  secrets:    Array<{ name: string; result: 'ok' | 'alerted' | 'skipped' }>
}

export async function runProviderAlerts(
  env: Env,
  opts: {
    fetchOverride?: typeof globalThis.fetch
    nowOverride?: number
  } = {},
): Promise<ProactiveCheckResult> {
  const result: ProactiveCheckResult = {
    elevenlabs: 'skipped',
    mandrill:   'skipped',
    anthropic:  'advisory_only',
    secrets:    [],
  }

  const adminEmail = env.ADMIN_ALERT_EMAIL
  if (!adminEmail) {
    console.warn('[iris/provider-checks] ADMIN_ALERT_EMAIL not set; skipping all provider alerts')
    return result
  }

  const emailSvc = emailServiceFromEnv(env)
  if (!emailSvc) {
    console.warn('[iris/provider-checks] MANDRILL_API_KEY not set; cannot send alerts')
    return result
  }

  const thresholds = parseThresholds(env.PROVIDER_ALERT_THRESHOLDS_JSON)
  const fetcher = opts.fetchOverride ?? globalThis.fetch
  const now = opts.nowOverride ?? nowSec()
  const PROACTIVE_WINDOW = 86400 // 24 h

  // ---- ElevenLabs ----
  if (env.ELEVENLABS_API_KEY) {
    const sub = await fetchElevenLabsSubscription(env.ELEVENLABS_API_KEY, fetcher)
    if (!sub) {
      result.elevenlabs = 'unavailable'
      console.warn('[iris/provider-checks] ElevenLabs subscription fetch failed')
    } else {
      const check = checkElevenLabsSubscription(sub, thresholds, now)
      if (!check.ok) {
        const key = 'elevenlabs:low-balance'
        const alreadySent = await alertSentRecently(env.DB, key, PROACTIVE_WINDOW, now)
        if (!alreadySent) {
          const pct = check.remaining_pct ?? 0
          const remaining = (check.remaining_chars ?? 0).toLocaleString()
          const reset = check.reset_date ?? 'soon'
          const rateNote = check.days_at_current_rate !== undefined
            ? `, ~${Math.round(check.days_at_current_rate)} days at current rate`
            : ''
          await emailSvc.sendEmail({
            to: adminEmail,
            template: 'provider-low-balance',
            locale: 'en',
            data: {
              provider: 'ElevenLabs',
              site: 'askiris.site',
              detail: `${remaining} characters remaining (${pct}% · resets ${reset}${rateNote})`,
              affected: 'voice (TTS) for all users',
              action_link: 'https://elevenlabs.io/subscription',
            },
          })
          await recordAlert(env.DB, key, 'proactive', now)
          result.elevenlabs = 'alerted'
          console.log(`[iris/provider-checks] ElevenLabs low-balance alert sent (${pct}% remaining)`)
        } else {
          result.elevenlabs = 'skipped'
        }
      } else {
        result.elevenlabs = 'ok'
      }
    }
  }

  // ---- Mandrill ----
  // Note: checking Mandrill with the same key we send with. If the key is
  // about to expire this may still work. The secret-expiry check below
  // catches the rotation window.
  if (env.MANDRILL_API_KEY) {
    const info = await fetchMandrillInfo(env.MANDRILL_API_KEY, fetcher)
    if (!info) {
      result.mandrill = 'unavailable'
      console.warn('[iris/provider-checks] Mandrill /users/info fetch failed')
    } else {
      const check = checkMandrillInfo(info, thresholds)
      if (!check.ok) {
        const key = 'mandrill:quota'
        const alreadySent = await alertSentRecently(env.DB, key, PROACTIVE_WINDOW, now)
        if (!alreadySent) {
          const detail = check.reason === 'high_backlog'
            ? `Sending backlog: ${check.backlog} messages queued`
            : `Hourly sending quota: ${check.hourly_quota} remaining`
          await emailSvc.sendEmail({
            to: adminEmail,
            template: 'provider-low-balance',
            locale: 'en',
            data: {
              provider: 'Mandrill',
              site: 'askiris.site',
              detail,
              affected: 'password reset and confirmation emails',
              action_link: 'https://mandrillapp.com/',
            },
          })
          await recordAlert(env.DB, key, 'proactive', now)
          result.mandrill = 'alerted'
          console.log(`[iris/provider-checks] Mandrill quota alert sent (quota: ${check.hourly_quota})`)
        } else {
          result.mandrill = 'skipped'
        }
      } else {
        result.mandrill = 'ok'
      }
    }
  }

  // ---- Anthropic ----
  // No balance/credit API available from Anthropic. Turn on Console billing
  // alerts at https://console.anthropic.com/settings/billing. Iris logs raw
  // token usage via debitTurn() but does not hold a running credit balance.
  result.anthropic = 'advisory_only'

  // ---- Secret expiries ----
  const expiryRows = await env.DB
    .prepare('SELECT name, expires_at, rotated_at, notes FROM secret_expiries')
    .all<SecretExpiryRow>()

  for (const row of (expiryRows.results ?? [])) {
    const check = checkSecretExpiry(row, thresholds, now)
    if (!check.ok) {
      const key = `secret:${row.name}`
      const alreadySent = await alertSentRecently(env.DB, key, PROACTIVE_WINDOW, now)
      if (!alreadySent) {
        const daysAbs = Math.abs(Math.round(check.days_remaining))
        const days_msg = check.expired
          ? `expired ${daysAbs} day${daysAbs === 1 ? '' : 's'} ago`
          : `expires in ${Math.round(check.days_remaining)} day${Math.round(check.days_remaining) === 1 ? '' : 's'}`
        const expires_date = new Date(row.expires_at * 1000).toLocaleDateString('en-US', {
          year: 'numeric', month: 'short', day: 'numeric',
        })
        await emailSvc.sendEmail({
          to: adminEmail,
          template: 'secret-expiry',
          locale: 'en',
          data: {
            secret_name: row.name,
            site: 'askiris.site',
            days_msg,
            expires_date,
            action: `Run: scripts/rotate-secret.ts ${row.name} --expires <YYYY-MM-DD>`,
          },
        })
        await recordAlert(env.DB, key, 'proactive', now)
        result.secrets.push({ name: row.name, result: 'alerted' })
        console.log(`[iris/provider-checks] Secret expiry alert for ${row.name} (${days_msg})`)
      } else {
        result.secrets.push({ name: row.name, result: 'skipped' })
      }
    } else {
      result.secrets.push({ name: row.name, result: 'ok' })
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// Reactive alert (call after a confirmed billing error from a provider)
// ---------------------------------------------------------------------------

export async function sendReactiveAlert(
  db: D1Database,
  emailSvc: EmailService,
  adminEmail: string,
  provider: 'elevenlabs' | 'anthropic' | 'mandrill' | 'turn_pipeline',
  errorDetail: string,
  opts: { nowOverride?: number } = {},
): Promise<boolean> {
  const REACTIVE_WINDOW = 3600 // 1 hour
  const key = `${provider}:reactive`
  const now = opts.nowOverride ?? nowSec()

  const alreadySent = await alertSentRecently(db, key, REACTIVE_WINDOW, now)
  if (alreadySent) return false

  const affectedMap: Record<string, string> = {
    elevenlabs:    'voice (TTS) for all users',
    anthropic:     'AI chat for all users',
    mandrill:      'password reset and confirmation emails',
    turn_pipeline: 'turn pipeline (turns stalled in streaming state)',
  }
  const linkMap: Record<string, string> = {
    elevenlabs:    'https://elevenlabs.io/subscription',
    anthropic:     'https://console.anthropic.com/settings/billing',
    mandrill:      'https://mandrillapp.com/',
    turn_pipeline: 'https://askiris.site',
  }
  const providerLabel =
    provider === 'elevenlabs'    ? 'ElevenLabs' :
    provider === 'anthropic'     ? 'Anthropic'  :
    provider === 'turn_pipeline' ? 'Turn Pipeline' :
    'Mandrill'

  try {
    await emailSvc.sendEmail({
      to: adminEmail,
      template: 'provider-low-balance',
      locale: 'en',
      data: {
        provider: providerLabel,
        site: 'askiris.site',
        detail: `Live billing error: ${errorDetail}`,
        affected: affectedMap[provider] ?? 'unknown service',
        action_link: linkMap[provider] ?? 'https://askiris.site',
      },
    })
    await recordAlert(db, key, 'reactive', now)
    console.log(`[iris/provider-checks] Reactive alert sent for ${provider}: ${errorDetail}`)
    return true
  } catch (err) {
    console.error(`[iris/provider-checks] Failed to send reactive alert for ${provider}:`, err)
    return false
  }
}

/**
 * Stalled-turn detector (G5).
 *
 * Counts messages with status = 'streaming' whose updated_at has not
 * advanced in the last 60 seconds but were created within the last hour.
 * If the count exceeds STALLED_THRESHOLD, fires a reactive alert so the
 * originator is notified without manual monitoring.
 *
 * Called from the 15-min scheduled cron in index.ts.
 */
export async function checkStalledTurns(env: Env): Promise<void> {
  const STALLED_AGE_SECS   = 60    // streaming for >60 s without update
  const RECENCY_WINDOW_SECS = 3600 // only look at turns started in last hour
  const STALLED_THRESHOLD   = 2    // alert when ≥2 turns are stalled at once

  const adminEmail = env.ADMIN_ALERT_EMAIL
  if (!adminEmail) return
  const emailSvc = emailServiceFromEnv(env)
  if (!emailSvc) return

  try {
    const row = await env.DB
      .prepare(
        `SELECT COUNT(*) AS cnt FROM messages
         WHERE status = 'streaming'
           AND updated_at < unixepoch() - ?
           AND created_at > unixepoch() - ?`,
      )
      .bind(STALLED_AGE_SECS, RECENCY_WINDOW_SECS)
      .first<{ cnt: number }>()

    const stalledCount = row?.cnt ?? 0
    if (stalledCount >= STALLED_THRESHOLD) {
      console.warn(`[iris/provider-checks] Stalled turns detected: count=${stalledCount}`)
      await sendReactiveAlert(
        env.DB, emailSvc, adminEmail,
        'turn_pipeline',
        `${stalledCount} turn(s) stuck in streaming state for >${STALLED_AGE_SECS}s`,
      )
    }
  } catch (err) {
    console.warn('[iris/provider-checks] checkStalledTurns query failed:', err)
  }
}
