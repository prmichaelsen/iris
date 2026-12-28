/* @scry.entry
id: code.iris-ai-consent-shared~195c6fdb
kind: code
status: active
weight: 0.7
tags: ["topic:iris", "iris", "topic:consent", "consent", "topic:apple", "apple", "topic:privacy", "privacy"]
summary: >
  The AI data-sharing consent contract shared by the iris client and
  Worker: AI_CONSENT_VERSION (bump to re-prompt every user) and the
  provider disclosure list (ElevenLabs, Anthropic, Google, Microsoft
  Azure) shown on the consent screen. Also: Apple 5.1.2(i), A3,
  ai_consent_version, consent_required, disclosure providers.
rationale: >
  Client gate, Worker endpoint and DO guard must agree on one version
  number and one provider list; a drift would let audio flow before a
  matching acceptance exists.
applies: >
  changing the AI consent disclosure, bumping the consent version,
  adding an AI provider to iris, reviewing Apple 5.1.2(i) compliance
seeded_questions:
  - "Where is the iris AI consent version defined?"
  - "Which providers does the iris consent screen name?"
  - "AI_CONSENT_VERSION apple 5.1.2"
@scry.entry.end */

/**
 * A3 (Apple 5.1.2(i)): explicit consent before voice or typed text goes
 * to a third-party AI. Bump AI_CONSENT_VERSION whenever the disclosure
 * text or the provider list materially changes; every user is then
 * asked again before their next voice or chat use.
 */
export const AI_CONSENT_VERSION = 1

/** Recipients named on the disclosure screen, in display order. */
export const AI_CONSENT_PROVIDERS: ReadonlyArray<{ name: string; role: string }> = [
  { name: 'ElevenLabs', role: 'hears your voice and speaks Iris’s replies' },
  { name: 'Anthropic', role: 'the AI that understands your messages and writes Iris’s replies' },
  { name: 'Google', role: 'an alternative voice provider, used only when its voice feature is enabled for your account' },
  { name: 'Microsoft Azure', role: 'an alternative voice provider, used only when its voice feature is enabled for your account' },
]

/** True when the stored consent version covers the current disclosure. */
export function hasAiConsent(version: number | null | undefined): boolean {
  return (version ?? 0) >= AI_CONSENT_VERSION
}
