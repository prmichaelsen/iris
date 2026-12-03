#!/usr/bin/env tsx
/**
 * Weblab v2 admin script.
 *
 * Usage (via tsx scripts/weblab.ts <command> [args]):
 *   weblab override add <feature_key> <email> <treatment>  -- pin email to treatment
 *   weblab override revoke <feature_key> <email>           -- remove email pin
 *   weblab override list <feature_key>                     -- list active overrides
 *   weblab kill <feature_key>                              -- set kill_switch = 1
 *   weblab revive <feature_key>                            -- set kill_switch = 0
 *   weblab status [feature_key]                            -- show feature status
 *
 * Requires CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID env vars,
 * or a wrangler session, for D1 access via REST API.
 *
 * Run from iris project root:
 *   CLOUDFLARE_API_TOKEN=... tsx scripts/weblab.ts override list iris-barge-in
 */

import Database from 'better-sqlite3'
import { resolve } from 'path'
import { existsSync } from 'fs'

// ---------------------------------------------------------------------------
// Local D1 SQLite path (miniflare / wrangler dev)
// ---------------------------------------------------------------------------

const LOCAL_DB_PATHS = [
  '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite',
]

function findLocalDb(): string | null {
  // Try known wrangler dev paths
  const pattern = '.wrangler/state/v3/d1/miniflare-D1DatabaseObject'
  if (existsSync(pattern)) {
    const { readdirSync } = await import('fs').then(m => m)
    // just return the first .sqlite file found
    try {
      const files = require('fs').readdirSync(pattern).filter((f: string) => f.endsWith('.sqlite'))
      if (files.length > 0) return resolve(pattern, files[0])
    } catch { return null }
  }
  return null
}

// ---------------------------------------------------------------------------
// D1 REST API helper
// ---------------------------------------------------------------------------

async function queryRemote(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? '5be58dbe7a541bafc437b00e87457249'
  const dbId = 'b321796f-e099-42cd-8add-54502dd65da3'
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN required')

  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${dbId}/query`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sql, params }),
    },
  )
  if (!resp.ok) throw new Error(`D1 API ${resp.status}: ${await resp.text()}`)
  const data = await resp.json() as { result: Array<{ results: Record<string, unknown>[] }> }
  return data.result[0]?.results ?? []
}

async function execRemote(sql: string, params: unknown[] = []): Promise<void> {
  await queryRemote(sql, params)
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function now(): string {
  return new Date().toISOString()
}

function usage(): never {
  console.log(`weblab admin — usage:
  override add    <feature_key> <email> <treatment>
  override revoke <feature_key> <email>
  override list   <feature_key>
  kill            <feature_key>
  revive          <feature_key>
  status          [feature_key]`)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function overrideAdd(key: string, email: string, treatment: string): Promise<void> {
  const lc = email.toLowerCase()
  await execRemote(
    `INSERT INTO weblab_email_overrides (feature_key, email, treatment, created_by, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (feature_key, email) WHERE revoked_at IS NULL
     DO UPDATE SET treatment = excluded.treatment, created_at = excluded.created_at`,
    [key, lc, treatment, 'admin-script', now()],
  )
  await execRemote(
    `INSERT INTO weblab_audit (feature_key, changed_at, changed_by, field_changed, new_value)
     VALUES (?, ?, 'admin-script', 'email_override', ?)`,
    [key, now(), `${lc}=${treatment}`],
  )
  console.log(`[weblab] override added: ${key} ${lc} → ${treatment}`)
}

async function overrideRevoke(key: string, email: string): Promise<void> {
  const lc = email.toLowerCase()
  await execRemote(
    `UPDATE weblab_email_overrides SET revoked_at = ?
     WHERE feature_key = ? AND email = ? AND revoked_at IS NULL`,
    [now(), key, lc],
  )
  await execRemote(
    `INSERT INTO weblab_audit (feature_key, changed_at, changed_by, field_changed, old_value)
     VALUES (?, ?, 'admin-script', 'email_override_revoked', ?)`,
    [key, now(), lc],
  )
  console.log(`[weblab] override revoked: ${key} ${lc}`)
}

async function overrideList(key: string): Promise<void> {
  const rows = await queryRemote(
    `SELECT email, treatment, created_by, created_at
     FROM weblab_email_overrides
     WHERE feature_key = ? AND revoked_at IS NULL
     ORDER BY created_at DESC`,
    [key],
  )
  if (rows.length === 0) {
    console.log(`[weblab] no active overrides for ${key}`)
    return
  }
  console.log(`[weblab] active overrides for ${key}:`)
  for (const r of rows) {
    console.log(`  ${r.email}  →  ${r.treatment}  (by ${r.created_by} at ${r.created_at})`)
  }
}

async function kill(key: string): Promise<void> {
  const before = await queryRemote(
    'SELECT kill_switch FROM weblab_features WHERE feature_key = ?', [key],
  )
  const oldVal = String((before[0] as Record<string, unknown>)?.kill_switch ?? '0')
  await execRemote(
    `UPDATE weblab_features SET kill_switch = 1, updated_at = ? WHERE feature_key = ?`,
    [now(), key],
  )
  await execRemote(
    `INSERT INTO weblab_audit (feature_key, changed_at, changed_by, field_changed, old_value, new_value)
     VALUES (?, ?, 'admin-script', 'kill_switch', ?, '1')`,
    [key, now(), oldVal],
  )
  console.log(`[weblab] kill switch ON for ${key}`)
}

async function revive(key: string): Promise<void> {
  await execRemote(
    `UPDATE weblab_features SET kill_switch = 0, updated_at = ? WHERE feature_key = ?`,
    [now(), key],
  )
  await execRemote(
    `INSERT INTO weblab_audit (feature_key, changed_at, changed_by, field_changed, old_value, new_value)
     VALUES (?, ?, 'admin-script', 'kill_switch', '1', '0')`,
    [key, now()],
  )
  console.log(`[weblab] kill switch OFF for ${key}`)
}

async function status(key?: string): Promise<void> {
  let rows: Record<string, unknown>[]
  if (key) {
    rows = await queryRemote(
      `SELECT feature_key, description, kill_switch, default_treatment, rollout_state, ramp_bp
       FROM weblab_features WHERE feature_key = ?`,
      [key],
    )
  } else {
    rows = await queryRemote(
      `SELECT feature_key, description, kill_switch, default_treatment, rollout_state, ramp_bp
       FROM weblab_features ORDER BY feature_key`,
    )
  }
  if (rows.length === 0) {
    console.log(key ? `[weblab] unknown feature: ${key}` : '[weblab] no features found')
    return
  }
  for (const r of rows) {
    const ks = r.kill_switch === 1 ? ' [KILLED]' : ''
    console.log(`${r.feature_key}${ks}`)
    console.log(`  description:  ${r.description}`)
    console.log(`  default:      ${r.default_treatment}  state: ${r.rollout_state}  ramp: ${r.ramp_bp}bp`)
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const args = process.argv.slice(2)
if (args.length === 0) usage()

const cmd = args[0]
switch (cmd) {
  case 'override': {
    const sub = args[1]
    if (sub === 'add' && args.length >= 5) {
      await overrideAdd(args[2], args[3], args[4])
    } else if (sub === 'revoke' && args.length >= 4) {
      await overrideRevoke(args[2], args[3])
    } else if (sub === 'list' && args.length >= 3) {
      await overrideList(args[2])
    } else {
      usage()
    }
    break
  }
  case 'kill':   await kill(args[1] ?? usage()); break
  case 'revive': await revive(args[1] ?? usage()); break
  case 'status': await status(args[1]); break
  default: usage()
}
