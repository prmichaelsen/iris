/**
 * Shared helpers for the Iris UAT end-to-end suite.
 *
 * Test accounts
 * -------------
 * UAT_EMAIL / UAT_PASSWORD  — established account used by most tests.
 *   Created on first run via /api/auth/signup; subsequent runs sign in.
 * createFreshAccount()       — dequeues from the pre-pooled accounts
 *   written by global-setup.ts. Falls back to direct signup when the
 *   pool file is absent (single-spec dev runs).
 * getDrillSession()          — returns the session for the dedicated
 *   drill account (uat-drills@test.invalid), which is pre-seeded with
 *   15 vocabulary words so Iris reliably calls drill tools.
 *
 * Email tokens
 * ------------
 * Email confirmation and password-reset tokens are stored as hashes in D1;
 * the raw token is never persisted. Tests that need to follow a link in an
 * email are marked PARTIAL with this reason. The tests DO verify the
 * server-side steps (account created, token row written) but cannot click
 * the link.
 */

import * as fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import type { BrowserContext, Page } from '@playwright/test'
import { UAT_PASSWORD, throwawayPassword, AUTOMATION_HEADERS } from '../test-credentials.js'

export const __dir = path.dirname(fileURLToPath(import.meta.url))
export const SITE = 'https://askiris.chat'

/** Path to the session JSON written by global-setup.ts. */
const SESSION_FILE = path.join(__dir, '../../test-results/uat-suite/session.json')
/** Pre-pooled fresh accounts written by global-setup.ts. */
const POOL_FILE = path.join(__dir, '../../test-results/uat-suite/account-pool.json')
/** Drill account session written by global-setup.ts. */
const DRILL_SESSION_FILE = path.join(__dir, '../../test-results/uat-suite/drill-session.json')

// Established test account — used for all tests that need an authenticated user.
export const UAT_EMAIL = 'uat-primary@test.invalid'
export { UAT_PASSWORD }

// German lang object (multi-language disabled in prod; always German)
export const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }

// ---------------------------------------------------------------------------
// Session management
// ---------------------------------------------------------------------------

/** Extract iris_session value from Set-Cookie header string. */
export function extractSession(header: string | null): string | null {
  if (!header) return null
  for (const segment of header.split(';')) {
    const kv = segment.trim()
    if (kv.startsWith('iris_session=')) return kv.slice('iris_session='.length)
  }
  return null
}

/**
 * Return the iris_session cookie value for the established UAT account.
 *
 * Primary path: read from the session.json written by global-setup.ts (single
 * login per run, avoids rate-limit 429s across 15+ spec files).
 *
 * Fallback: direct API login — used when running a single spec file without
 * running global setup first (e.g. during development).
 */
export async function getOrCreateSession(
  email = UAT_EMAIL,
  password = UAT_PASSWORD,
): Promise<string> {
  // Primary: read from global-setup output
  if (fs.existsSync(SESSION_FILE)) {
    try {
      const { session } = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'))
      if (session) return session
    } catch {
      // Corrupt file — fall through to direct login
    }
  }

  // Fallback: direct login (single spec run, no global setup)
  // Origin header is required — iris CSRF guard rejects requests without it.
  const loginRes = await fetch(`${SITE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-in`, ...AUTOMATION_HEADERS },
    body: JSON.stringify({ email, password }),
  })
  if (loginRes.ok) {
    const cookie = loginRes.headers.get('set-cookie')
    const session = extractSession(cookie)
    if (session) return session
  }

  // Account may not exist yet — sign up.
  const signupRes = await fetch(`${SITE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-up`, ...AUTOMATION_HEADERS },
    body: JSON.stringify({ email, password, lang: GERMAN }),
  })
  if (!signupRes.ok) {
    const body = await signupRes.text().catch(() => '')
    throw new Error(`getOrCreateSession signup failed: ${signupRes.status} ${body}`)
  }
  const signupCookie = signupRes.headers.get('set-cookie')
  const session = extractSession(signupCookie)
  if (!session) throw new Error('No iris_session cookie after signup')
  return session
}

/**
 * Return a fresh account for tests that need a brand-new user.
 *
 * Primary path: dequeue from the pool written by global-setup.ts (5
 * pre-created accounts). Dequeuing is atomic-ish — the pool array is
 * read, the first entry removed, and the file rewritten. With
 * workers=1 (the UAT config) there is no concurrency, so this is safe.
 *
 * Fallback: direct signup — used when pool is absent (single-spec dev
 * runs) or exhausted. Fallback calls may hit the 429 rate-limit if run
 * in rapid sequence; use global-setup to avoid that.
 */
export async function createFreshAccount(): Promise<{
  email: string
  password: string
  session: string
}> {
  // Pool dequeue
  if (fs.existsSync(POOL_FILE)) {
    try {
      const pool: Array<{ email: string; password: string; session: string }> = JSON.parse(
        fs.readFileSync(POOL_FILE, 'utf-8'),
      )
      if (pool.length > 0) {
        const account = pool.shift()!
        fs.writeFileSync(POOL_FILE, JSON.stringify(pool), 'utf-8')
        return account
      }
    } catch {
      // Corrupt pool — fall through to direct signup
    }
  }

  // Fallback: direct signup
  const ts = Date.now()
  const email = `uat-fresh-${ts}@test.invalid`
  const password = throwawayPassword()
  const res = await fetch(`${SITE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-up`, ...AUTOMATION_HEADERS },
    body: JSON.stringify({ email, password, lang: GERMAN }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`createFreshAccount failed: ${res.status} ${body}`)
  }
  const cookie = res.headers.get('set-cookie')
  const session = extractSession(cookie)
  if (!session) throw new Error('No iris_session cookie after createFreshAccount')
  return { email, password, session }
}

/**
 * Return the iris_session cookie for the dedicated drill account.
 * The drill account is pre-seeded with vocabulary by global-setup.ts
 * so Iris reliably calls drill tools (flashcard, gender-pick, etc.)
 * without being biased by the primary account's conversation history.
 *
 * Fallback: direct login — used when running a single spec file without
 * running global setup.
 */
export async function getDrillSession(): Promise<string> {
  if (fs.existsSync(DRILL_SESSION_FILE)) {
    try {
      const { session } = JSON.parse(fs.readFileSync(DRILL_SESSION_FILE, 'utf-8'))
      if (session) return session
    } catch {
      // Fall through
    }
  }
  // Fallback: sign in or create
  return getOrCreateSession('uat-drills@test.invalid', UAT_PASSWORD)
}

// ---------------------------------------------------------------------------
// Browser context helpers
// ---------------------------------------------------------------------------

/** Inject iris_session cookie into an existing context. */
export async function injectSession(ctx: BrowserContext, session: string): Promise<void> {
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: session,
      domain: 'askiris.chat',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
}

// ---------------------------------------------------------------------------
// WS / app interaction helpers
// ---------------------------------------------------------------------------

/**
 * Init script: patches WebSocket to expose __irisWS + __irisMessages.
 * Inject via context.addInitScript(wsInitScript).
 */
export function wsInitScript(): void {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  ;(window as any).__irisMessages = []

  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.chat') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
        this.addEventListener('message', (evt: MessageEvent) => {
          if (typeof evt.data === 'string') {
            try {
              const m = JSON.parse(evt.data)
              ;(window as any).__irisMessages.push({ ...m, _ts: Date.now() })
            } catch {}
          }
        })
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS
  ;(window as any).__sendToIris = (msg: object) => {
    const ws = (window as any).__irisWS
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
      return true
    }
    return false
  }
  ;(window as any).__irisReceivedType = (type: string) =>
    ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === type)
}

/** Navigate to SITE and wait for the WS to open. */
export async function waitForConnect(page: Page, timeoutMs = 30_000): Promise<void> {
  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('WS never reached OPEN within timeout')
}

/** Send a text_input WS message (bypasses STT — faster + cheaper than voice). */
export async function sendText(page: Page, text: string): Promise<void> {
  const sent: boolean = await page.evaluate(
    (t) => (window as any).__sendToIris({ type: 'text_input', text: t }),
    text,
  )
  if (!sent) throw new Error('WS not open when sendText called')
}

/** Wait for a WS message of the given type. */
export async function waitForMsg(page: Page, type: string, timeoutMs = 90_000): Promise<void> {
  await page.waitForFunction(
    (t) =>
      ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === t),
    type,
    { timeout: timeoutMs },
  )
}

/** Clear any existing 'done' messages so the next waitForMsg('done') is fresh. */
export async function clearDone(page: Page): Promise<void> {
  await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'done') msgs.splice(i, 1)
    }
  })
}

/** Send reset + wait for ack. Clears conversation state without reloading. */
export async function resetConversation(page: Page): Promise<void> {
  await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'reset_ack') msgs.splice(i, 1)
    }
  })
  await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
  try {
    await page.waitForFunction(
      () =>
        ((window as any).__irisMessages as Array<{ type?: string }>).some(
          (m) => m.type === 'reset_ack',
        ),
      { timeout: 10_000 },
    )
  } catch {
    await page.waitForTimeout(2_000)
  }
}

/**
 * For tests that fill the sign-in or sign-up form: stands in for the Turnstile
 * script and marks the auth request as ours. Needs IRIS_AUTOMATION_SECRET.
 */
export async function skipBotCheck(page: import('@playwright/test').Page): Promise<void> {
  await page.route('https://challenges.cloudflare.com/turnstile/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: "window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback('automation'));return 'w'},reset(){},remove(){}}",
    }))
  await page.route(`${SITE}/api/auth/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), ...AUTOMATION_HEADERS } }))
}
