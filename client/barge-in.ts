/** Feature bundle shape returned by GET /api/auth/me and built by buildClientBundle. */
export type FeatureBundle = Record<string, { treatment: string | null; enrolled: boolean }>

/**
 * Returns true only when the iris-barge-in experiment is in treatment T1.
 * Defaults to control (false) when the bundle is absent, the fetch failed,
 * or the feature key is not present.
 */
export function isBargeinEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-barge-in']?.treatment === 'T1'
}

/**
 * Returns true only when the given weblab feature is in treatment T1.
 * Used by SettingsGate so each Settings section can be gated by its own
 * weblab key. Absent bundle or key means off.
 */
export function isFeatureOn(features: FeatureBundle | undefined, key: string): boolean {
  return features?.[key]?.treatment === 'T1'
}

/** Weblab that gates the Settings "Play sample" voice preview. */
export const SPEAKING_SPEED_FEATURE = 'iris-speaking-speed'

/**
 * Returns true only when the iris-pronunciation-check feature is in
 * treatment T1 — meaning the user has the explicit pronunciation
 * assessment widget (Azure Speech PA).
 */
export function isPronunciationCheckEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-pronunciation-check']?.treatment === 'T1'
}
