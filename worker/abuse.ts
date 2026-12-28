/**
 * Free-credit abuse controls (L5): the bot check on sign-up and sign-in and
 * the daily allowance on POST /api/tts. The welcome grant's own rules
 * (confirmed email, daily cap) live in billing.ts.
 */

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

/** POST /api/tts calls one account may make in a UTC day. */
export const TTS_DAILY_LIMIT = 100

export interface BotCheckEnv {
  TURNSTILE_SECRET?: string
  /** Lets our own scripts (deploy check, tests) sign in without the widget. */
  IRIS_AUTOMATION_SECRET?: string
}

/**
 * True when the request may proceed. A missing or rejected token is refused.
 * If Cloudflare's verify service itself cannot be reached, the request is let
 * through (the rate limits still apply) so an outage does not lock users out.
 */
export async function passesBotCheck(
  env: BotCheckEnv,
  request: Request,
  token: unknown,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!env.TURNSTILE_SECRET) return true

  const automation = request.headers.get('X-Iris-Automation')
  if (automation && env.IRIS_AUTOMATION_SECRET && await sameSecret(automation, env.IRIS_AUTOMATION_SECRET)) {
    return true
  }

  if (typeof token !== 'string' || !token || token.length > 2048) return false
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token })
  const ip = request.headers.get('CF-Connecting-IP')
  if (ip) form.set('remoteip', ip)
  try {
    const res = await fetcher(SITEVERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`siteverify ${res.status}`)
    const data = await res.json() as { success?: boolean }
    return data.success === true
  } catch (err) {
    console.error('[iris] bot check unavailable, letting the request through:', err)
    return true
  }
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all(
    [a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s)).then((d) => new Uint8Array(d))),
  )
  return x.every((byte, i) => byte === y[i])
}

/**
 * Counts one TTS call for the user and says whether it is within today's
 * allowance. One statement, so parallel calls cannot all read the same count.
 */
export async function takeTtsAllowance(db: D1Database, userId: string): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const day = 86_400
  const now = Math.floor(Date.now() / 1000)
  const windowStart = Math.floor(now / day) * day
  const row = await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .bind(`tts_user:${userId}`, windowStart)
    .first<{ count: number }>()
  return { allowed: (row?.count ?? 1) <= TTS_DAILY_LIMIT, retryAfterSeconds: windowStart + day - now }
}
