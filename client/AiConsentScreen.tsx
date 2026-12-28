/* @scry.entry
id: code.iris-ai-consent-screen~931d1d72
kind: code
status: active
weight: 0.7
tags: ["topic:iris", "iris", "topic:consent", "consent", "topic:apple", "apple", "topic:ui", "ui"]
summary: >
  The AI data-sharing disclosure screen (Apple 5.1.2(i), A3): names ElevenLabs, Anthropic, Google and Microsoft Azure as recipients of the learner's voice and typed messages, with Accept and Decline. Shown before the first mic or chat use and again when AI_CONSENT_VERSION rises. Also: consent overlay, disclosure, accept decline, ai-consent-overlay.
rationale: >
  Apple 5.1.2(i) requires clear disclosure of third-party AI sharing and explicit permission before it happens; the sign-up sentence alone did not meet it.
applies: >
  changing the iris consent disclosure, reviewing Apple 5.1.2(i) compliance, editing the consent overlay UI
seeded_questions:
  - "What does the iris AI consent screen say?"
  - "Where is the Accept Decline AI sharing screen?"
  - "apple 5.1.2 consent screen iris"
@scry.entry.end */
/**
 * A3 (Apple 5.1.2(i)): the disclosure screen shown before the first
 * microphone or typed-chat use, and again when the disclosure version
 * changes. Presentational only — IrisAppV2 owns the gate, the POST to
 * /api/consent/ai and the pending action that runs after Accept.
 *
 * Reuses the mic-gate overlay shell (fixed, below the header) and the
 * shared button set. Serif for everything said to the learner; sans
 * only for the version label (iris text style rule).
 */
import { AI_CONSENT_PROVIDERS, AI_CONSENT_VERSION } from '../shared/ai-consent'

export interface AiConsentScreenProps {
  onAccept: () => void
  onDecline: () => void
  busy: boolean
  error: string | null
}

export function AiConsentScreen({ onAccept, onDecline, busy, error }: AiConsentScreenProps) {
  return (
    <div
      className="mic-gate-overlay ai-consent-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="AI data sharing consent"
      data-testid="ai-consent-screen"
    >
      {/* Lucide shield icon, inlined path data (no emoji rule). */}
      <svg
        className="mic-gate-icon"
        width="48"
        height="48"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      </svg>
      <h1 className="mic-gate-title">Before you talk or type</h1>
      <p className="mic-gate-body ai-consent-body">
        Iris is an AI tutor. To understand you and reply, your voice and
        the messages you type are sent to these companies:
      </p>
      <ul className="ai-consent-providers">
        {AI_CONSENT_PROVIDERS.map((p) => (
          <li key={p.name}>
            <strong>{p.name}</strong> — {p.role}
          </li>
        ))}
      </ul>
      <p className="mic-gate-body ai-consent-body">
        Accept to use voice and chat. If you decline, voice and chat stay
        off, and you can still look through your progress and study lists.
      </p>
      {error && <p className="mic-gate-error" role="alert">{error}</p>}
      <button
        type="button"
        className="btn btn-md btn-primary ai-consent-accept"
        onClick={onAccept}
        disabled={busy}
        data-testid="ai-consent-accept"
      >
        {busy ? 'Saving…' : 'Accept'}
      </button>
      <button
        type="button"
        className="btn btn-md btn-ghost ai-consent-decline"
        onClick={onDecline}
        disabled={busy}
        data-testid="ai-consent-decline"
      >
        Decline
      </button>
      <span className="ai-consent-version">Disclosure version {AI_CONSENT_VERSION}</span>
    </div>
  )
}
