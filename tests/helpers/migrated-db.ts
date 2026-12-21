/* A D1-shaped in-memory database with every migration applied, for tests
 * that need the real tables (messages, conversations, weblabs, ledgers).
 * Migrations that fail to apply (huge seeds that need extensions) are skipped.
 */
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')
const SKIP = /^(0004|0047|0050|0072|0075|0082_grammar|0089|0045)/

class Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T>(col?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as Record<string, unknown> | undefined
    if (!row) return null
    return (col ? row[col] : row) as T
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: info.changes } }
  }
  _run() { return this.run() }
}

export function createMigratedDb(): D1Database {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = OFF')
  for (const f of readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql')).sort()) {
    if (SKIP.test(f)) continue
    try { db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf-8')) } catch { /* seed or optional */ }
  }
  const d1: Record<string, unknown> = {
    _raw: db,
    prepare(sql: string) { return new Stmt(db, sql) },
    batch(stmts: Stmt[]) { return db.transaction(() => stmts.map((s) => s._run()))() },
    exec(sql: string) { db.exec(sql); return { count: 0, duration: 0 } },
  }
  return d1 as unknown as D1Database
}

export function rawOf(d1: D1Database): Database.Database {
  return (d1 as unknown as { _raw: Database.Database })._raw
}
