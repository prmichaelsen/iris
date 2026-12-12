/**
 * Playwright global setup — runs once before all test files.
 *
 * Establishes the UAT primary session and writes it to a shared JSON
 * file. All spec files read from this file in their beforeAll hooks
 * instead of calling the login API directly — avoids rate-limit 429s
 * when 15+ spec files each try to authenticate in sequence.
 */
import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'

const __dir = path.dirname(fileURLToPath(import.meta.url))

const SITE = 'https://askiris.site'
const UAT_EMAIL = 'uat-primary@test.invalid'
const UAT_PASSWORD = 'UatSuite2026!'
const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }

export const SESSION_FILE = path.join(__dir, '../../test-results/uat-suite/session.json')

function extractSession(header: string | null): string | null {
  if (!header) return null
  for (const segment of header.split(';')) {
    const kv = segment.trim()
    if (kv.startsWith('iris_session=')) return kv.slice('iris_session='.length)
  }
  return null
}

export default async function globalSetup() {
  // Try sign-in first
  const loginRes = await fetch(`${SITE}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      Referer: `${SITE}/sign-in`,
    },
    body: JSON.stringify({ email: UAT_EMAIL, password: UAT_PASSWORD }),
  })

  let session: string | null = null

  if (loginRes.ok) {
    session = extractSession(loginRes.headers.get('set-cookie'))
  }

  if (!session) {
    // Create the account on first run
    const signupRes = await fetch(`${SITE}/api/auth/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: SITE,
        Referer: `${SITE}/sign-up`,
      },
      body: JSON.stringify({ email: UAT_EMAIL, password: UAT_PASSWORD, lang: GERMAN }),
    })
    if (!signupRes.ok) {
      const body = await signupRes.text().catch(() => '')
      throw new Error(`UAT global setup: account creation failed ${signupRes.status} ${body}`)
    }
    session = extractSession(signupRes.headers.get('set-cookie'))
  }

  if (!session) {
    throw new Error('UAT global setup: could not obtain iris_session cookie')
  }

  // Write to shared file so all spec files can read it
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true })
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ session, email: UAT_EMAIL }), 'utf-8')
  console.log('[global-setup] session established, wrote to', SESSION_FILE)
}
