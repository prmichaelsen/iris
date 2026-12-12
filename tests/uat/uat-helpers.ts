/**
 * Shared helpers for the Iris UAT end-to-end suite.
 *
 * Test accounts
 * -------------
 * UAT_EMAIL / UAT_PASSWORD  — established account used by most tests.
 *   Created on first run via /api/auth/signup; subsequent runs sign in.
 * createFreshAccount()       — timestamps-email account for flows that
 *   need a brand-new user (tutorial, duplicate-email check, etc.)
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

export const __dir = path.dirname(fileURLToPath(import.meta.url))
export const SITE = 'https://askiris.site'

/** Path to the session JSON written by global-setup.ts. */
const SESSION_FILE = path.join(__dir, '../../test-results/uat-suite/session.json')

// Established test account — used for all tests that need an authenticated user.
export const UAT_EMAIL = 'uat-primary@test.invalid'
export const UAT_PASSWORD = 'UatSuite2026!'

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
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      Referer: `${SITE}/sign-in`,
    },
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
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      Referer: `${SITE}/sign-up`,
    },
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
 * Create a fresh account with a unique timestamp-based email.
 * Used by tutorial and sign-up area tests that need a brand-new user.
 */
export async function createFreshAccount(): Promise<{
  email: string
  password: string
  session: string
}> {
  const ts = Date.now()
  const email = `uat-fresh-${ts}@test.invalid`
  const password = 'UatFresh2026!'
  const res = await fetch(`${SITE}/api/auth/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      Referer: `${SITE}/sign-up`,
    },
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

// ---------------------------------------------------------------------------
// Browser context helpers
// ---------------------------------------------------------------------------

/** Inject iris_session cookie into an existing context. */
export async function injectSession(ctx: BrowserContext, session: string): Promise<void> {
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: session,
      domain: 'askiris.site',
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
      if (String(url).includes('askiris.site') || !String(url).startsWith('http')) {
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
