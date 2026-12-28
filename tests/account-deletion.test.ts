/**
 * A1: in-app account deletion. Every table that holds user data is either
 * emptied for the deleted user or listed with the reason it is kept, another
 * user's rows are untouched, and the account can no longer sign in.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import worker from '../worker/index'
import { DELETED_TABLES, RETAINED_TABLES, deleteAccountData } from '../worker/account-deletion'
import { hashPassword } from '../worker/auth'
import type { Env } from '../worker/tools'

let raw: Database.Database
let DB: D1Database

const MIGRATIONS = join(process.cwd(), 'migrations')

function d1(db: Database.Database): D1Database {
  const prepare = (sql: string) => {
    let params: unknown[] = []
    // D1 numbers placeholders (?1); better-sqlite3 takes those by name.
    const args = () => /\?\d/.test(sql)
      ? [Object.fromEntries(params.map((p, i) => [String(i + 1), p]))]
      : params
    const s = {
      bind(...p: unknown[]) { params = p; return s },
      async first() { return db.prepare(sql).get(...args()) ?? null },
      async all() { return { results: db.prepare(sql).all(...args()) } },
      async run() { return this._run() },
      _run() { return { meta: { changes: db.prepare(sql).run(...args()).changes } } },
    }
    return s
  }
  return {
    prepare,
    async batch(list: Array<{ _run(): unknown }>) { return db.transaction(() => list.map((s) => s._run()))() },
  } as unknown as D1Database
}

const schema = new Database(':memory:')
schema.pragma('foreign_keys = OFF') // some seed migrations insert children first
for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
  schema.exec(readFileSync(join(MIGRATIONS, f), 'utf-8'))
}
type Column = { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }
const tables = (schema.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string; sql: string }>)
  .filter((t) => !/_fts_(data|idx|content|docsize|config)$/.test(t.name))
const columns = (t: string) => schema.prepare(`PRAGMA table_info("${t}")`).all() as Column[]

/** Tables whose rows belong to a user, by a column or through a parent row. */
function userTables(): string[] {
  const direct = tables.filter((t) => columns(t.name).some((c) => /^(user_id|entity_id|email)$/.test(c.name))).map((t) => t.name)
  const viaParent = tables
    .filter((t) => columns(t.name).some((c) => /^(conversation_id|message_id|widget_session_id|attempt_id|fairy_tale_id|session_id)$/.test(c.name)))
    .map((t) => t.name)
  return [...new Set(['users', 'auth_rate_limits', ...direct, ...viaParent])]
}

beforeEach(() => {
  raw = new Database(':memory:')
  raw.pragma('foreign_keys = OFF')
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    raw.exec(readFileSync(join(MIGRATIONS, f), 'utf-8'))
  }
  raw.pragma('foreign_keys = ON')
  DB = d1(raw)
})
afterEach(() => vi.unstubAllGlobals())

describe('coverage', () => {
  it('every table with user data has a deletion rule or a retention reason', () => {
    const covered = new Set([...DELETED_TABLES.map(([t]) => t), ...Object.keys(RETAINED_TABLES)])
    expect(userTables().filter((t) => !covered.has(t))).toEqual([])
  })

  it('no table is both deleted and retained, and every rule names a real table', () => {
    const names = new Set(tables.map((t) => t.name))
    for (const [t] of DELETED_TABLES) {
      expect(names.has(t), t).toBe(true)
      expect(t in RETAINED_TABLES, t).toBe(false)
    }
  })
})

/** Insert a row, filling required columns with placeholders. */
function insert(table: string, values: Record<string, unknown>) {
  const sql = (raw.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(table) as { sql: string }).sql
  const row: Record<string, unknown> = {}
  for (const c of columns(table)) {
    if (c.pk && /INT/i.test(c.type) && c.name === 'id') continue // autoincrement
    if (c.name in values) row[c.name] = values[c.name]
    else if ((c.notnull || c.pk) && c.dflt_value === null) {
      // A CHECK (col IN ('a', ...)) takes its first allowed value.
      const check = new RegExp(`\\b${c.name}\\b[\\s\\S]{0,120}?IN\\s*\\(\\s*'([^']*)'`, 'i').exec(sql)
      row[c.name] = check ? check[1] : /INT|REAL/i.test(c.type) ? 1 : `${values.user_id ?? values.id ?? 'x'}-${table}-${c.name}`
    }
  }
  const keys = Object.keys(row)
  try {
    raw.prepare(`INSERT INTO "${table}" (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k]))
  } catch (err) {
    throw new Error(`seeding ${table} ${JSON.stringify(row)}: ${err}`)
  }
}

/** One row per user table for this user. */
function seed(u: string) {
  insert('users', { id: u, email: `${u}@test.invalid`, password_hash: 'h' })
  const ids = { conversation_id: `${u}-c`, message_id: `${u}-m`, widget_session_id: `${u}-ws`, attempt_id: `${u}-qa`, fairy_tale_id: `${u}-ft` }
  insert('conversations', { id: ids.conversation_id, user_id: u })
  insert('messages', { id: ids.message_id, conversation_id: ids.conversation_id })
  insert('widget_sessions', { id: ids.widget_session_id, conversation_id: ids.conversation_id, message_id: ids.message_id })
  insert('quiz_attempts', { id: ids.attempt_id, user_id: u })
  insert('user_fairy_tales', { id: ids.fairy_tale_id, user_id: u })
  insert('pronunciation_check_sessions', { id: `${u}-pc`, conversation_id: ids.conversation_id, message_id: ids.message_id })
  insert('user_progress', { user_id: u })
  const done = new Set(['users', 'conversations', 'messages', 'widget_sessions', 'quiz_attempts', 'user_fairy_tales',
    'pronunciation_check_sessions', 'user_progress', 'user_facts_fts', 'account_deletions'])
  for (const table of userTables()) {
    if (done.has(table)) continue
    insert(table, {
      ...ids, user_id: u, entity_id: u, session_id: table === 'sessions' ? undefined : `${u}-pc`,
      email: `${u}@test.invalid`, id: table === 'live_calls' ? undefined : `${u}-${table}`,
      ...(table === 'auth_rate_limits' ? { key: `tts_user:${u}` } : {}),
    } as Record<string, unknown>)
  }
}

function rowsOf(u: string, table: string, where: string): number {
  return (raw.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get({ 1: u }) as { n: number }).n
}

describe('deleteAccountData', () => {
  beforeEach(() => {
    raw.pragma('foreign_keys = OFF') // placeholder parent ids in seeded rows
    seed('gone')
    seed('kept')
    raw.pragma('foreign_keys = ON') // the delete order must satisfy them
  })

  it('empties every deleted table for that user and leaves the other user', async () => {
    const before = DELETED_TABLES.map(([t, w]) => [t, rowsOf('gone', t, w), rowsOf('kept', t, w)] as const)
    expect(before.filter(([, a]) => a === 0).map(([t]) => t)).toEqual([])
    await deleteAccountData(DB, 'gone')
    for (const [table, , keptBefore] of before) {
      const where = DELETED_TABLES.find(([t]) => t === table)![1]
      if (table !== 'weblab_email_overrides') expect(rowsOf('gone', table, where), table).toBe(0)
      expect(rowsOf('kept', table, where), table).toBe(keptBefore)
    }
    for (const table of ['messages', 'widget_sessions', 'widget_answers', 'quiz_answers', 'weblab_email_overrides']) {
      expect((raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n, table).toBe(1)
    }
  })

  it('keeps the billing rows and strips the users row of personal data', async () => {
    await deleteAccountData(DB, 'gone')
    for (const t of ['credit_ledger', 'credit_lots', 'turn_usage']) expect(rowsOf('gone', t, 'user_id = ?1'), t).toBe(1)
    expect(raw.prepare("SELECT email, password_hash FROM users WHERE id = 'gone'").get())
      .toEqual({ email: 'deleted-gone@deleted.invalid', password_hash: 'deleted' })
    expect(rowsOf('gone', 'account_deletions', 'user_id = ?1')).toBe(1)
  })
})

describe('POST /api/account/delete', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  const post = (path: string, body: unknown, cookie = '') =>
    worker.fetch(new Request(`https://askiris.chat${path}`, {
      method: 'POST',
      headers: { Origin: 'https://askiris.chat', Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { DB } as unknown as Env, ctx)

  beforeEach(async () => {
    const now = Math.floor(Date.now() / 1000)
    insert('users', { id: 'u', email: 'u@test.invalid', password_hash: await hashPassword('right-password') })
    insert('sessions', { token: 'tok', user_id: 'u', expires_at: now + 3600 })
  })

  it('refuses a wrong password and a signed-out caller', async () => {
    expect((await post('/api/account/delete', { password: 'wrong' }, 'iris_session=tok')).status).toBe(403)
    expect((await post('/api/account/delete', { password: 'right-password' })).status).toBe(401)
    expect(rowsOf('u', 'sessions', 'user_id = ?1')).toBe(1)
  })

  it('never deletes the App Review demo account', async () => {
    raw.prepare("UPDATE users SET email = 'appreview@askiris.chat' WHERE id = 'u'").run()
    const res = await post('/api/account/delete', { password: 'right-password' }, 'iris_session=tok')
    expect(res.status).toBe(403)
    expect(rowsOf('u', 'sessions', 'user_id = ?1')).toBe(1)
  })

  it('deletes with the right password, after which the account cannot sign in', async () => {
    const res = await post('/api/account/delete', { password: 'right-password' }, 'iris_session=tok')
    expect(res.status).toBe(200)
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await post('/api/auth/login', { email: 'u@test.invalid', password: 'right-password' })).status).toBe(401)
  })
})

describe('remembered facts (migration 0097)', () => {
  it('can be searched, soft-deleted and hard-deleted', () => {
    insert('users', { id: 'f', email: 'f@test.invalid' })
    insert('user_facts', { id: 'fact', user_id: 'f', content: 'likes coffee' })
    const search = () => raw.prepare(
      "SELECT uf.id FROM user_facts_fts JOIN user_facts uf ON uf.id = user_facts_fts.fact_id WHERE user_facts_fts MATCH 'coffee'",
    ).all()
    expect(search()).toEqual([{ id: 'fact' }])
    raw.prepare("UPDATE user_facts SET deleted_at = 1 WHERE id = 'fact'").run()
    raw.prepare("DELETE FROM user_facts WHERE id = 'fact'").run()
    expect(search()).toEqual([])
  })
})
