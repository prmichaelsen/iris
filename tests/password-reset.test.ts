/**
 * L2: password reset end to end at the Worker. Valid, expired, reused and
 * wrong tokens; a reset signs the account out everywhere; the reset email is
 * kept alive with waitUntil.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { handlePasswordReset, handlePasswordResetRequest } from '../worker/index'
import { verifyPassword, hashPassword } from '../worker/auth'
import type { Env } from '../worker/tools'

let raw: Database.Database
let env: Env

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const now = () => Math.floor(Date.now() / 1000)

beforeEach(async () => {
  raw = new Database(':memory:')
  for (const file of ['0001_initial.sql', '0022_password_reset_tokens.sql', '0024_email_service.sql', '0086_auth_rate_limits.sql']) {
    raw.exec(readFileSync(join(process.cwd(), 'migrations', file), 'utf-8'))
  }
  const stmt = (sql: string) => {
    let params: unknown[] = []
    const s = {
      bind(...p: unknown[]) { params = p; return s },
      async first() { return raw.prepare(sql).get(...params) ?? null },
      async run() { return { meta: { changes: raw.prepare(sql).run(...params).changes } } },
    }
    return s
  }
  env = {
    DB: {
      prepare: stmt,
      async batch(list: Array<{ run(): Promise<unknown> }>) { for (const s of list) await s.run() },
    },
  } as unknown as Env
  const oldHash = await hashPassword('old-password-1')
  raw.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?,?,?,?)')
    .run('u1', 'a@test.invalid', oldHash, 1)
  raw.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run('session-1', 'u1', now(), now() + 3600)
})

afterEach(() => vi.unstubAllGlobals())

function addToken(token: string, opts: { expiresIn?: number; used?: boolean } = {}) {
  raw.prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at, used_at) VALUES (?,?,?,?,?,?)')
    .run(`id-${token}`, 'u1', sha(token), now(), now() + (opts.expiresIn ?? 3600), opts.used ? now() : null)
}

const reset = (token: string, password = 'new-password-2') =>
  handlePasswordReset(new Request('https://askiris.chat/api/auth/reset', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '1.2.3.4' },
    body: JSON.stringify({ token, password }),
  }), env)

const passwordIs = async (pw: string) =>
  verifyPassword(pw, (raw.prepare("SELECT password_hash AS h FROM users WHERE id = 'u1'").get() as { h: string }).h)
const sessions = () => (raw.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n

describe('POST /api/auth/reset', () => {
  it('sets the new password, revokes every session and voids other tokens', async () => {
    addToken('good')
    addToken('second')
    expect((await reset('good')).status).toBe(200)
    expect(await passwordIs('new-password-2')).toBe(true)
    expect(sessions()).toBe(0)
    expect((await reset('second', 'another-password-3')).status).toBe(400)
  })

  const refused = [
    { name: 'an expired token', setup: () => addToken('t', { expiresIn: -1 }), token: 't' },
    { name: 'a used token', setup: () => addToken('t', { used: true }), token: 't' },
    { name: 'a wrong token', setup: () => addToken('t'), token: 'nope' },
    { name: 'no token', setup: () => addToken('t'), token: '' },
  ]
  for (const c of refused) {
    it(`refuses ${c.name} and changes nothing`, async () => {
      c.setup()
      const res = await reset(c.token)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_or_expired' })
      expect(await passwordIs('old-password-1')).toBe(true)
      expect(sessions()).toBe(1)
    })
  }

  it('works once', async () => {
    addToken('once')
    expect((await reset('once')).status).toBe(200)
    expect((await reset('once', 'another-password-3')).status).toBe(400)
    expect(await passwordIs('new-password-2')).toBe(true)
  })

  it('refuses a short password without spending the token', async () => {
    addToken('keep')
    expect((await reset('keep', 'short')).status).toBe(400)
    expect((await reset('keep')).status).toBe(200)
  })

  it('is rate limited per IP', async () => {
    for (let i = 0; i < 15; i++) await reset('nope')
    expect((await reset('nope')).status).toBe(429)
  })
})

describe('POST /api/auth/reset-request', () => {
  it('keeps the email send alive with waitUntil', async () => {
    const sent = vi.fn(async () => new Response(JSON.stringify([{ _id: '1', status: 'sent' }])))
    vi.stubGlobal('fetch', sent)
    const waited: Promise<unknown>[] = []
    const res = await handlePasswordResetRequest(
      new Request('https://askiris.chat/api/auth/reset-request', {
        method: 'POST', body: JSON.stringify({ email: 'a@test.invalid' }),
      }),
      { ...env, MANDRILL_API_KEY: 'k' } as Env,
      { waitUntil: (p: Promise<unknown>) => { waited.push(p) } } as unknown as ExecutionContext,
    )
    expect(res.status).toBe(200)
    expect(waited).toHaveLength(1)
    await Promise.all(waited)
    expect(sent).toHaveBeenCalledOnce()
  })
})
