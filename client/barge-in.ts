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
