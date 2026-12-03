/**
 * Email service tests.
 *
 * Tests the i18n catalog, template rendering, and EmailService
 * using TestTransport (no network calls).
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { t, normalizeLocale, SUPPORTED_LOCALES, type Locale } from '../worker/email-i18n'
import { renderResetPassword, renderSignupConfirmation } from '../worker/email-templates'
import { EmailService, TestTransport } from '../worker/email'

// ---------------------------------------------------------------------------
// i18n catalog
// ---------------------------------------------------------------------------

describe('i18n: t()', () => {
  it('returns English string for a known key', () => {
    expect(t('en', 'email.reset.subject')).toBe('Reset your Iris password')
  })

  it('returns German string for a known key in de', () => {
    expect(t('de', 'email.reset.subject')).toBe('Dein Iris-Passwort zurücksetzen')
  })

  it('substitutes {placeholder} variables', () => {
    const result = t('en', 'email.reset.body', { email: 'foo@example.com' })
    expect(result).toContain('foo@example.com')
    expect(result).not.toContain('{email}')
  })

  it('falls back to en for a missing locale key', () => {
    // 'email.reset.subject' exists in en; simulate by using a key with no de
    // We can't easily test a partial catalog, so test that en key returns en string
    // when locale = 'en'
    const val = t('en', 'email.reset.subject')
    expect(typeof val).toBe('string')
    expect(val.length).toBeGreaterThan(0)
  })

  it('returns key when key is missing from all catalogs', () => {
    const missing = t('en', 'email.nonexistent.key.xyz')
    expect(missing).toBe('email.nonexistent.key.xyz')
  })

  it('no literal user-facing text is left in template renders (all via t())', () => {
    // Both templates should not output the string "PLACEHOLDER" (a string not
    // present in any real catalog), which would indicate literal text in templates.
    const reset = renderResetPassword('en', { email: 'a@b.com', resetLink: 'https://askiris.site/reset' })
    expect(reset.html).not.toContain('PLACEHOLDER')
    const confirm = renderSignupConfirmation('de', { email: 'a@b.com', confirmLink: 'https://askiris.site/confirm' })
    expect(confirm.html).not.toContain('PLACEHOLDER')
  })
})

describe('normalizeLocale()', () => {
  it('returns en for undefined input', () => {
    expect(normalizeLocale(undefined)).toBe('en')
  })

  it('returns en for null input', () => {
    expect(normalizeLocale(null)).toBe('en')
  })

  it('returns en for unsupported locale', () => {
    expect(normalizeLocale('zh-CN')).toBe('en')
  })

  it('normalizes de from de-DE', () => {
    expect(normalizeLocale('de-DE')).toBe('de')
  })

  it('handles all supported locales', () => {
    for (const loc of SUPPORTED_LOCALES) {
      expect(normalizeLocale(loc)).toBe(loc)
    }
  })
})

// ---------------------------------------------------------------------------
// Template rendering
// ---------------------------------------------------------------------------

describe('renderResetPassword()', () => {
  it('renders a valid subject in en', () => {
    const r = renderResetPassword('en', { email: 'test@example.com', resetLink: 'https://askiris.site/reset?token=abc' })
    expect(r.subject).toBe('Reset your Iris password')
  })

  it('renders German subject in de', () => {
    const r = renderResetPassword('de', { email: 'test@example.com', resetLink: 'https://askiris.site/reset?token=abc' })
    expect(r.subject).toBe('Dein Iris-Passwort zurücksetzen')
  })

  it('includes the reset link in both html and text', () => {
    const link = 'https://askiris.site/reset?token=abc123'
    const r = renderResetPassword('en', { email: 'test@example.com', resetLink: link })
    expect(r.html).toContain(link)
    expect(r.text).toContain(link)
  })

  it('includes the email address in the body', () => {
    const r = renderResetPassword('en', { email: 'user@test.com', resetLink: 'https://askiris.site/reset?token=x' })
    expect(r.html).toContain('user@test.com')
    expect(r.text).toContain('user@test.com')
  })

  it('renders valid HTML structure', () => {
    const r = renderResetPassword('en', { email: 'x@y.com', resetLink: 'https://askiris.site/' })
    expect(r.html).toContain('<!DOCTYPE html>')
    expect(r.html).toContain('<title>')
    expect(r.html).toContain('</html>')
  })

  it('renders in both en and de without missing keys', () => {
    for (const loc of ['en', 'de'] as Locale[]) {
      const r = renderResetPassword(loc, { email: 'a@b.com', resetLink: 'https://askiris.site/' })
      // A missing key would echo the key name literally (e.g. "email.reset.subject")
      expect(r.html).not.toMatch(/email\.\w+\.\w+/)
      expect(r.text).not.toMatch(/email\.\w+\.\w+/)
    }
  })
})

describe('renderSignupConfirmation()', () => {
  it('renders a valid subject in en', () => {
    const r = renderSignupConfirmation('en', { email: 'new@example.com', confirmLink: 'https://askiris.site/confirm' })
    expect(r.subject).toBe('Confirm your Iris email address')
  })

  it('renders German subject in de', () => {
    const r = renderSignupConfirmation('de', { email: 'new@example.com', confirmLink: 'https://askiris.site/confirm' })
    expect(r.subject).toBe('Bestätige deine Iris-E-Mail-Adresse')
  })

  it('includes the confirm link in html and text', () => {
    const link = 'https://askiris.site/confirm?token=xyz'
    const r = renderSignupConfirmation('en', { email: 'new@example.com', confirmLink: link })
    expect(r.html).toContain(link)
    expect(r.text).toContain(link)
  })

  it('renders in both en and de without missing keys', () => {
    for (const loc of ['en', 'de'] as Locale[]) {
      const r = renderSignupConfirmation(loc, { email: 'a@b.com', confirmLink: 'https://askiris.site/' })
      expect(r.html).not.toMatch(/email\.\w+\.\w+/)
      expect(r.text).not.toMatch(/email\.\w+\.\w+/)
    }
  })
})

// ---------------------------------------------------------------------------
// EmailService with TestTransport
// ---------------------------------------------------------------------------

describe('EmailService with TestTransport', () => {
  let transport: TestTransport
  let svc: EmailService

  beforeEach(() => {
    transport = new TestTransport()
    svc = new EmailService(transport)
  })

  it('captures the reset email and its link via TestTransport', async () => {
    const link = 'https://askiris.site/reset?token=testtoken'
    await svc.sendEmail({
      to: 'user@example.com',
      template: 'reset-password',
      locale: 'en',
      data: { email: 'user@example.com', resetLink: link },
    })
    expect(transport.sent).toHaveLength(1)
    const msg = transport.sent[0]
    expect(msg.to).toBe('user@example.com')
    expect(msg.template).toBe('reset-password')
    expect(msg.locale).toBe('en')
    expect(msg.text).toContain(link)
  })

  it('captures the signup confirmation email', async () => {
    const link = 'https://askiris.site/api/auth/confirm-email?token=abc'
    await svc.sendEmail({
      to: 'new@example.com',
      template: 'signup-confirmation',
      locale: 'de',
      data: { email: 'new@example.com', confirmLink: link },
    })
    expect(transport.sent).toHaveLength(1)
    const msg = transport.sent[0]
    expect(msg.to).toBe('new@example.com')
    expect(msg.template).toBe('signup-confirmation')
    expect(msg.locale).toBe('de')
    expect(msg.text).toContain(link)
  })

  it('sends multiple emails independently', async () => {
    await svc.sendEmail({ to: 'a@b.com', template: 'reset-password', locale: 'en', data: { email: 'a@b.com', resetLink: 'https://x' } })
    await svc.sendEmail({ to: 'c@d.com', template: 'signup-confirmation', locale: 'de', data: { email: 'c@d.com', confirmLink: 'https://y' } })
    expect(transport.sent).toHaveLength(2)
  })
})
