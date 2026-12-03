/**
 * Email templates.
 *
 * Each template is a pure function: receives locale + data, returns
 * { subject, html, text }. All user-facing strings go through the
 * t() i18n helper — no literal text appears in this file.
 *
 * Template engine: simple {placeholder} substitution via t(). No eval,
 * no new Function(), safe for Cloudflare Workers.
 *
 * Layout is shared: layout(title, bodyHtml) produces the outer wrapper.
 */

import { t, type Locale } from './email-i18n'

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

// ---------------------------------------------------------------------------
// Shared layout
// ---------------------------------------------------------------------------

function layout(title: string, bodyHtml: string, footerHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <title>${escHtml(title)}</title>
  <style>
    body {
      margin: 0;
      padding: 0;
      font-family: Georgia, 'Times New Roman', serif;
      background-color: #f5f0eb;
      color: #2c2822;
    }
    @media (prefers-color-scheme: dark) {
      body { background-color: #1a1714; color: #e8ddd0; }
      .card { background-color: #242018 !important; border-color: #3d3830 !important; }
      .footer-text { color: #7a7068 !important; }
      a { color: #c8a46e !important; }
      .cta-button {
        background-color: #8b6b3d !important;
        color: #f5f0eb !important;
      }
    }
    .outer { padding: 32px 16px; }
    .card {
      max-width: 560px;
      margin: 0 auto;
      background-color: #ffffff;
      border: 1px solid #ddd6cb;
      border-radius: 8px;
      padding: 32px;
    }
    .logo {
      font-size: 22px;
      font-weight: bold;
      letter-spacing: 0.05em;
      margin-bottom: 24px;
      color: #2c2822;
    }
    h1 {
      font-size: 20px;
      margin: 0 0 16px;
      font-weight: normal;
    }
    p { font-size: 15px; line-height: 1.6; margin: 0 0 16px; }
    .cta-button {
      display: inline-block;
      padding: 12px 24px;
      background-color: #3d3426;
      color: #f5f0eb;
      text-decoration: none;
      border-radius: 6px;
      font-size: 15px;
      margin: 8px 0 16px;
    }
    .link-fallback {
      font-size: 13px;
      color: #7a7068;
      word-break: break-all;
    }
    .divider { border: none; border-top: 1px solid #e8e0d8; margin: 24px 0; }
    .footer-text { font-size: 12px; color: #9a9088; line-height: 1.5; }
    a { color: #6b4e2a; }
  </style>
</head>
<body>
  <div class="outer">
    <div class="card">
      <div class="logo">Iris</div>
      ${bodyHtml}
      <hr class="divider">
      ${footerHtml}
    </div>
  </div>
</body>
</html>`
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function footer(locale: Locale): { html: string; text: string } {
  const main = t(locale, 'email.layout.footer')
  const note = t(locale, 'email.layout.unsubscribe_note')
  return {
    html: `<p class="footer-text">${escHtml(main)}</p><p class="footer-text">${escHtml(note)}</p>`,
    text: `${main}\n${note}`,
  }
}

// ---------------------------------------------------------------------------
// Password reset template
// ---------------------------------------------------------------------------

export function renderResetPassword(
  locale: Locale,
  vars: { email: string; resetLink: string },
): RenderedEmail {
  const subject = t(locale, 'email.reset.subject')
  const heading = t(locale, 'email.reset.heading')
  const body = t(locale, 'email.reset.body', { email: vars.email })
  const cta = t(locale, 'email.reset.cta')
  const ignore = t(locale, 'email.reset.ignore')
  const linkFallback = t(locale, 'email.reset.link_fallback')
  const ft = footer(locale)

  const bodyHtml = `
    <h1>${escHtml(heading)}</h1>
    <p>${escHtml(body)}</p>
    <a class="cta-button" href="${escHtml(vars.resetLink)}">${escHtml(cta)}</a>
    <p>${escHtml(ignore)}</p>
    <p class="link-fallback">${escHtml(linkFallback)}<br>
      <a href="${escHtml(vars.resetLink)}">${escHtml(vars.resetLink)}</a>
    </p>`

  const html = layout(subject, bodyHtml, ft.html)

  const text = [
    heading,
    '',
    body,
    '',
    `${cta}: ${vars.resetLink}`,
    '',
    ignore,
    '',
    '---',
    ft.text,
  ].join('\n')

  return { subject, html, text }
}

// ---------------------------------------------------------------------------
// Provider low-balance alert template (admin-only, en-only)
// ---------------------------------------------------------------------------

export function renderProviderLowBalance(
  locale: Locale,
  vars: {
    provider: string
    site: string
    detail: string
    affected: string
    action_link: string
  },
): RenderedEmail {
  const subject = t(locale, 'email.alert.provider.subject', { provider: vars.provider, site: vars.site })
  const heading = t(locale, 'email.alert.provider.heading', { provider: vars.provider })
  const body = t(locale, 'email.alert.provider.body', { provider: vars.provider, site: vars.site })
  const detailLabel = t(locale, 'email.alert.provider.detail_label')
  const affectedLabel = t(locale, 'email.alert.provider.affected_label')
  const cta = t(locale, 'email.alert.provider.cta', { provider: vars.provider })
  const note = t(locale, 'email.alert.provider.note')
  const ft = footer(locale)

  const bodyHtml = `
    <h1>${escHtml(heading)}</h1>
    <p>${escHtml(body)}</p>
    <p><strong>${escHtml(detailLabel)}:</strong> ${escHtml(vars.detail)}</p>
    <p><strong>${escHtml(affectedLabel)}:</strong> ${escHtml(vars.affected)}</p>
    <a class="cta-button" href="${escHtml(vars.action_link)}">${escHtml(cta)}</a>
    <p>${escHtml(note)}</p>`

  const html = layout(subject, bodyHtml, ft.html)

  const text = [
    heading,
    '',
    body,
    '',
    `${detailLabel}: ${vars.detail}`,
    `${affectedLabel}: ${vars.affected}`,
    '',
    `${cta}: ${vars.action_link}`,
    '',
    note,
    '',
    '---',
    ft.text,
  ].join('\n')

  return { subject, html, text }
}

// ---------------------------------------------------------------------------
// Secret expiry alert template (admin-only, en-only)
// ---------------------------------------------------------------------------

export function renderSecretExpiry(
  locale: Locale,
  vars: {
    secret_name: string
    site: string
    days_msg: string
    expires_date: string
    action: string
  },
): RenderedEmail {
  const subject = t(locale, 'email.alert.secret.subject', {
    secret_name: vars.secret_name,
    site: vars.site,
    days_msg: vars.days_msg,
  })
  const heading = t(locale, 'email.alert.secret.heading', { secret_name: vars.secret_name })
  const body = t(locale, 'email.alert.secret.body', {
    secret_name: vars.secret_name,
    site: vars.site,
    days_msg: vars.days_msg,
    expires_date: vars.expires_date,
  })
  const actionLabel = t(locale, 'email.alert.secret.action_label')
  const note = t(locale, 'email.alert.secret.note')
  const ft = footer(locale)

  const bodyHtml = `
    <h1>${escHtml(heading)}</h1>
    <p>${escHtml(body)}</p>
    <p><strong>${escHtml(actionLabel)}:</strong> ${escHtml(vars.action)}</p>
    <p>${escHtml(note)}</p>`

  const html = layout(subject, bodyHtml, ft.html)

  const text = [
    heading,
    '',
    body,
    '',
    `${actionLabel}: ${vars.action}`,
    '',
    note,
    '',
    '---',
    ft.text,
  ].join('\n')

  return { subject, html, text }
}

// ---------------------------------------------------------------------------
// Sign-up confirmation template
// ---------------------------------------------------------------------------

export function renderSignupConfirmation(
  locale: Locale,
  vars: { email: string; confirmLink: string },
): RenderedEmail {
  const subject = t(locale, 'email.confirm.subject')
  const heading = t(locale, 'email.confirm.heading')
  const body = t(locale, 'email.confirm.body', { email: vars.email })
  const cta = t(locale, 'email.confirm.cta')
  const ignore = t(locale, 'email.confirm.ignore')
  const linkFallback = t(locale, 'email.confirm.link_fallback')
  const ft = footer(locale)

  const bodyHtml = `
    <h1>${escHtml(heading)}</h1>
    <p>${escHtml(body)}</p>
    <a class="cta-button" href="${escHtml(vars.confirmLink)}">${escHtml(cta)}</a>
    <p>${escHtml(ignore)}</p>
    <p class="link-fallback">${escHtml(linkFallback)}<br>
      <a href="${escHtml(vars.confirmLink)}">${escHtml(vars.confirmLink)}</a>
    </p>`

  const html = layout(subject, bodyHtml, ft.html)

  const text = [
    heading,
    '',
    body,
    '',
    `${cta}: ${vars.confirmLink}`,
    '',
    ignore,
    '',
    '---',
    ft.text,
  ].join('\n')

  return { subject, html, text }
}
