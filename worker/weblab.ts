/**
 * Weblab v2 — feature gate evaluation.
 *
 * Evaluation order (first match wins):
 *   1. Kill switch   → treatment null  (feature disabled)
 *   2. Email override (weblab_email_overrides) → pinned treatment
 *   3. Default       → feature.default_treatment
 *
 * Ramp and entity grants are present in the schema but not evaluated
 * yet — wired in when rollout tooling is ready.
 *
 * Usage:
 *   const weblab = new Weblab(env.DB)
 *   const t = await weblab.evaluate('iris-barge-in', { email: user.email })
 *   if (t === 'T1') { ... }
 */

export type Treatment = string | null

export interface EvaluateOptions {
  /** Authenticated user's email, for email-override lookup. */
  email?: string | null
}

export interface EvaluateResult {
  treatment: Treatment
  /** Which evaluation path determined the result. */
  source: 'kill_switch' | 'email_override' | 'default' | 'fail_safe' | 'unknown_feature'
}

export class Weblab {
  constructor(private readonly db: D1Database) {}

  /**
   * Evaluate a feature gate for the given context.
   * Returns null treatment when the kill switch is on.
   * Returns 'control' (the fail_mode default) on unexpected errors
   * when fail_mode = 'closed'.
   */
  async evaluate(featureKey: string, opts: EvaluateOptions = {}): Promise<EvaluateResult> {
    try {
      const feature = await this.db
        .prepare(
          `SELECT kill_switch, fail_mode, default_treatment
           FROM weblab_features WHERE feature_key = ?`,
        )
        .bind(featureKey)
        .first<{ kill_switch: number; fail_mode: string; default_treatment: string }>()

      // Unknown feature — log and return null
      if (!feature) {
        console.warn(`[weblab] unknown feature: ${featureKey}`)
        return { treatment: null, source: 'unknown_feature' }
      }

      // 1. Kill switch
      if (feature.kill_switch === 1) {
        return { treatment: null, source: 'kill_switch' }
      }

      // 2. Email override
      if (opts.email) {
        const override = await this.db
          .prepare(
            `SELECT treatment FROM weblab_email_overrides
             WHERE feature_key = ? AND email = ? AND revoked_at IS NULL`,
          )
          .bind(featureKey, opts.email.toLowerCase())
          .first<{ treatment: string }>()
        if (override) {
          return { treatment: override.treatment, source: 'email_override' }
        }
      }

      // 3. Default treatment
      return { treatment: feature.default_treatment, source: 'default' }

    } catch (err) {
      console.error(`[weblab] evaluate error for ${featureKey}:`, err)
      // fail_safe: return 'control' (the conservative safe value)
      return { treatment: 'control', source: 'fail_safe' }
    }
  }
}
