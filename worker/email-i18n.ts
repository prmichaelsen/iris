/**
 * Email i18n: per-locale string catalogs and a lookup helper.
 *
 * Catalog keys use dot-separated namespaces, e.g. `email.reset.subject`.
 * Values contain {placeholder} markers that the t() helper substitutes.
 *
 * Missing keys fall back to English and emit a console warning.
 * The catalog format is designed so the client UI can reuse the same
 * catalogs for in-app strings once it needs i18n.
 */

export type Locale = 'en' | 'de'
export const SUPPORTED_LOCALES: Locale[] = ['en', 'de']

export function normalizeLocale(raw: string | null | undefined): Locale {
  if (!raw) return 'en'
  const prefix = raw.split('-')[0].toLowerCase()
  if ((SUPPORTED_LOCALES as string[]).includes(prefix)) return prefix as Locale
  return 'en'
}

/** Catalog type: flat map of key → template string with {placeholder} markers. */
export type Catalog = Record<string, string>

/** Look up a string key in the given locale, with English fallback. */
export function t(
  locale: Locale,
  key: string,
  vars?: Record<string, string>,
): string {
  const catalog = CATALOGS[locale] ?? CATALOGS.en
  let value = catalog[key]
  if (value === undefined) {
    // Fall back to English
    value = CATALOGS.en[key]
    if (value === undefined) {
      console.warn(`[iris/i18n] missing key: ${key}`)
      return key
    }
    if (locale !== 'en') {
      console.warn(`[iris/i18n] key "${key}" missing in locale "${locale}", using en fallback`)
    }
  }
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      value = value.replaceAll(`{${k}}`, v)
    }
  }
  return value
}

// ---------------------------------------------------------------------------
// English catalog
// ---------------------------------------------------------------------------
const EN: Catalog = {
  // --- Layout ---
  'email.layout.footer': 'You received this email from Iris. If you have questions, contact support@askiris.site.',
  'email.layout.unsubscribe_note': 'This is a transactional email sent because you have an Iris account.',

  // --- Password reset ---
  'email.reset.subject': 'Reset your Iris password',
  'email.reset.heading': 'Reset your password',
  'email.reset.body': 'We received a request to reset the password for your Iris account ({email}). Click the button below to choose a new password. This link expires in 1 hour.',
  'email.reset.cta': 'Reset password',
  'email.reset.ignore': 'If you did not request a password reset, you can ignore this email. Your account is safe.',
  'email.reset.link_fallback': 'Or copy and paste this link into your browser:',

  // --- Provider low-balance alert (admin only, en-only) ---
  'email.alert.provider.subject': 'Action needed: {provider} for {site}',
  'email.alert.provider.heading': 'Provider alert: {provider}',
  'email.alert.provider.body': '{provider} used by {site} needs attention.',
  'email.alert.provider.detail_label': 'Detail',
  'email.alert.provider.affected_label': 'Affected',
  'email.alert.provider.cta': 'Go to {provider} billing',
  'email.alert.provider.note': 'This alert repeats daily until resolved.',

  // --- Secret expiry alert (admin only, en-only) ---
  'email.alert.secret.subject': 'Action needed: {secret_name} for {site} — {days_msg}',
  'email.alert.secret.heading': 'Secret expiry: {secret_name}',
  'email.alert.secret.body': 'The secret {secret_name} used by {site} {days_msg} ({expires_date}).',
  'email.alert.secret.action_label': 'Next steps',
  'email.alert.secret.note': 'This alert repeats daily until the secret is rotated.',

  // --- Sign-up confirmation ---
  'email.confirm.subject': 'Confirm your Iris email address',
  'email.confirm.heading': 'Confirm your email',
  'email.confirm.body': 'Thanks for signing up for Iris! Click the button below to confirm your email address ({email}) and activate your account.',
  'email.confirm.cta': 'Confirm email',
  'email.confirm.ignore': 'If you did not sign up for Iris, you can ignore this email.',
  'email.confirm.link_fallback': 'Or copy and paste this link into your browser:',
}

// ---------------------------------------------------------------------------
// German catalog
// ---------------------------------------------------------------------------
const DE: Catalog = {
  // --- Layout ---
  'email.layout.footer': 'Diese E-Mail wurde von Iris gesendet. Bei Fragen wende dich an support@askiris.site.',
  'email.layout.unsubscribe_note': 'Dies ist eine Transaktions-E-Mail, die gesendet wurde, weil du ein Iris-Konto hast.',

  // --- Password reset ---
  'email.reset.subject': 'Dein Iris-Passwort zurücksetzen',
  'email.reset.heading': 'Passwort zurücksetzen',
  'email.reset.body': 'Wir haben eine Anfrage erhalten, das Passwort deines Iris-Kontos ({email}) zurückzusetzen. Klicke auf den Button unten, um ein neues Passwort zu wählen. Dieser Link läuft in 1 Stunde ab.',
  'email.reset.cta': 'Passwort zurücksetzen',
  'email.reset.ignore': 'Wenn du keine Passwortzurücksetzung angefordert hast, kannst du diese E-Mail ignorieren. Dein Konto ist sicher.',
  'email.reset.link_fallback': 'Oder kopiere diesen Link in deinen Browser:',

  // --- Sign-up confirmation ---
  'email.confirm.subject': 'Bestätige deine Iris-E-Mail-Adresse',
  'email.confirm.heading': 'E-Mail bestätigen',
  'email.confirm.body': 'Danke, dass du dich bei Iris angemeldet hast! Klicke auf den Button unten, um deine E-Mail-Adresse ({email}) zu bestätigen und dein Konto zu aktivieren.',
  'email.confirm.cta': 'E-Mail bestätigen',
  'email.confirm.ignore': 'Wenn du dich nicht bei Iris angemeldet hast, kannst du diese E-Mail ignorieren.',
  'email.confirm.link_fallback': 'Oder kopiere diesen Link in deinen Browser:',
}

export const CATALOGS: Record<Locale, Catalog> = { en: EN, de: DE }
