/**
 * No account skips the credit check, and no credential is committed (the repo
 * is public). The two IDs below used to bypass preflightCheck.
 */
import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { preflightCheck } from '../../worker/billing'

const FORMER_BYPASS_IDS = ['ix6fyME9U7iiaXY4', '_6sXp_q404uaQKj8']

function dbWith(userId: string, credits: number): D1Database {
  const raw = new Database(':memory:')
  for (const file of ['0001_initial.sql', '0017_billing.sql']) {
    raw.exec(readFileSync(join(process.cwd(), 'migrations', file), 'utf-8'))
  }
  raw.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)')
    .run(userId, `${userId}@test.invalid`, 'hash', 1)
  raw.prepare(`INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at)
               VALUES ('l1', ?, 'grant', ?, 'welcome', 1)`).run(userId, credits)
  return {
    prepare(sql: string) {
      let params: unknown[] = []
      const stmt = {
        bind(...p: unknown[]) { params = p; return stmt },
        async first() { return raw.prepare(sql).get(...params) ?? null },
      }
      return stmt
    },
  } as unknown as D1Database
}

describe('credit preflight', () => {
  for (const userId of ['normal-user', ...FORMER_BYPASS_IDS]) {
    it(`blocks ${userId} at 19 credits and passes it at 20`, async () => {
      expect((await preflightCheck(dbWith(userId, 19), userId)).ok).toBe(false)
      expect((await preflightCheck(dbWith(userId, 20), userId)).ok).toBe(true)
    })
  }
})

describe('committed credentials', () => {
  it('no session cookie or account password literal in tests or scripts', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) { if (entry.name !== 'screenshots') walk(path); continue }
        if (!/\.(ts|tsx|mjs|js|sh)$/.test(entry.name)) continue
        const text = readFileSync(path, 'utf-8')
        // a quoted 43-character session token, or a literal password on a live account
        if (/(SESSION[A-Z0-9_]*|COOKIE)\s*(=|\?\?|:)\s*['"][A-Za-z0-9_-]{43}['"]/.test(text)) offenders.push(path)
        if (/(UAT|POOL|DRILL)_PASSWORD\s*=\s*['"]|PlaywrightTest\d+!|Uat[A-Za-z]*\d{4}!/.test(text)
            && !path.endsWith('preflight-no-bypass.test.ts')) offenders.push(path)
      }
    }
    walk(join(process.cwd(), 'tests'))
    walk(join(process.cwd(), 'scripts'))
    expect(offenders).toEqual([])
  })
})
