/// <reference types="@cloudflare/workers-types" />
/**
 * GET /api/help — Help page entries, filtered by weblab treatment.
 *
 * Returns all help_entries where the weblab_key is null (everyone) or the
 * user's evaluateFeature result for that key returns a non-null treatment.
 * Filtering is server-side only; clients never see gated entries they
 * cannot access.
 *
 * Response:
 *   { entries: HelpEntry[] }  — sorted by sort_order ASC
 *
 * Auth: requires a valid session cookie. 401 when not authenticated.
 */

import { getCurrentUser } from './auth'
import { evaluateFeature } from './weblab'
import type { Env } from './tools/shared'

export interface HelpEntry {
  slug: string
  category: string
  title: string
  description: string
  body: string
  keywords: string | null
  sort_order: number
  action_type: 'none' | 'open' | 'start'
  action_label: string | null
  action_target: string | null
  weblab_key: string | null
}

interface DbHelpEntry extends HelpEntry {
  id: number
}

export async function handleHelp(
  request: Request,
  env: Env,
): Promise<Response> {
  const auth = await getCurrentUser(env.DB, request)
  if (!auth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const { user } = auth

  // Fetch all entries ordered by sort_order
  const { results } = await env.DB
    .prepare(
      `SELECT id, slug, category, title, description, body, keywords,
              sort_order, action_type, action_label, action_target, weblab_key
       FROM help_entries
       ORDER BY sort_order ASC`,
    )
    .all<DbHelpEntry>()

  const rows = results ?? []

  // Collect unique weblab keys that need evaluation
  const keysNeeded = [...new Set(
    rows
      .map((r) => r.weblab_key)
      .filter((k): k is string => k !== null),
  )]

  // Evaluate each key once
  const treatmentMap: Record<string, string | null> = {}
  for (const featureKey of keysNeeded) {
    const result = await evaluateFeature(env.DB, featureKey, {
      userId: user.id,
      email: user.email,
    })
    treatmentMap[featureKey] = result.treatment
  }

  // Filter: include entry when weblab_key is null or treatment is non-null
  const entries: HelpEntry[] = rows
    .filter((r) =>
      r.weblab_key === null || treatmentMap[r.weblab_key] !== null,
    )
    .map(({ id: _id, ...rest }) => rest)

  return new Response(JSON.stringify({ entries }), {
    headers: { 'Content-Type': 'application/json' },
  })
}
