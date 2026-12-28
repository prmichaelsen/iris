#!/usr/bin/env node
/**
 * check-deploy.mjs — post-deploy verification for IrisConversationDO.
 *
 * Usage:
 *   node scripts/check-deploy.mjs <expected_build_id>
 *
 * What it does:
 *   1. Opens a WebSocket to wss://askiris.chat/api/voice-v2 as the E2E test
 *      account (IRIS_SESSION_COOKIE, or a sign-in with IRIS_E2E_EMAIL and
 *      IRIS_E2E_PASSWORD).
 *   2. Waits up to 15 s for a "server_connected" message.
 *   3. Asserts msg.server_version === expected_build_id.
 *   4. Exits 0 on pass, 1 on fail.
 *
 * The session cookie must belong to a user routed to T1 (IrisAppV2 /
 * /api/voice-v2).  The E2E shared test account works.
 */

import { WebSocket } from 'ws'

const SITE = 'https://askiris.chat'
const WS_URL = 'wss://askiris.chat/api/voice-v2'

// Credentials come from the environment (the repo is public). deploy.sh passes
// the E2E account's email and password through `reflect secret exec`; this
// script signs in for a fresh cookie. IRIS_SESSION_COOKIE overrides that.
async function sessionCookie() {
  if (process.env.IRIS_SESSION_COOKIE) return process.env.IRIS_SESSION_COOKIE
  const email = process.env.IRIS_E2E_EMAIL
  const password = process.env.IRIS_E2E_PASSWORD
  if (!email || !password) {
    console.error('[check-deploy] set IRIS_SESSION_COOKIE, or IRIS_E2E_EMAIL and IRIS_E2E_PASSWORD')
    process.exit(1)
  }
  const res = await fetch(`${SITE}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: SITE,
      ...(process.env.IRIS_AUTOMATION_SECRET ? { 'X-Iris-Automation': process.env.IRIS_AUTOMATION_SECRET } : {}),
    },
    body: JSON.stringify({ email, password }),
  })
  const match = /iris_session=([^;]+)/.exec(res.headers.get('set-cookie') ?? '')
  if (!res.ok || !match) {
    console.error(`[check-deploy] E2E sign-in failed: HTTP ${res.status}`)
    process.exit(1)
  }
  return match[1]
}

const TIMEOUT_MS = 15_000

const expectedBuildId = process.argv[2]
if (!expectedBuildId) {
  console.error('Usage: node scripts/check-deploy.mjs <expected_build_id>')
  process.exit(1)
}

const SESSION_COOKIE = await sessionCookie()

console.log(`[check-deploy] expecting server_version=${expectedBuildId}`)
console.log(`[check-deploy] connecting to ${WS_URL}...`)

const attempt = () => new Promise((resolve, reject) => {
  const ws = new WebSocket(WS_URL, {
    headers: {
      Cookie: `iris_session=${SESSION_COOKIE}`,
      // Required: the Worker's CSRF check validates Origin on WebSocket
      // upgrades. The smoke check connects from Node.js (ws library) which
      // does not send Origin by default; include the production origin so the
      // check passes without special-casing server-to-server connections.
      Origin: SITE,
    },
  })

  const timer = setTimeout(() => {
    ws.close()
    reject(new Error(`Timed out after ${TIMEOUT_MS}ms waiting for server_connected`))
  }, TIMEOUT_MS)

  ws.on('open', () => {
    console.log('[check-deploy] WebSocket connected.')
  })

  ws.on('message', (data) => {
    let msg
    try {
      msg = JSON.parse(data.toString())
    } catch {
      return // ignore non-JSON (binary TTS chunks should not arrive before server_connected)
    }

    if (msg.type === 'server_connected') {
      clearTimeout(timer)
      ws.close()
      const actual = msg.server_version ?? ''
      if (actual === expectedBuildId) {
        console.log(`[check-deploy] PASS — server_version=${actual}`)
        resolve(undefined)
      } else {
        reject(new Error(
          `server_version mismatch: expected=${expectedBuildId} actual=${actual}\n` +
          'The deployed DO instance may still be running old code.\n' +
          'Wait a few seconds and try again, or force-evict by closing all browser tabs.'
        ))
      }
    }
    // Ignore other messages (character_state, history, etc.) before server_connected.
  })

  ws.on('close', (code, reason) => {
    clearTimeout(timer)
    if (code === 1012) {
      // Service Restart — the stale DO closed us. This means the new code is
      // already deployed and evicted the stale instance. Reconnect once.
      console.log('[check-deploy] received 1012 Service Restart — reconnecting (stale DO evicted)...')
      // Delay 2 s to match client reconnect cadence, then retry.
      setTimeout(async () => {
        try {
          await new Promise((res2, rej2) => {
            const ws2 = new WebSocket(WS_URL, {
              headers: { Cookie: `iris_session=${SESSION_COOKIE}`, Origin: SITE },
            })
            const t2 = setTimeout(() => { ws2.close(); rej2(new Error('Reconnect timed out')) }, TIMEOUT_MS)
            ws2.on('open', () => console.log('[check-deploy] reconnected.'))
            ws2.on('message', (d) => {
              let m
              try { m = JSON.parse(d.toString()) } catch { return }
              if (m.type === 'server_connected') {
                clearTimeout(t2)
                ws2.close()
                const actual = m.server_version ?? ''
                if (actual === expectedBuildId) {
                  console.log(`[check-deploy] PASS (after reconnect) — server_version=${actual}`)
                  res2(undefined)
                } else {
                  rej2(new Error(
                    `server_version mismatch after reconnect: expected=${expectedBuildId} actual=${actual}`
                  ))
                }
              }
            })
            ws2.on('close', (c) => { clearTimeout(t2); if (c !== 1000) rej2(new Error(`ws2 closed early with code ${c}`)) })
            ws2.on('error', (e) => { clearTimeout(t2); rej2(e) })
          })
          resolve(undefined)
        } catch (err) {
          reject(err)
        }
      }, 2000)
    } else if (code !== 1000 && code !== 1001) {
      reject(new Error(`WebSocket closed unexpectedly: code=${code} reason=${reason}`))
    }
  })

  ws.on('error', (err) => {
    clearTimeout(timer)
    reject(err)
  })
})

// A warm Durable Object keeps running the previous build for a while after a
// deploy, so a version mismatch is retried for about two minutes before the
// deploy is judged bad. Other failures are retried the same way.
const ATTEMPTS = 12
for (let i = 1; ; i++) {
  try {
    await attempt()
    break
  } catch (err) {
    if (i >= ATTEMPTS) throw err
    console.log(`[check-deploy] attempt ${i}/${ATTEMPTS} failed: ${err.message.split('\n')[0]} — retrying in 10 s`)
    await new Promise((r) => setTimeout(r, 10_000))
  }
}
