/**
 * Cron job registry.
 *
 * Maps each daily cron trigger string to exactly one job. Each job is wrapped
 * in its own try/catch inside dispatchCronJob so a failing job cannot affect
 * others on separate triggers.
 *
 * The 15-min weblab job is NOT in this map — it runs on every trigger before
 * the per-cron dispatch (see worker/index.ts scheduled()).
 *
 * Trigger schedule (wrangler.toml [triggers] crons):
 *   every-15-min  — weblab rollout (not in this map)
 *   "0 2 * * *"   — credit refunds
 *   "10 2 * * *"  — provider alerts
 *   "20 2 * * *"  — feedback digest
 *   "0 3 * * *"   — content validator seeder (03:00 UTC daily)
 */

import { runExpiredCreditRefunds } from './billing'
import { runProviderAlerts } from './provider-checks'
import { runFeedbackDigest } from './feedback-digest'
import { runValidatorSeeder } from './content-validator'
import { cleanupRateLimits } from './rate-limit'
import type { Env } from './tools/shared'

export type CronJob = (env: Env) => Promise<unknown>

export const CRON_JOBS: Record<string, CronJob> = {
  '0 2 * * *':  async (e) => { await runExpiredCreditRefunds(e); await cleanupRateLimits(e.DB) },
  '10 2 * * *': (e) => runProviderAlerts(e),
  '20 2 * * *': (e) => runFeedbackDigest(e),
  '0 3 * * *':  (e) => runValidatorSeeder(e),
}

/**
 * Dispatch the job for a given cron string. No-op if no job is registered.
 * Errors are caught and logged; they never propagate to the caller.
 */
export async function dispatchCronJob(cron: string, env: Env): Promise<void> {
  const job = CRON_JOBS[cron]
  if (!job) return
  await job(env).catch((e) =>
    console.warn(`[iris] cron ${cron} failed:`, e),
  )
}
