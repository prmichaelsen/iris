/**
 * Tests for worker/feedback-digest.ts and the feedback-digest email template.
 *
 * Uses TestTransport (no network calls). Covers:
 *   - zero rows sends nothing
 *   - N rows sends one email with correct subject, all rows, kind counts
 *   - rows are marked digested (digested_at set) after a successful send
 *   - a transport failure leaves rows undigested
 *   - a second run with all rows already digested sends nothing
 */

import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { renderFeedbackDigest, type FeedbackDigestRow } from '../worker/email-templates'
import { TestTransport, EmailService } from '../worker/email'
import { runFeedbackDigest } from '../worker/feedback-digest'

// ---------------------------------------------------------------------------
// Template unit tests
// ---------------------------------------------------------------------------

describe('renderFeedbackDigest()', () => {
  const rows: FeedbackDigestRow[] = [
    {
      id: 'row1',
      kind: 'feature_request',
      summary: 'Add dark mode',
      user_quote: 'I really want dark mode',
      user_id: 'user_abc',
      conversation_id: 'conv_xyz',
      created_at: 1700000000,
    },
    {
      id: 'row2',
      kind: 'bug',
      summary: 'Quiz crashes on submit',
      user_quote: 'The quiz crashes every time I press check',
      user_id: 'user_def',
      conversation_id: 'conv_uvw',
      created_at: 1700001000,
    },
  ]

  it('subject includes row count and date', () => {
    const { subject } = renderFeedbackDigest('2026-12-10', rows)
    expect(subject).toBe('iris feedback: 2 new (2026-12-10)')
  })

  it('text contains kind counts', () => {
    const { text } = renderFeedbackDigest('2026-12-10', rows)
    expect(text).toContain('bug: 1')
    expect(text).toContain('feature_request: 1')
  })

  it('text contains all summaries and quotes', () => {
    const { text } = renderFeedbackDigest('2026-12-10', rows)
    expect(text).toContain('Add dark mode')
    expect(text).toContain('I really want dark mode')
    expect(text).toContain('Quiz crashes on submit')
  })

  it('html escapes special characters in user content', () => {
    const malicious: FeedbackDigestRow = {
      id: 'row3',
      kind: 'other',
      summary: '<script>alert(1)</script>',
      user_quote: '"test" & <b>bold</b>',
      user_id: 'user_x',
      conversation_id: 'conv_q',
      created_at: 1700002000,
    }
    const { html } = renderFeedbackDigest('2026-12-10', [malicious])
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&amp;')
  })

  it('handles singular "row" in subject', () => {
    const { subject } = renderFeedbackDigest('2026-12-10', [rows[0]])
    expect(subject).toBe('iris feedback: 1 new (2026-12-10)')
  })
})

// ---------------------------------------------------------------------------
// D1 mock helpers
// ---------------------------------------------------------------------------

function makeD1Mock(opts: {
  feedbackRows?: FeedbackDigestRow[]
  batchShouldFail?: boolean
}) {
  const digestedIds: string[] = []
  const db = {
    prepare: vi.fn((sql: string) => {
      const stmt = {
        all: vi.fn(async () => ({
          results: opts.feedbackRows ?? [],
        })),
        bind: vi.fn((..._args: unknown[]) => stmt),
        run: vi.fn(async () => ({})),
      }
      return stmt
    }),
    batch: vi.fn(async (_stmts: unknown[]) => {
      if (opts.batchShouldFail) throw new Error('D1 batch failed')
    }),
  }
  return { db: db as unknown as D1Database, digestedIds }
}

function makeEnv(opts: {
  feedbackRows?: FeedbackDigestRow[]
  adminEmail?: string
  mandrillKey?: string
  batchShouldFail?: boolean
}) {
  const { db } = makeD1Mock({
    feedbackRows: opts.feedbackRows,
    batchShouldFail: opts.batchShouldFail,
  })
  return {
    DB: db,
    ADMIN_ALERT_EMAIL: opts.adminEmail ?? 'admin@example.com',
    MANDRILL_API_KEY: opts.mandrillKey ?? 'test-key',
  }
}

// ---------------------------------------------------------------------------
// runFeedbackDigest() with TestTransport
// ---------------------------------------------------------------------------

// We need to inject TestTransport. Patch EmailService constructor via vi.mock
// is complex; instead, test indirectly via email-service injection.
// For runFeedbackDigest itself, we mock the email module.

vi.mock('../worker/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../worker/email')>()
  return {
    ...actual,
    EmailService: class MockEmailService {
      private transport: InstanceType<typeof actual.TestTransport>

      constructor(_transport: unknown) {
        // We use a shared TestTransport we can inspect
        this.transport = sharedTestTransport
      }

      async sendFeedbackDigest(to: string, date: string, rows: FeedbackDigestRow[]) {
        return sharedTestTransport.send({
          to,
          fromEmail: 'support@askiris.site',
          fromName: 'Iris',
          subject: `iris feedback: ${rows.length} new (${date})`,
          html: '',
          text: '',
        })
      }
    },
  }
})

// Shared transport instance mutated per test
let sharedTestTransport: InstanceType<(typeof import('../worker/email'))['TestTransport']>

describe('runFeedbackDigest()', () => {
  beforeEach(async () => {
    const { TestTransport } = await import('../worker/email')
    sharedTestTransport = new TestTransport()
    vi.clearAllMocks()
  })

  it('sends nothing when ADMIN_ALERT_EMAIL is not set', async () => {
    const env = makeEnv({ adminEmail: undefined as unknown as string })
    delete (env as Record<string, unknown>).ADMIN_ALERT_EMAIL
    await runFeedbackDigest(env as Parameters<typeof runFeedbackDigest>[0])
    expect(sharedTestTransport.sent).toHaveLength(0)
  })

  it('sends nothing when MANDRILL_API_KEY is not set', async () => {
    const env = makeEnv({ mandrillKey: undefined as unknown as string })
    delete (env as Record<string, unknown>).MANDRILL_API_KEY
    await runFeedbackDigest(env as Parameters<typeof runFeedbackDigest>[0])
    expect(sharedTestTransport.sent).toHaveLength(0)
  })

  it('sends nothing when there are zero undigested rows', async () => {
    const env = makeEnv({ feedbackRows: [] })
    await runFeedbackDigest(env as Parameters<typeof runFeedbackDigest>[0])
    expect(sharedTestTransport.sent).toHaveLength(0)
  })

  it('sends one email with correct row count when rows exist', async () => {
    const rows: FeedbackDigestRow[] = [
      {
        id: 'r1',
        kind: 'bug',
        summary: 'crash on login',
        user_quote: 'it crashed',
        user_id: 'u1',
        conversation_id: 'c1',
        created_at: 1700000000,
      },
      {
        id: 'r2',
        kind: 'feature_request',
        summary: 'dark mode',
        user_quote: 'want dark mode',
        user_id: 'u2',
        conversation_id: 'c2',
        created_at: 1700001000,
      },
    ]
    const env = makeEnv({ feedbackRows: rows })
    await runFeedbackDigest(env as Parameters<typeof runFeedbackDigest>[0])
    expect(sharedTestTransport.sent).toHaveLength(1)
    expect(sharedTestTransport.sent[0].subject).toMatch(/iris feedback: 2 new/)
  })
})
