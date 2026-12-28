/**
 * L5: the bot check on sign-up and sign-in, welcome credits only after email
 * confirmation and under a daily cap, and a limit on POST /api/tts.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import worker, { handleConfirmEmail } from '../worker/index'
import { grantWelcomeCredits, getBalance, WELCOME_GRANT_DAILY_CAP } from '../worker/billing'
import { passesBotCheck, TTS_DAILY_LIMIT } from '../worker/abuse'
import type { Env } from '../worker/tools'

let raw: Database.Database
let DB: D1Database

beforeEach(() => {
  raw = new Database(':memory:')
  for (const file of ['0001_initial.sql', '0017_billing.sql', '0024_email_service.sql', '0086_auth_rate_limits.sql']) {
    raw.exec(readFileSync(join(process.cwd(), 'migrations', file), 'utf-8'))
  }
  const prepare = (sql: string) => {
    let params: unknown[] = []
    const run = () => ({ meta: { changes: raw.prepare(sql).run(...params).changes } })
    const s = {
      bind(...p: unknown[]) { params = p; return s },
      async first() { return raw.prepare(sql).get(...params) ?? null },
      async run() { return run() },
    }
    return s
  }
  DB = {
    prepare,
    async batch(list: Array<{ run(): Promise<unknown> }>) { for (const s of list) await s.run() },
  } as unknown as D1Database
})
afterEach(() => vi.unstubAllGlobals())

const nowS = () => Math.floor(Date.now() / 1000)
function addUser(id: string, verified: boolean) {
  raw.prepare('INSERT INTO users (id, email, password_hash, created_at, email_verified_at) VALUES (?,?,?,?,?)')
    .run(id, `${id}@test.invalid`, 'hash', 1, verified ? 1 : null)
  raw.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(`tok-${id}`, id, nowS(), nowS() + 3600)
}

const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
const post = (path: string, body: unknown, env: object, headers: Record<string, string> = {}) =>
  worker.fetch(
    new Request(`https://askiris.chat${path}`, {
      method: 'POST',
      headers: { Origin: 'https://askiris.chat', 'CF-Connecting-IP': '9.9.9.9', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    { DB, ELEVENLABS_API_KEY: 'k', ...env } as unknown as Env,
    ctx,
  )

const verify = (success: boolean) => vi.fn(async () => new Response(JSON.stringify({ success }))) as unknown as typeof fetch
const req = (headers: Record<string, string> = {}) => new Request('https://askiris.chat/api/auth/login', { headers })

describe('bot check', () => {
  const env = { TURNSTILE_SECRET: 's', IRIS_AUTOMATION_SECRET: 'auto' }

  it('accepts a verified token and refuses a rejected or missing one', async () => {
    expect(await passesBotCheck(env, req(), 'tok', verify(true))).toBe(true)
    expect(await passesBotCheck(env, req(), 'tok', verify(false))).toBe(false)
    expect(await passesBotCheck(env, req(), undefined, verify(true))).toBe(false)
  })

  it('accepts our automation secret and nothing else in its place', async () => {
    expect(await passesBotCheck(env, req({ 'X-Iris-Automation': 'auto' }), undefined, verify(false))).toBe(true)
    expect(await passesBotCheck(env, req({ 'X-Iris-Automation': 'guess' }), undefined, verify(false))).toBe(false)
  })

  it('lets requests through when the verify service is down', async () => {
    const down = vi.fn(async () => { throw new Error('down') }) as unknown as typeof fetch
    expect(await passesBotCheck(env, req(), 'tok', down)).toBe(true)
  })

  for (const path of ['/api/auth/signup', '/api/auth/login']) {
    it(`${path} without a token is refused and creates nothing`, async () => {
      const res = await post(path, { email: 'bot@test.invalid', password: 'password-123' }, { TURNSTILE_SECRET: 's' })
      expect(res.status).toBe(403)
      expect(raw.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 })
    })
  }
})

describe('welcome credits', () => {
  it('are not granted before the email is confirmed', async () => {
    addUser('new', false)
    expect(await grantWelcomeCredits(DB, 'new')).toBe('unverified')
    expect(await getBalance(DB, 'new')).toBe(0)
  })

  it('arrive when the confirmation link is followed, once', async () => {
    addUser('new', false)
    raw.prepare('INSERT INTO email_confirmation_tokens (id, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)')
      .run('t1', 'new', createHash('sha256').update('raw').digest('hex'), nowS(), nowS() + 100)
    const click = () => handleConfirmEmail(new Request('https://askiris.chat/api/auth/confirm-email?token=raw'), { DB } as Env)
    expect((await click()).headers.get('location')).toContain('confirmed=1')
    expect(await getBalance(DB, 'new')).toBe(1000)
    await click()
    expect(await grantWelcomeCredits(DB, 'new')).toBe('already')
    expect(await getBalance(DB, 'new')).toBe(1000)
  })

  it('stop at the daily cap and resume when the day has passed', async () => {
    for (const id of ['a', 'b', 'c']) addUser(id, true)
    expect(await grantWelcomeCredits(DB, 'a', 2)).toBe('granted')
    expect(await grantWelcomeCredits(DB, 'b', 2)).toBe('granted')
    expect(await grantWelcomeCredits(DB, 'c', 2)).toBe('capped')
    raw.prepare('UPDATE credit_ledger SET created_at = created_at - 90000').run()
    expect(await grantWelcomeCredits(DB, 'c', 2)).toBe('granted')
  })

  it('emails the admin once when the cap blocks a grant', async () => {
    const ins = raw.prepare(`INSERT INTO credit_ledger (id, user_id, type, credits, source, created_at) VALUES (?, 'seed', 'grant', 1000, 'welcome', ?)`)
    addUser('seed', true)
    for (let i = 0; i < WELCOME_GRANT_DAILY_CAP; i++) ins.run(`w${i}`, nowS())
    const mail = vi.fn(async () => new Response(JSON.stringify([{ _id: '1', status: 'sent' }])))
    vi.stubGlobal('fetch', mail)
    for (const id of ['x', 'y']) {
      addUser(id, false)
      raw.prepare('INSERT INTO email_confirmation_tokens (id, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)')
        .run(id, id, createHash('sha256').update(id).digest('hex'), nowS(), nowS() + 100)
      await handleConfirmEmail(new Request(`https://askiris.chat/api/auth/confirm-email?token=${id}`),
        { DB, MANDRILL_API_KEY: 'm', ADMIN_ALERT_EMAIL: 'admin@test.invalid' } as Env)
      expect(await getBalance(DB, id)).toBe(0)
    }
    expect(mail).toHaveBeenCalledOnce()
  })
})

describe('POST /api/tts', () => {
  const tts = () => post('/api/tts', { word: 'die Tasse' }, {}, { Cookie: 'iris_session=tok-u' })
  const stubEleven = () => {
    const eleven = vi.fn(async () => new Response('mp3'))
    vi.stubGlobal('fetch', eleven)
    return eleven
  }

  it('stops at the daily limit in a loop of 200 calls', async () => {
    addUser('u', true)
    await grantWelcomeCredits(DB, 'u')
    const eleven = stubEleven()
    const statuses: number[] = []
    for (let i = 0; i < 200; i++) statuses.push((await tts()).status)
    expect(statuses.filter((s) => s === 200)).toHaveLength(TTS_DAILY_LIMIT)
    expect(statuses.filter((s) => s === 429)).toHaveLength(200 - TTS_DAILY_LIMIT)
    expect(eleven).toHaveBeenCalledTimes(TTS_DAILY_LIMIT)
  })

  it('is refused for an account without credits', async () => {
    addUser('u', false)
    const eleven = stubEleven()
    expect((await tts()).status).toBe(402)
    expect(eleven).not.toHaveBeenCalled()
  })
})
