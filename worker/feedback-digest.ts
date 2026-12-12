/**
 * Daily feedback digest.
 *
 * Runs from the "20 2 * * *" cron trigger. Queries all feedback rows where
 * digested_at IS NULL (oldest first), sends one email to ADMIN_ALERT_EMAIL,
 * then marks the rows digested. If the send fails the rows are left
 * undigested and will be included in the next run.
 *
 * No email is sent when there are zero undigested rows.
 */

import { nowSec } from './auth'
import { EmailService, MandrillTransport, type FeedbackDigestRow } from './email'
import type { Env } from './tools/shared'

/** Run the feedback digest. Called from the scheduled() handler. */
export async function runFeedbackDigest(env: Env): Promise<void> {
  const adminEmail = env.ADMIN_ALERT_EMAIL
  if (!adminEmail) {
    console.warn('[iris/feedback-digest] ADMIN_ALERT_EMAIL not set; skipping digest')
    return
  }

  if (!env.MANDRILL_API_KEY) {
    console.warn('[iris/feedback-digest] MANDRILL_API_KEY not set; skipping digest')
    return
  }

  // Fetch all undigested rows, oldest first
  const result = await env.DB
    .prepare(
      `SELECT id, kind, summary, user_quote, user_id, conversation_id,
              created_at, source, site_version, user_agent
         FROM feedback
        WHERE digested_at IS NULL
        ORDER BY created_at ASC`,
    )
    .all<FeedbackDigestRow>()

  const rows = result.results ?? []

  if (rows.length === 0) {
    console.log('[iris/feedback-digest] no undigested rows; skipping')
    return
  }

  // Build date string for the email subject (UTC date at run time)
  const now = new Date(nowSec() * 1000)
  const date = now.toISOString().slice(0, 10)  // YYYY-MM-DD

  const svc = new EmailService(new MandrillTransport(env.MANDRILL_API_KEY))

  // Send the digest. If this throws, the rows remain undigested.
  let sendResult: { id: string; status: string }
  try {
    sendResult = await svc.sendFeedbackDigest(adminEmail, date, rows)
    console.log(`[iris/feedback-digest] send accepted; mandrill_id=${sendResult.id} status=${sendResult.status}`)
  } catch (err) {
    console.error('[iris/feedback-digest] send failed:', err instanceof Error ? err.message : String(err))
    throw err  // let rows remain undigested; re-throw so cron error is logged
  }

  // Mark rows digested only after a successful send
  const digestedAt = nowSec()
  const ids = rows.map((r) => r.id)

  // D1 does not support array binding; batch individual updates
  const stmts = ids.map((id) =>
    env.DB
      .prepare('UPDATE feedback SET digested_at = ? WHERE id = ?')
      .bind(digestedAt, id),
  )
  await env.DB.batch(stmts)

  console.log(`[iris/feedback-digest] digest sent; marked ${ids.length} row(s) digested`)
}
