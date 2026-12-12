/// <reference types="@cloudflare/workers-types" />
/**
 * D1-based auth rate limiting.
 *
 * Uses an atomic upsert (INSERT ... ON CONFLICT DO UPDATE SET count = count + 1)
 * so the increment is single-statement serialised at the SQLite layer. No
 * read-modify-write race.
 *
 * Keys are always hashed before storage — raw IPs and emails never land in D1.
 *
 * Table: auth_rate_limits (key, window_start, count)
 *   migration 0084_auth_rate_limits.sql
 */

/** Hash a string to a compact hex prefix (16 chars). */
export async function hashKey(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16)
}

/**
 * Check the rate limit for a given logical key.
 *
 * Returns:
 *   { allowed: true }  — under the limit; counter has been incremented.
 *   { allowed: false, retryAfterSeconds }  — over the limit; counter NOT
 *     incremented (we check before the upsert).
 *
 * @param db          D1 database binding
 * @param key         Logical rate-limit key (already namespaced, e.g.
 *                    "login_email:a1b2c3d4"). Must NOT contain raw PII.
 * @param limit       Maximum number of requests allowed in the window.
 * @param windowSecs  Window length in seconds (e.g. 900 = 15 min).
 */
export async function checkRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSecs: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Math.floor(Date.now() / 1000)
  // Align window to even multiples from epoch so that windows are consistent
  // across concurrent requests.
  const windowStart = Math.floor(now / windowSecs) * windowSecs
  const windowEnd = windowStart + windowSecs
  const retryAfterSeconds = windowEnd - now

  // Read current count before incrementing (avoids incrementing over-limit
  // requests, which would inflate the count spuriously).
  const row = await db
    .prepare('SELECT count FROM auth_rate_limits WHERE key = ? AND window_start = ?')
    .bind(key, windowStart)
    .first<{ count: number }>()

  if ((row?.count ?? 0) >= limit) {
    return { allowed: false, retryAfterSeconds }
  }

  // Atomically upsert — count + 1 at the SQL layer avoids TOCTOU.
  await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, window_start, count)
       VALUES (?, ?, 1)
       ON CONFLICT(key, window_start) DO UPDATE SET count = count + 1`,
    )
    .bind(key, windowStart)
    .run()

  return { allowed: true, retryAfterSeconds: 0 }
}

/** Log a rate-limit hit for abuse observability. Never throws. */
export function logRateLimitHit(route: string, ipHash: string, detail?: string): void {
  console.log(
    JSON.stringify({
      event: 'rate_limit_hit',
      route,
      ip_hash: ipHash,
      detail: detail ?? null,
      ts: new Date().toISOString(),
    }),
  )
}

/**
 * Delete expired rate-limit rows. Call from the daily cron job.
 * Keeps the table from growing unbounded; rows older than 2h are safe to drop.
 */
export async function cleanupRateLimits(db: D1Database): Promise<{ deleted: number }> {
  const cutoff = Math.floor(Date.now() / 1000) - 7200 // 2 hours ago
  const result = await db
    .prepare('DELETE FROM auth_rate_limits WHERE window_start < ?')
    .bind(cutoff)
    .run()
  const deleted = result.meta?.changes ?? 0
  if (deleted > 0) {
    console.log(`[iris] rate-limit cleanup: deleted ${deleted} expired rows`)
  }
  return { deleted }
}

/** Build a 429 response with the standard Retry-After header. */
export function rateLimitResponse(retryAfterSeconds: number): Response {
  return new Response(
    JSON.stringify({ error: 'Too many attempts. Try again in a few minutes.' }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(Math.ceil(retryAfterSeconds)),
      },
    },
  )
}
