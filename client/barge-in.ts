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
 * Returns true only when the iris-settings feature is in treatment T1.
 * Settings page (speaking speed, TTS preview) is gated here because the
 * TTS preview is currently broken; the flag lets us hide it for all users
 * until fixed and re-enable per user via email_override.
 */
export function isSettingsEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-settings']?.treatment === 'T1'
}

/**
 * Returns true only when the iris-pronunciation-check feature is in
 * treatment T1 — meaning the user has the explicit pronunciation
 * assessment widget (Azure Speech PA).
 */
export function isPronunciationCheckEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-pronunciation-check']?.treatment === 'T1'
}
