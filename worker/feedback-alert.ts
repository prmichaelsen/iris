/**
 * Instant feedback alert emails.
 *
 * Called right after a feedback row is inserted into the DB. Sends one
 * email to ADMIN_ALERT_EMAIL for every qualifying insert.
 *
 * Rate limits (enforced with D1 queries against the feedback table):
 *   - At most 5 instant alerts per user per hour.
 *   - Identical crash_error values from the same user within 10 minutes
 *     produce only one alert (crash dedup).
 *
 * Rows over the limit are still saved and included in the daily digest.
 *
 * No model calls are made — this is pure DB + email.
 */

import { nowSec } from './auth'
import { EmailService, MandrillTransport, type FeedbackAlertRow } from './email'
import type { Env } from './tools/shared'

/** Parameters for a just-inserted feedback row. */
export interface FeedbackAlertParams {
  id: string
  user_id: string
  user_email?: string | null
  kind: string
  summary: string | null
  user_quote: string | null
  conversation_id: string | null
  source: string
  site_version?: string | null
  crash_error?: string | null
  crash_route?: string | null
  created_at: number
}

/** Max instant alerts per user per hour (all sources). */
const MAX_ALERTS_PER_HOUR = 5

/** Dedup window for identical crash_error from the same user (seconds). */
const CRASH_DEDUP_WINDOW_SEC = 600

/**
 * Attempt to send an instant feedback alert.
 *
 * Returns immediately if ADMIN_ALERT_EMAIL or MANDRILL_API_KEY are unset.
 * Throttle failures are logged but do not propagate — the insert already
 * succeeded and the row is in the daily digest regardless.
 *
 * Never throws. Designed for use in ctx.waitUntil() / fire-and-forget.
 */
export async function maybeSendFeedbackAlert(
  env: Env,
  params: FeedbackAlertParams,
): Promise<void> {
  const adminEmail = env.ADMIN_ALERT_EMAIL
  if (!adminEmail) return
  if (!env.MANDRILL_API_KEY) return

  try {
    const now = nowSec()
    const oneHourAgo = now - 3600

    // Rate limit: 5 per user per hour across all sources
    const rateRow = await env.DB
      .prepare(
        `SELECT COUNT(*) AS cnt FROM feedback
           WHERE user_id = ? AND created_at > ? AND alert_sent_at IS NOT NULL`,
      )
      .bind(params.user_id, oneHourAgo)
      .first<{ cnt: number }>()

    if ((rateRow?.cnt ?? 0) >= MAX_ALERTS_PER_HOUR) {
      console.log(
        `[iris/feedback-alert] throttled (${rateRow?.cnt ?? 0} alerts in past hour) for user ${params.user_id}`,
      )
      return
    }

    // Crash dedup: skip if the same crash_error was alerted within the window
    if (params.source === 'crash' && params.crash_error) {
      const dedupSince = now - CRASH_DEDUP_WINDOW_SEC
      const dupRow = await env.DB
        .prepare(
          `SELECT COUNT(*) AS cnt FROM feedback
             WHERE user_id = ? AND crash_error = ? AND created_at > ? AND alert_sent_at IS NOT NULL`,
        )
        .bind(params.user_id, params.crash_error, dedupSince)
        .first<{ cnt: number }>()

      if ((dupRow?.cnt ?? 0) > 0) {
        console.log(
          `[iris/feedback-alert] crash dedup: same error seen within ${CRASH_DEDUP_WINDOW_SEC}s for user ${params.user_id}`,
        )
        return
      }
    }

    // Build alert row
    const alertRow: FeedbackAlertRow = {
      id: params.id,
      kind: params.kind,
      summary: params.summary,
      user_quote: params.user_quote,
      user_id: params.user_id,
      user_email: params.user_email,
      conversation_id: params.conversation_id,
      created_at: params.created_at,
      source: params.source,
      site_version: params.site_version,
      crash_error: params.crash_error,
      crash_route: params.crash_route,
    }

    const svc = new EmailService(new MandrillTransport(env.MANDRILL_API_KEY))
    const result = await svc.sendFeedbackAlert(adminEmail, alertRow)
    console.log(`[iris/feedback-alert] sent; id=${result.id} status=${result.status} feedback_id=${params.id}`)

    // Mark this row as alerted
    await env.DB
      .prepare('UPDATE feedback SET alert_sent_at = ? WHERE id = ?')
      .bind(now, params.id)
      .run()
  } catch (err) {
    // Alert failures must never surface to the user or cause the insert to roll back.
    console.error('[iris/feedback-alert] send failed:', err instanceof Error ? err.message : String(err))
  }
}
