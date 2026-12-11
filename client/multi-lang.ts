import type { FeatureBundle } from './barge-in'

/** Default German language metadata used when multi-language is off. */
export const GERMAN: { code: string; name: string; english: string } = {
  code: 'deu',
  name: 'Deutsch',
  english: 'German',
}

/**
 * Returns true when the iris-multi-language feature is in treatment T1.
 * Defaults to false (German-only) when the bundle is absent or the key
 * is not present — conservative safe default.
 */
export function isMultiLanguageEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-multi-language']?.treatment === 'T1'
}
