import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordFeedbackTool } from '../../worker/tools/feedback'

// ---------------------------------------------------------------------------
// Minimal DB setup — applies migrations up through 0056_feedback
// ---------------------------------------------------------------------------

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

const SEED_MIGRATIONS = new Set([
  '0004_seed_goethe.sql',
  '0018_welcome_credits.sql',
  '0019_welcome_credits_1000.sql',
  '0023_backfill_user_progress.sql',
])

function createFeedbackDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = OFF')

  const { readdirSync } = require('node:fs')
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f: string) => f.endsWith('.sql'))
    .sort() as string[]

  for (const file of files) {
    if (SEED_MIGRATIONS.has(file)) continue
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    try {
      raw.exec(sql)
    } catch {
      // skip migrations that require parent rows or enums that differ in SQLite
    }
  }

  return wrapAsD1(raw)
}

class D1Statement {
  constructor(
    private db: Database.Database,
    private sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new D1Statement(this.db, this.sql, params)
  }
  async first<T = unknown>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = unknown>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
}

function wrapAsD1(db: Database.Database): D1Database {
  return {
    _raw: db,
    prepare: (sql: string) => new D1Statement(db, sql) as unknown as D1PreparedStatement,
    batch: (stmts: D1PreparedStatement[]) =>
      db.transaction(() => stmts.map((s) => (s as any).run()))(),
    exec: (sql: string) => { db.exec(sql); return Promise.resolve({ count: 0, duration: 0 }) },
    dump: () => Promise.resolve(new ArrayBuffer(0)),
    withSession: () => ({ prepare: () => ({} as D1PreparedStatement) }),
  } as unknown as D1Database
}

function makeCtx(d1: D1Database, userId = 'test-user') {
  return {
    env: { DB: d1 } as any,
    userId,
    server: null as any,
    send: () => {},
    targetLang: { code: 'deu', name: 'German', english: 'German' },
    turnWidgetBlocks: [],
    conversationId: 'conv-abc',
    currentAssistantMsgId: 'msg-xyz',
  }
}

// ---------------------------------------------------------------------------

describe('record_feedback tool', () => {
  let d1: D1Database
  let ctx: ReturnType<typeof makeCtx>

  beforeEach(() => {
    d1 = createFeedbackDb()
    ctx = makeCtx(d1, 'user-001')
  })

  // --- Valid insert ---

  it('inserts a row for a valid feature_request', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        {
          kind: 'feature_request',
          summary: 'User wants Iris to support Spanish lessons.',
          user_quote: 'I wish you could teach Spanish too!',
        },
        ctx,
      ),
    )

    expect(result.success).toBe(true)
    expect(result.kind).toBe('feature_request')
    expect(typeof result.id).toBe('string')
    expect(result.id.length).toBeGreaterThan(0)

    // Verify the row landed in D1
    const row = await d1
      .prepare(`SELECT * FROM feedback WHERE id = ?`)
      .bind(result.id)
      .first<{
        id: string
        user_id: string
        conversation_id: string
        message_id: string
        kind: string
        summary: string
        user_quote: string
        status: string
        created_at: number
      }>()

    expect(row).not.toBeNull()
    expect(row!.user_id).toBe('user-001')
    expect(row!.conversation_id).toBe('conv-abc')
    expect(row!.message_id).toBe('msg-xyz')
    expect(row!.kind).toBe('feature_request')
    expect(row!.summary).toBe('User wants Iris to support Spanish lessons.')
    expect(row!.user_quote).toBe('I wish you could teach Spanish too!')
    expect(row!.status).toBe('new')
    expect(typeof row!.created_at).toBe('number')
  })

  it('inserts a row for kind=bug', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        {
          kind: 'bug',
          summary: 'Go-live button does not respond on first tap.',
          user_quote: "that button doesn't work on my phone",
        },
        ctx,
      ),
    )
    expect(result.success).toBe(true)
    expect(result.kind).toBe('bug')
  })

  it('inserts a row for kind=content_gap', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        {
          kind: 'content_gap',
          summary: 'No vocabulary available for cooking terms.',
          user_quote: 'it would be nice if you had more cooking words',
        },
        ctx,
      ),
    )
    expect(result.success).toBe(true)
    expect(result.kind).toBe('content_gap')
  })

  it('inserts a row for kind=other', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        { kind: 'other', summary: 'General compliment.', user_quote: 'I really love using Iris!' },
        ctx,
      ),
    )
    expect(result.success).toBe(true)
  })

  // --- Server-filled fields ---

  it('fills user_id, conversation_id, and message_id from context, not from input', async () => {
    // Input intentionally omits server-filled fields;
    // the tool must pull them from ctx.
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        {
          kind: 'feature_request',
          summary: 'Server-filled fields test.',
          user_quote: 'I wish the app had dark mode',
        },
        ctx,
      ),
    )
    expect(result.success).toBe(true)

    const row = await d1
      .prepare(`SELECT user_id, conversation_id, message_id FROM feedback WHERE id = ?`)
      .bind(result.id)
      .first<{ user_id: string; conversation_id: string; message_id: string }>()

    // Must come from ctx, NOT from tool input
    expect(row!.user_id).toBe(ctx.userId)
    expect(row!.conversation_id).toBe(ctx.conversationId)
    expect(row!.message_id).toBe(ctx.currentAssistantMsgId)
  })

  // --- Rejected bad kind ---

  it('returns an error for an invalid kind', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        {
          kind: 'wish',          // not in the enum
          summary: 'Some feedback.',
          user_quote: 'some quote',
        },
        ctx,
      ),
    )
    expect(result.error).toBeDefined()
    expect(result.error.code).toBe('INVALID_KIND')
  })

  it('returns an error when summary is missing', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        { kind: 'bug', user_quote: 'it broke' },
        ctx,
      ),
    )
    expect(result.error).toBeDefined()
    expect(result.error.code).toBe('INVALID_INPUT')
  })

  it('returns an error when user_quote is missing', async () => {
    const result = JSON.parse(
      await recordFeedbackTool.execute(
        { kind: 'bug', summary: 'Something broke.' },
        ctx,
      ),
    )
    expect(result.error).toBeDefined()
    expect(result.error.code).toBe('INVALID_INPUT')
  })
})
