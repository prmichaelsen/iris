/**
 * Provider error classification and user-friendly messaging for iris.
 *
 * ElevenLabs TTS/STT and Anthropic can fail in two ways:
 *   billing   — quota exhausted, invalid key, payment required. Persistent
 *               until the originator takes action (top up, rotate key).
 *   temporary — rate limit, server overload, transient network issue.
 *               Usually resolves on retry.
 *
 * All user-visible messages are bilingual (EN / DE) because the app is
 * bilingual and an error can occur before we know the user's display language.
 */

export const SUPPORT_EMAIL = 'support@askiris.site'

/** Thrown by streamTTS / transcribe when a provider returns an error. */
export class IrisProviderError extends Error {
  constructor(
    public readonly kind: 'billing' | 'temporary',
    public readonly source: 'tts' | 'stt' | 'ai',
    rawMessage: string,
  ) {
    super(rawMessage)
    this.name = 'IrisProviderError'
  }
}

/**
 * Classify an ElevenLabs HTTP status + response body.
 * Returns 'billing' for quota / auth failures, 'temporary' for everything else.
 */
export function classifyElevenLabsStatus(
  status: number,
  body: string,
): 'billing' | 'temporary' {
  // 401 = invalid key, 402 = payment required
  if (status === 401 || status === 402) return 'billing'
  const lower = body.toLowerCase()
  if (
    lower.includes('quota_exceeded') ||
    lower.includes('insufficient_credits') ||
    lower.includes('max_character_limit_exceeded') ||
    lower.includes('monthly_character_limit_exceeded') ||
    lower.includes('free tier') ||
    lower.includes('upgrade your plan') ||
    lower.includes('paid_plan_required') ||
    lower.includes('payment_required') ||
    lower.includes('free users cannot')
  ) {
    return 'billing'
  }
  return 'temporary'
}

/**
 * Classify an Anthropic SDK error (or any Error thrown from the stream) as
 * billing or temporary.  The SDK attaches a `.status` property on HTTP errors.
 */
export function classifyAnthropicError(err: unknown): 'billing' | 'temporary' {
  if (err != null && typeof err === 'object') {
    const status = (err as Record<string, unknown>).status
    if (status === 401 || status === 402 || status === 403) return 'billing'
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase()
    if (
      msg.includes('credit') ||
      msg.includes('billing') ||
      msg.includes('payment') ||
      msg.includes('insufficient') ||
      msg.includes('authentication') ||
      msg.includes('invalid x-api-key') ||
      msg.includes('invalid api key') ||
      msg.includes('permission denied')
    ) {
      return 'billing'
    }
  }
  return 'temporary'
}

/**
 * Return a plain bilingual (EN then DE, separated by a blank line) message
 * appropriate for showing to the end user. Never includes raw HTTP status
 * codes, JSON bodies, or internal error strings.
 */
export function friendlyMessage(
  kind: 'billing' | 'temporary',
  source: 'tts' | 'stt' | 'ai',
): string {
  // TTS-only failure: text reply was already streamed; just note audio is out.
  if (source === 'tts') {
    if (kind === 'billing') {
      return (
        `Audio is unavailable right now due to a billing issue on our side. ` +
        `Iris's reply is shown above. ` +
        `Please contact support at ${SUPPORT_EMAIL} and we'll sort it out.\n\n` +
        `Das Audio ist derzeit nicht verfügbar (Abrechnungsproblem auf unserer Seite). ` +
        `Iris' Antwort steht oben. ` +
        `Bitte kontaktiere den Support unter ${SUPPORT_EMAIL}.`
      )
    }
    return (
      `Audio is temporarily unavailable. Iris's reply is shown above. ` +
      `Please try again in a moment.\n\n` +
      `Das Audio ist vorübergehend nicht verfügbar. ` +
      `Iris' Antwort steht oben. ` +
      `Bitte versuche es gleich noch einmal.`
    )
  }

  // Full-turn failure (STT couldn't hear, AI couldn't respond).
  if (kind === 'billing') {
    return (
      `Iris can't respond right now because of a problem on our side. ` +
      `Please contact support at ${SUPPORT_EMAIL} and we'll sort it out.\n\n` +
      `Iris kann gerade nicht antworten, weil ein Problem auf unserer Seite vorliegt. ` +
      `Bitte kontaktiere den Support unter ${SUPPORT_EMAIL} — wir kümmern uns darum.`
    )
  }
  return (
    `Iris had trouble responding. Please try again in a moment.\n\n` +
    `Iris hatte Probleme beim Antworten. ` +
    `Bitte versuche es gleich noch einmal.`
  )
}
