/**
 * Playwright global setup — runs once before all test files.
 *
 * Establishes:
 *   1. UAT primary session → test-results/uat-suite/session.json
 *   2. Pool of 5 fresh accounts (spaced 1s apart to stay under rate-limit)
 *      → test-results/uat-suite/account-pool.json
 *   3. Dedicated drill account with pre-seeded vocabulary
 *      → test-results/uat-suite/drill-session.json
 *
 * All spec files read these files in their beforeAll hooks instead of
 * calling the signup API at test time — avoids 429 rate-limit when
 * multiple specs call createFreshAccount() in sequence.
 */
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'
import { UAT_PASSWORD, throwawayPassword, AUTOMATION_HEADERS } from '../test-credentials.js'

const __dir = path.dirname(fileURLToPath(import.meta.url))

const SITE = 'https://askiris.chat'
const UAT_EMAIL = 'uat-primary@test.invalid'
const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }

export const SESSION_FILE = path.join(__dir, '../../test-results/uat-suite/session.json')
export const POOL_FILE = path.join(__dir, '../../test-results/uat-suite/account-pool.json')
export const DRILL_SESSION_FILE = path.join(
  __dir,
  '../../test-results/uat-suite/drill-session.json',
)

function extractSession(header: string | null): string | null {
  if (!header) return null
  for (const segment of header.split(';')) {
    const kv = segment.trim()
    if (kv.startsWith('iris_session=')) return kv.slice('iris_session='.length)
  }
  return null
}

/** Sign in or create an account; return session cookie value. */
async function getOrCreateAccount(email: string, password: string): Promise<string> {
  const loginRes = await fetch(`${SITE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-in`, ...AUTOMATION_HEADERS },
    body: JSON.stringify({ email, password }),
  })
  if (loginRes.ok) {
    const s = extractSession(loginRes.headers.get('set-cookie'))
    if (s) return s
  }
  const signupRes = await fetch(`${SITE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-up`, ...AUTOMATION_HEADERS },
    body: JSON.stringify({ email, password, lang: GERMAN }),
  })
  if (!signupRes.ok) {
    const body = await signupRes.text().catch(() => '')
    throw new Error(`getOrCreateAccount(${email}) failed ${signupRes.status} ${body}`)
  }
  const s = extractSession(signupRes.headers.get('set-cookie'))
  if (!s) throw new Error(`No iris_session cookie for ${email}`)
  return s
}

/** Add a word to study list for the given session. */
async function seedWord(session: string, lemma: string, gloss: string): Promise<void> {
  await fetch(`${SITE}/api/study-list`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      Cookie: `iris_session=${session}`,
    },
    body: JSON.stringify({ lemma, gloss }),
  })
}

export default async function globalSetup() {
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true })

  // ── 1. Primary session ──────────────────────────────────────────────
  const session = await getOrCreateAccount(UAT_EMAIL, UAT_PASSWORD)
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ session, email: UAT_EMAIL }), 'utf-8')
  console.log('[global-setup] primary session written')

  // ── 2. Fresh account pool (5 accounts, 1s apart) ────────────────────
  // Load existing pool to avoid re-creating accounts we already have.
  let pool: Array<{ email: string; password: string; session: string }> = []
  if (fs.existsSync(POOL_FILE)) {
    try { pool = JSON.parse(fs.readFileSync(POOL_FILE, 'utf-8')) } catch { pool = [] }
  }

  const POOL_SIZE = 5
  const POOL_PASSWORD = throwawayPassword()
  const needed = POOL_SIZE - pool.length
  for (let i = 0; i < needed; i++) {
    const email = `uat-pool-${Date.now()}@test.invalid`
    const signupRes = await fetch(`${SITE}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/sign-up`, ...AUTOMATION_HEADERS },
      body: JSON.stringify({ email, password: POOL_PASSWORD, lang: GERMAN }),
    })
    if (signupRes.ok) {
      const s = extractSession(signupRes.headers.get('set-cookie'))
      if (s) pool.push({ email, password: POOL_PASSWORD, session: s })
    } else {
      const txt = await signupRes.text().catch(() => '')
      console.warn(`[global-setup] pool account ${i + 1}/${needed} failed: ${txt}`)
    }
    if (i < needed - 1) await new Promise((r) => setTimeout(r, 1_200))
  }
  fs.writeFileSync(POOL_FILE, JSON.stringify(pool), 'utf-8')
  console.log(`[global-setup] account pool: ${pool.length} accounts`)

  // ── 3. Drill account with vocabulary ────────────────────────────────
  const DRILL_EMAIL = 'uat-drills@test.invalid'
  const DRILL_PASSWORD = UAT_PASSWORD
  const drillSession = await getOrCreateAccount(DRILL_EMAIL, DRILL_PASSWORD)

  // Seed ~15 common German words so Iris has material for flashcard/
  // gender-pick/fill-in-blank drills without relying on accumulated
  // conversation history from the primary account.
  const SEED_WORDS: Array<[string, string]> = [
    ['Hund', 'dog'],
    ['Katze', 'cat'],
    ['Haus', 'house'],
    ['Stadt', 'city'],
    ['Wasser', 'water'],
    ['Buch', 'book'],
    ['Zeit', 'time'],
    ['Mann', 'man'],
    ['Frau', 'woman'],
    ['Kind', 'child'],
    ['Tag', 'day'],
    ['Nacht', 'night'],
    ['Schule', 'school'],
    ['Arbeit', 'work'],
    ['Auto', 'car'],
  ]
  for (const [lemma, gloss] of SEED_WORDS) {
    await seedWord(drillSession, lemma, gloss)
    await new Promise((r) => setTimeout(r, 300))
  }
  fs.writeFileSync(
    DRILL_SESSION_FILE,
    JSON.stringify({ session: drillSession, email: DRILL_EMAIL }),
    'utf-8',
  )
  console.log('[global-setup] drill account seeded with', SEED_WORDS.length, 'words')
}
