/**
 * EmailService — a thin send layer over swappable transports.
 *
 * Usage:
 *   const svc = new EmailService(new MandrillTransport(apiKey))
 *   await svc.sendEmail({ to, template: 'reset-password', locale, data: { resetLink } })
 *
 * Template keys:
 *   'reset-password'      — vars: { email, resetLink }
 *   'signup-confirmation' — vars: { email, confirmLink }
 *
 * Transport interface: any object that implements EmailTransport.
 * MandrillTransport: sends via Mandrill's /messages/send API.
 * TestTransport: accumulates messages in memory (for tests).
 */

import { type Locale } from './email-i18n'
import {
  renderResetPassword,
  renderSignupConfirmation,
  renderProviderLowBalance,
  renderSecretExpiry,
  renderFeedbackDigest,
  renderFeedbackAlert,
  type RenderedEmail,
  type FeedbackDigestRow,
  type FeedbackAlertRow,
} from './email-templates'

// ---------------------------------------------------------------------------
// Transport interface
// ---------------------------------------------------------------------------

export interface OutboundMessage {
  to: string
  fromEmail: string
  fromName: string
  subject: string
  html: string
  text: string
}

export interface SendResult {
  id: string
  status: string
}

export interface EmailTransport {
  send(msg: OutboundMessage): Promise<SendResult>
}

// ---------------------------------------------------------------------------
// Mandrill transport
// ---------------------------------------------------------------------------

const MANDRILL_SEND_URL = 'https://mandrillapp.com/api/1.0/messages/send'

export class MandrillTransport implements EmailTransport {
  constructor(private readonly apiKey: string) {}

  async send(msg: OutboundMessage): Promise<SendResult> {
    const payload = {
      key: this.apiKey,
      message: {
        html: msg.html,
        text: msg.text,
        subject: msg.subject,
        from_email: msg.fromEmail,
        from_name: msg.fromName,
        to: [{ email: msg.to, type: 'to' }],
        track_opens: false,
        track_clicks: false,
      },
    }

    const resp = await fetch(MANDRILL_SEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    if (!resp.ok) {
      const body = await resp.text()
      throw new Error(`Mandrill HTTP ${resp.status}: ${body}`)
    }

    const results = await resp.json() as Array<{ _id: string; status: string; email: string }>
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error('Mandrill returned no results')
    }

    const first = results[0]
    if (first.status === 'rejected' || first.status === 'invalid') {
      throw new Error(`Mandrill rejected send: ${first.status} to ${first.email}`)
    }

    return { id: first._id ?? '', status: first.status }
  }
}

// ---------------------------------------------------------------------------
// Test transport (accumulates sent messages for test assertions)
// ---------------------------------------------------------------------------

export interface CapturedMessage {
  to: string
  subject: string
  html: string
  text: string
  template: string
  locale: Locale
}

export class TestTransport implements EmailTransport {
  public readonly sent: CapturedMessage[] = []
  private _lastResult: SendResult = { id: 'test-id', status: 'sent' }

  /** Override the result returned on the next send (for error testing). */
  setNextResult(result: SendResult) {
    this._lastResult = result
  }

  // Store the extra fields by the last send's template/locale — set before send call.
  _pendingMeta: { template: string; locale: Locale } = { template: '', locale: 'en' }

  async send(msg: OutboundMessage): Promise<SendResult> {
    this.sent.push({
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      template: this._pendingMeta.template,
      locale: this._pendingMeta.locale,
    })
    return this._lastResult
  }
}

// ---------------------------------------------------------------------------
// EmailService
// ---------------------------------------------------------------------------

export type EmailTemplate = 'reset-password' | 'signup-confirmation' | 'provider-low-balance' | 'secret-expiry' | 'feedback-digest'

export interface EmailRequest {
  to: string
  template: EmailTemplate
  locale: Locale
  data: Record<string, string>
}

// Sends from askiris.site until Mandrill verifies askiris.chat as a sending
// domain (DNS published 2026-12-16; verification pending). Replies to either
// support@ address forward to the same inbox.
const FROM_EMAIL = 'support@askiris.site'
const FROM_NAME = 'Iris'

export class EmailService {
  constructor(private readonly transport: EmailTransport) {}

  async sendEmail(req: EmailRequest): Promise<SendResult> {
    const rendered = this.render(req)

    if (this.transport instanceof TestTransport) {
      this.transport._pendingMeta = { template: req.template, locale: req.locale }
    }

    const msg: OutboundMessage = {
      to: req.to,
      fromEmail: FROM_EMAIL,
      fromName: FROM_NAME,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    }

    return this.transport.send(msg)
  }

  private render(req: EmailRequest): RenderedEmail {
    switch (req.template) {
      case 'reset-password':
        return renderResetPassword(req.locale, {
          email: req.data.email ?? req.to,
          resetLink: req.data.resetLink ?? '',
        })
      case 'signup-confirmation':
        return renderSignupConfirmation(req.locale, {
          email: req.data.email ?? req.to,
          confirmLink: req.data.confirmLink ?? '',
        })
      case 'provider-low-balance':
        return renderProviderLowBalance(req.locale, {
          provider: req.data.provider ?? '',
          site: req.data.site ?? 'askiris.chat',
          detail: req.data.detail ?? '',
          affected: req.data.affected ?? '',
          action_link: req.data.action_link ?? '',
        })
      case 'secret-expiry':
        return renderSecretExpiry(req.locale, {
          secret_name: req.data.secret_name ?? '',
          site: req.data.site ?? 'askiris.chat',
          days_msg: req.data.days_msg ?? '',
          expires_date: req.data.expires_date ?? '',
          action: req.data.action ?? '',
        })
      case 'feedback-digest':
        // feedback-digest rows are structured; use sendFeedbackDigest() instead.
        throw new Error('Use sendFeedbackDigest() for feedback-digest template')
      default: {
        // TypeScript exhaustiveness check
        const _exhaustive: never = req.template
        throw new Error(`Unknown email template: ${String(_exhaustive)}`)
      }
    }
  }

  /** Send the daily feedback digest. Use this instead of sendEmail() for
   *  feedback-digest because the rows are structured, not string fields. */
  async sendFeedbackDigest(to: string, date: string, rows: FeedbackDigestRow[]): Promise<SendResult> {
    const rendered = renderFeedbackDigest(date, rows)

    if (this.transport instanceof TestTransport) {
      this.transport._pendingMeta = { template: 'feedback-digest', locale: 'en' }
    }

    return this.transport.send({
      to,
      fromEmail: FROM_EMAIL,
      fromName: FROM_NAME,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    })
  }

  /** Sent once, to the address the deleted account had. */
  async sendAccountDeleted(to: string, locale: Locale): Promise<SendResult> {
    const [subject, text] = locale === 'de'
      ? ['Dein Iris-Konto wurde gelöscht',
         'Dein Iris-Konto und deine Daten wurden gelöscht. Abrechnungsdaten bewahren wir für die Buchhaltung auf. Warst du das nicht, schreib an support@askiris.site.']
      : ['Your Iris account has been deleted',
         'Your Iris account and its data have been deleted. Billing records are kept for accounting. If this was not you, write to support@askiris.site.']
    return this.transport.send({
      to, fromEmail: FROM_EMAIL, fromName: FROM_NAME, subject, text,
      html: `<p style="font-family: Georgia, serif; font-size: 16px; line-height: 1.5">${text}</p>`,
    })
  }

  /** A short plain-text notice to the admin, from the verified reflecttech.ai sender. */
  async sendAdminNotice(to: string, subject: string, text: string): Promise<SendResult> {
    return this.transport.send({
      to,
      fromEmail: 'noreply@reflecttech.ai',
      fromName: 'Iris Alerts',
      subject,
      html: `<p>${text}</p>`,
      text,
    })
  }

  /** Send a single-row instant feedback alert.
   *
   * Uses noreply@reflecttech.ai as the sender (reflecttech.ai is a Mandrill-verified
   * signing domain) to ensure delivery until askiris.chat ownership verification
   * is completed in the Mandrill dashboard. */
  async sendFeedbackAlert(to: string, row: FeedbackAlertRow): Promise<SendResult> {
    const rendered = renderFeedbackAlert(row)

    if (this.transport instanceof TestTransport) {
      this.transport._pendingMeta = { template: 'feedback-alert', locale: 'en' }
    }

    return this.transport.send({
      to,
      fromEmail: 'noreply@reflecttech.ai',
      fromName: 'Iris Alerts',
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    })
  }
}

export type { FeedbackDigestRow }
export type { FeedbackAlertRow }

/** Build an EmailService from env, or null if MANDRILL_API_KEY is unset. */
export function emailServiceFromEnv(env: { MANDRILL_API_KEY?: string }): EmailService | null {
  if (!env.MANDRILL_API_KEY) return null
  return new EmailService(new MandrillTransport(env.MANDRILL_API_KEY))
}
