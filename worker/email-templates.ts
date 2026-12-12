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
// Feedback alert — single row, instant send (admin-only, en-only)
// ---------------------------------------------------------------------------

export interface FeedbackAlertRow {
  id: string
  kind: string
  summary: string | null
  user_quote: string | null
  user_id: string
  user_email?: string | null
  conversation_id: string | null
  created_at: number      // unix epoch seconds
  source: string
  site_version?: string | null
  crash_error?: string | null
  crash_route?: string | null
}

export function renderFeedbackAlert(row: FeedbackAlertRow): RenderedEmail {
  const ts = new Date(row.created_at * 1000).toISOString()
  const sourceLabel = row.source === 'crash' ? 'crash report' : row.source
  const subject = `iris ${row.kind}: ${(row.summary ?? row.crash_error ?? '(no text)').slice(0, 60)}`

  const metaLines: string[] = [
    `kind: ${escHtml(row.kind)}`,
    `source: ${escHtml(sourceLabel)}`,
    `user: ${escHtml(row.user_id)}${row.user_email ? ` &lt;${escHtml(row.user_email)}&gt;` : ''}`,
    `time: ${escHtml(ts)}`,
  ]
  if (row.conversation_id) metaLines.push(`conversation: ${escHtml(row.conversation_id)}`)
  if (row.site_version) metaLines.push(`version: ${escHtml(row.site_version)}`)
  if (row.crash_route) metaLines.push(`route: ${escHtml(row.crash_route)}`)

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:18px;font-weight:normal;">iris feedback</h1>
    <p style="margin:0 0 12px;font-size:13px;color:#9a9088;line-height:1.6;">${metaLines.join(' &bull; ')}</p>
    ${row.summary ? `<p style="margin:0 0 8px;font-weight:600;">${escHtml(row.summary)}</p>` : ''}
    ${row.user_quote ? `<p style="margin:0 0 8px;font-style:italic;">"${escHtml(row.user_quote)}"</p>` : ''}
    ${row.crash_error ? `<p style="margin:0;font-size:13px;font-family:monospace;color:#c0392b;word-break:break-all;">${escHtml(row.crash_error)}</p>` : ''}`

  const html = layout(subject, bodyHtml, '')

  const textLines: string[] = [
    `iris feedback`,
    `kind: ${row.kind} | source: ${sourceLabel} | user: ${row.user_id}${row.user_email ? ` <${row.user_email}>` : ''}`,
    `time: ${ts}`,
  ]
  if (row.conversation_id) textLines.push(`conversation: ${row.conversation_id}`)
  if (row.site_version) textLines.push(`version: ${row.site_version}`)
  if (row.crash_route) textLines.push(`route: ${row.crash_route}`)
  textLines.push('')
  if (row.summary) textLines.push(row.summary)
  if (row.user_quote) textLines.push(`"${row.user_quote}"`)
  if (row.crash_error) textLines.push(`crash: ${row.crash_error}`)

  return { subject, html, text: textLines.join('\n') }
}

// ---------------------------------------------------------------------------
// Feedback digest (admin-only, en-only)
// ---------------------------------------------------------------------------

export interface FeedbackDigestRow {
  id: string
  kind: string
  summary: string
  user_quote: string
  user_id: string
  conversation_id: string | null
  created_at: number      // unix epoch seconds
  source?: string | null
  site_version?: string | null
  user_agent?: string | null
}

export function renderFeedbackDigest(
  date: string,  // YYYY-MM-DD
  rows: FeedbackDigestRow[],
): RenderedEmail {
  const n = rows.length
  const subject = `iris feedback: ${n} new (${date})`

  // Count by kind
  const kindCounts: Record<string, number> = {}
  for (const r of rows) {
    kindCounts[r.kind] = (kindCounts[r.kind] ?? 0) + 1
  }

  // Per-row HTML blocks
  const rowsHtml = rows.map((r) => {
    const ts = new Date(r.created_at * 1000).toISOString()
    const source = r.source ?? 'iris'
    const convPart = r.conversation_id
      ? ` &bull; conv ${escHtml(r.conversation_id)}`
      : ''
    const bugMeta = r.kind === 'bug' && (r.site_version || r.user_agent)
      ? `<p style="margin:4px 0;font-size:12px;color:#9a9088;word-break:break-all;">` +
        (r.site_version ? `v${escHtml(r.site_version)} &nbsp; ` : '') +
        (r.user_agent ? escHtml(r.user_agent) : '') +
        `</p>`
      : ''
    return `
      <div style="border-top:1px solid #e8e0d8;padding:16px 0 0;">
        <p style="margin:0 0 4px;font-size:13px;color:#9a9088;">
          ${escHtml(r.kind)} &bull; source: ${escHtml(source)} &bull;
          user ${escHtml(r.user_id)}${convPart} &bull; ${escHtml(ts)}
        </p>
        <p style="margin:4px 0;font-weight:600;">${escHtml(r.summary)}</p>
        <p style="margin:4px 0;font-style:italic;">"${escHtml(r.user_quote)}"</p>
        ${bugMeta}
      </div>`
  }).join('\n')

  const kindSummary = Object.entries(kindCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, c]) => `<strong>${escHtml(k)}:</strong> ${c}`)
    .join(' &nbsp;|&nbsp; ')

  const bodyHtml = `
    <h1>iris feedback digest</h1>
    <p>${n} new row${n === 1 ? '' : 's'} — ${escHtml(date)}</p>
    <p style="font-size:13px;color:#2c2822;">${kindSummary}</p>
    ${rowsHtml}`

  const html = layout(subject, bodyHtml, '')

  const countLines = Object.entries(kindCounts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, cnt]) => `  ${kind}: ${cnt}`)
    .join('\n')

  const rowsText = rows.map((r) => {
    const ts = new Date(r.created_at * 1000).toISOString()
    const lines = [
      `---`,
      `kind: ${r.kind}`,
      `source: ${r.source ?? 'iris'}`,
      `summary: ${r.summary}`,
      `quote: "${r.user_quote}"`,
      `user_id: ${r.user_id}`,
    ]
    if (r.conversation_id) lines.push(`conversation_id: ${r.conversation_id}`)
    lines.push(`created_at: ${ts}`)
    if (r.kind === 'bug') {
      if (r.site_version) lines.push(`site_version: ${r.site_version}`)
      if (r.user_agent) lines.push(`user_agent: ${r.user_agent}`)
    }
    return lines.join('\n')
  }).join('\n')

  const text = [
    `iris feedback digest`,
    `${n} new row${n === 1 ? '' : 's'} — ${date}`,
    '',
    countLines,
    '',
    rowsText,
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
