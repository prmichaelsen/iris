/**
 * Tests for worker/feedback-alert.ts and the feedback-alert email template.
 *
 * Uses vitest + D1 mocks (no network). Covers:
 *   - renderFeedbackAlert: subject, HTML escaping, crash fields
 *   - maybeSendFeedbackAlert: skips when env unset, rate limit, crash dedup,
 *     sends + marks alert_sent_at on success, never throws on transport failure
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderFeedbackAlert, type FeedbackAlertRow } from '../worker/email-templates'
import type { FeedbackAlertParams } from '../worker/feedback-alert'

// ---------------------------------------------------------------------------
// Template unit tests
// ---------------------------------------------------------------------------

describe('renderFeedbackAlert()', () => {
  const baseRow: FeedbackAlertRow = {
    id: 'fb_01',
    kind: 'feature_request',
    summary: 'User wants dark mode',
    user_quote: 'Please add dark mode!',
    user_id: 'u_abc',
    user_email: 'alice@example.com',
    conversation_id: 'conv_xyz',
    created_at: 1700000000,
    source: 'iris',
  }

  it('subject includes kind and truncated summary', () => {
    const { subject } = renderFeedbackAlert(baseRow)
    expect(subject).toContain('feature_request')
    expect(subject).toContain('User wants dark mode')
  })

  it('text contains user email and id', () => {
    const { text } = renderFeedbackAlert(baseRow)
    expect(text).toContain('u_abc')
    expect(text).toContain('alice@example.com')
  })

  it('text contains summary and quote', () => {
    const { text } = renderFeedbackAlert(baseRow)
    expect(text).toContain('User wants dark mode')
    expect(text).toContain('Please add dark mode!')
  })

  it('html escapes user content', () => {
    const row: FeedbackAlertRow = {
      ...baseRow,
      summary: '<script>alert(1)</script>',
      user_quote: '"evil" & <b>bold</b>',
    }
    const { html } = renderFeedbackAlert(row)
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&amp;')
  })

  it('includes crash_error and crash_route for crash rows', () => {
    const crashRow: FeedbackAlertRow = {
      ...baseRow,
      kind: 'crash',
      source: 'crash',
      summary: null,
      user_quote: null,
      crash_error: 'TypeError: cannot read property of undefined',
      crash_route: '/quiz',
    }
    const { text, subject } = renderFeedbackAlert(crashRow)
    expect(text).toContain('TypeError: cannot read property of undefined')
    expect(text).toContain('/quiz')
    expect(subject).toContain('crash')
  })

  it('handles missing user_email gracefully', () => {
    const row: FeedbackAlertRow = { ...baseRow, user_email: null }
    const { text } = renderFeedbackAlert(row)
    expect(text).toContain('u_abc')
    // No angle bracket email wrapper when email is null
    expect(text).not.toContain('<alice@example.com>')
  })
})

// ---------------------------------------------------------------------------
// D1 mock helpers
// ---------------------------------------------------------------------------

type PreparedStmt = {
  bind: (...args: unknown[]) => PreparedStmt
  first: <T>() => Promise<T | null>
  run: () => Promise<{ success: boolean }>
}

/** Rows that alert_sent_at IS NOT NULL — simulates already-alerted rows. */
function makeAlertDb(opts: {
  alertedCountLastHour?: number
  alertedCrashDedupCount?: number
  updateFails?: boolean
}) {
  const prepare = vi.fn((_sql: string): PreparedStmt => {
    const stmt: PreparedStmt = {
      bind: vi.fn((..._args: unknown[]) => stmt),
      first: vi.fn(async () => {
        // Rate limit query
        if (_sql.includes('alert_sent_at IS NOT NULL') && !_sql.includes('crash_error')) {
          return { cnt: opts.alertedCountLastHour ?? 0 }
        }
        // Crash dedup query
        if (_sql.includes('crash_error')) {
          return { cnt: opts.alertedCrashDedupCount ?? 0 }
        }
        return null
      }),
      run: vi.fn(async () => {
        if (opts.updateFails) throw new Error('D1 update failed')
        return { success: true }
      }),
    }
    return stmt
  })

  return {
    prepare,
    batch: vi.fn(async () => {}),
  } as unknown as D1Database
}

// ---------------------------------------------------------------------------
// maybeSendFeedbackAlert() tests (mock EmailService)
// ---------------------------------------------------------------------------

vi.mock('../worker/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../worker/email')>()
  return {
    ...actual,
    EmailService: class MockEmailService {
      async sendFeedbackAlert(to: string, _row: FeedbackAlertRow) {
        return sharedSentAlerts.push({ to }) && { id: 'mock-id', status: 'sent' }
      }
    },
    MandrillTransport: class MockMandrillTransport {
      constructor(_key: string) {}
    },
  }
})

let sharedSentAlerts: Array<{ to: string }>

describe('maybeSendFeedbackAlert()', () => {
  beforeEach(() => {
    sharedSentAlerts = []
    vi.clearAllMocks()
  })

  async function runAlert(
    envOverrides: Partial<{ ADMIN_ALERT_EMAIL?: string; MANDRILL_API_KEY?: string }>,
    dbOverrides: Parameters<typeof makeAlertDb>[0] = {},
    paramOverrides: Partial<FeedbackAlertParams> = {},
  ) {
    const { maybeSendFeedbackAlert } = await import('../worker/feedback-alert')
    const env = {
      DB: makeAlertDb(dbOverrides),
      ADMIN_ALERT_EMAIL: 'admin@example.com',
      MANDRILL_API_KEY: 'test-key',
      ...envOverrides,
    }
    const params: FeedbackAlertParams = {
      id: 'fb_test_01',
      user_id: 'u_test',
      user_email: 'tester@example.com',
      kind: 'feature_request',
      summary: 'Test summary',
      user_quote: 'Test quote',
      conversation_id: 'conv_test',
      source: 'iris',
      created_at: Math.floor(Date.now() / 1000),
      ...paramOverrides,
    }
    await maybeSendFeedbackAlert(env as Parameters<typeof maybeSendFeedbackAlert>[0], params)
    return { env, params }
  }

  it('skips when ADMIN_ALERT_EMAIL is unset', async () => {
    await runAlert({ ADMIN_ALERT_EMAIL: undefined })
    expect(sharedSentAlerts).toHaveLength(0)
  })

  it('skips when MANDRILL_API_KEY is unset', async () => {
    await runAlert({ MANDRILL_API_KEY: undefined })
    expect(sharedSentAlerts).toHaveLength(0)
  })

  it('sends when env is set and under rate limit', async () => {
    await runAlert({}, { alertedCountLastHour: 2 })
    expect(sharedSentAlerts).toHaveLength(1)
    expect(sharedSentAlerts[0].to).toBe('admin@example.com')
  })

  it('skips when user has >=5 alerts in the past hour', async () => {
    await runAlert({}, { alertedCountLastHour: 5 })
    expect(sharedSentAlerts).toHaveLength(0)
  })

  it('sends first crash but skips duplicate crash_error within 10 min', async () => {
    // First crash: no prior alerts → sends
    await runAlert({}, { alertedCrashDedupCount: 0 }, {
      source: 'crash',
      kind: 'crash',
      crash_error: 'TypeError: bad',
    })
    expect(sharedSentAlerts).toHaveLength(1)

    sharedSentAlerts = []

    // Same crash again within window → skip
    await runAlert({}, { alertedCrashDedupCount: 1 }, {
      source: 'crash',
      kind: 'crash',
      crash_error: 'TypeError: bad',
    })
    expect(sharedSentAlerts).toHaveLength(0)
  })

  it('never throws even when D1 update fails after send', async () => {
    // Should not throw
    await expect(
      runAlert({}, { updateFails: true }),
    ).resolves.not.toThrow()
  })
})
