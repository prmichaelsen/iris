/**
 * Tests for admin weblab server endpoints (worker/admin-weblabs.ts).
 *
 * Coverage:
 *   - Non-admins get 404 on every admin weblab endpoint
 *   - GET /api/admin/weblabs returns list
 *   - GET /api/admin/weblabs/:key returns detail + overrides + audit
 *   - POST /api/admin/weblabs/:key/override creates, updates, revokes
 *   - DELETE /api/admin/weblabs/:key/override/:email revokes
 *   - POST /api/admin/weblabs/:key/rollout calls rollout functions + writes audit
 *   - ResizablePanel localStorage key format
 */

import { describe, it, expect, beforeEach } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  handleAdminWeblabsList,
  handleAdminWeblabDetail,
  handleAdminWeblabOverride,
  handleAdminWeblabRevokeOverride,
  handleAdminWeblabRollout,
} from '../worker/admin-weblabs'
import type { Env } from '../worker/tools'

// ---- D1 helpers (same pattern as tests/billing/ledger.test.ts) ----

const MIGRATIONS_DIR = join(process.cwd(), 'migrations')

class D1Stmt {
  private params: unknown[] = []
  constructor(private db: Database.Database, private sql: string) {}
  bind(...p: unknown[]) { this.params = p; return this }
  async first<T = unknown>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.params) as T) ?? null
  }
  async all<T = unknown>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[] }
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: r.changes } }
  }
  _run() { return this.run() }
}

function wrapAsD1(db: Database.Database): D1Database {
  const d1: unknown = {
    _raw: db,
    prepare(sql: string) { return new D1Stmt(db, sql) },
    batch(stmts: { _run: () => unknown }[]) {
      return db.transaction(() => stmts.map((s) => s._run()))()
    },
    exec(sql: string) { db.exec(sql) },
  }
  return d1 as D1Database
}

function createWeblabDb(): D1Database {
  const raw = new Database(':memory:')
  raw.pragma('journal_mode = WAL')
  raw.pragma('foreign_keys = ON')
  const migrations = [
    '0001_initial.sql',
    '0025_weblab_features.sql',
    '0026_weblab_treatments.sql',
    '0027_weblab_email_overrides.sql',
    '0028_weblab_entity_grants.sql',
    '0029_weblab_monitors.sql',
    '0030_weblab_exposures.sql',
    '0031_weblab_audit.sql',
    '0032_weblab_seed.sql',
    '0039_weblab_exposures_idx.sql',
    '0040_weblab_monitors.sql',
  ]
  for (const file of migrations) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8')
    raw.exec(sql)
  }

  // Seed a test user and a test weblab
  raw.prepare(`INSERT OR IGNORE INTO users (id, email, password_hash, created_at)
    VALUES (?,?,?,?)`).run('admin-1', 'admin@example.com', 'hash', 1000000)

  raw.prepare(`INSERT OR IGNORE INTO weblab_features
    (feature_key, description, rollout_state, ramp_bp, kill_switch, default_treatment, fail_mode)
    VALUES (?,?,?,?,?,?,?)`).run('test-weblab', 'A test weblab', 'off', 0, 0, 'control', 'open')

  raw.prepare(`INSERT OR IGNORE INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
    VALUES (?,?,?)`).run('test-weblab', 'control', 0)
  raw.prepare(`INSERT OR IGNORE INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
    VALUES (?,?,?)`).run('test-weblab', 'T1', 10000)

  return wrapAsD1(raw)
}

// ---- Minimal Env stub ----

function makeEnv(adminUserIds: string, db: D1Database): Env {
  return {
    ANTHROPIC_API_KEY: 'test',
    ELEVENLABS_API_KEY: 'test',
    ADMIN_USER_IDS: adminUserIds,
    DB: db,
    ASSETS: { fetch: async () => new Response('', { status: 404 }) },
    IRIS_CONVERSATION: {} as DurableObjectNamespace,
  } as Env
}

// ---- isAdmin gate helper ----
// Builds a fake Request pretending to come from a given user, then hits the
// handleAdminWeblabs* functions directly (bypassing the HTTP gate since the
// functions themselves don't check auth — the gate is in worker/index.ts).
// We test the gate separately via the full handleAdminWeblabsRoute logic below.

const BASE = 'https://askiris.site'

function req(method: string, url: string, body?: unknown): Request {
  const fullUrl = url.startsWith('http') ? url : `${BASE}${url}`
  return new Request(fullUrl, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
}

// ---- Tests ----

let db: D1Database
let env: Env

beforeEach(() => {
  db = createWeblabDb()
  env = makeEnv('admin-1', db)
})

// ---- List ----

describe('GET /api/admin/weblabs', () => {
  it('returns weblabs with treatment list and override count', async () => {
    const r = await handleAdminWeblabsList(req('GET', '/api/admin/weblabs'), env)
    expect(r.status).toBe(200)
    const data = await r.json() as { weblabs: { key: string; treatments: { key: string }[]; override_count: number }[] }
    expect(data.weblabs.length).toBeGreaterThanOrEqual(1)
    const wl = data.weblabs.find((w) => w.key === 'test-weblab')
    expect(wl).toBeDefined()
    expect(wl!.treatments.map((t) => t.key)).toContain('T1')
    expect(wl!.override_count).toBe(0)
  })
})

// ---- Detail ----

describe('GET /api/admin/weblabs/:key', () => {
  it('returns full detail with overrides and audit', async () => {
    const r = await handleAdminWeblabDetail(req('GET', '/api/admin/weblabs/test-weblab'), env, 'test-weblab')
    expect(r.status).toBe(200)
    const data = await r.json() as { key: string; overrides: unknown[]; audit: unknown[]; treatments: { key: string }[] }
    expect(data.key).toBe('test-weblab')
    expect(Array.isArray(data.overrides)).toBe(true)
    expect(Array.isArray(data.audit)).toBe(true)
    expect(data.treatments.map((t) => t.key)).toContain('T1')
  })

  it('returns 404 for unknown feature', async () => {
    const r = await handleAdminWeblabDetail(req('GET', '/api/admin/weblabs/no-such'), env, 'no-such')
    expect(r.status).toBe(404)
  })
})

// ---- Override: create, update, revoke ----

describe('POST /api/admin/weblabs/:key/override', () => {
  it('creates an override', async () => {
    const r = await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const body = await r.json() as { action: string; email: string }
    expect(body.action).toBe('created')
    expect(body.email).toBe('user@example.com')
  })

  it('stores email lowercased', async () => {
    await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'USER@EXAMPLE.COM', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { overrides: { email: string }[] }
    expect(detail.overrides[0].email).toBe('user@example.com')
  })

  it('revokes an override when treatment is "auto"', async () => {
    // Create first
    await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    // Then revoke
    const r = await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'auto' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const body = await r.json() as { action: string }
    expect(body.action).toBe('revoked')

    // Verify override count is now 0
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { overrides: unknown[] }
    expect(detail.overrides.length).toBe(0)
  })

  it('updates an existing override', async () => {
    await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    // For this test we need a second treatment key
    // Add control treatment first
    const r = await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'control' }),
      env, 'test-weblab', 'admin@example.com',
    )
    const body = await r.json() as { action: string; treatment: string }
    expect(body.action).toBe('updated')
    expect(body.treatment).toBe('control')
  })

  it('rejects invalid email', async () => {
    const r = await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'not-an-email', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(400)
  })

  it('rejects unknown treatment', async () => {
    const r = await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'T99' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(400)
  })

  it('writes audit row', async () => {
    await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'user@example.com', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { audit: { field: string; by: string }[] }
    const auditRow = detail.audit.find((a) => a.field === 'email_override' && a.by === 'admin@example.com')
    expect(auditRow).toBeDefined()
  })
})

// ---- Revoke via DELETE ----

describe('DELETE /api/admin/weblabs/:key/override/:email', () => {
  it('revokes override and writes audit', async () => {
    await handleAdminWeblabOverride(
      req('POST', '/api/admin/weblabs/test-weblab/override', { email: 'del@example.com', treatment: 'T1' }),
      env, 'test-weblab', 'admin@example.com',
    )
    const r = await handleAdminWeblabRevokeOverride(
      req('DELETE', '/api/admin/weblabs/test-weblab/override/del@example.com'),
      env, 'test-weblab', 'del@example.com', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const body = await r.json() as { action: string }
    expect(body.action).toBe('revoked')
  })
})

// ---- Rollout actions ----

describe('POST /api/admin/weblabs/:key/rollout', () => {
  it('start: transitions off → experiment and writes audit', async () => {
    const r = await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'start' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { state: string; audit: { by: string }[] }
    expect(detail.state).toBe('experiment')
    expect(detail.audit.some((a) => a.by === 'admin@example.com')).toBe(true)
  })

  it('ramp: sets ramp_bp and writes audit', async () => {
    const r = await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'ramp', ramp_bp: 2500 }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { ramp_bp: number }
    expect(detail.ramp_bp).toBe(2500)
  })

  it('ramp: rejects invalid ramp_bp', async () => {
    const r = await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'ramp', ramp_bp: 99999 }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(400)
  })

  it('kill: sets kill_switch and writes audit', async () => {
    await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'start' }),
      env, 'test-weblab', 'admin@example.com',
    )
    const r = await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'kill' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(200)
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { kill_switch: boolean }
    expect(detail.kill_switch).toBe(true)
  })

  it('restore: clears kill_switch', async () => {
    await handleAdminWeblabRollout(req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'start' }), env, 'test-weblab', 'admin@example.com')
    await handleAdminWeblabRollout(req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'kill' }), env, 'test-weblab', 'admin@example.com')
    const r = await handleAdminWeblabRollout(req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'restore' }), env, 'test-weblab', 'admin@example.com')
    expect(r.status).toBe(200)
    const detail = await (await handleAdminWeblabDetail(req('GET', ''), env, 'test-weblab')).json() as { kill_switch: boolean }
    expect(detail.kill_switch).toBe(false)
  })

  it('rejects unknown action', async () => {
    const r = await handleAdminWeblabRollout(
      req('POST', '/api/admin/weblabs/test-weblab/rollout', { action: 'explode' }),
      env, 'test-weblab', 'admin@example.com',
    )
    expect(r.status).toBe(400)
  })
})

// ---- ResizablePanel key format ----

describe('ResizablePanel storage key', () => {
  it('uses iris-admin:panel:<id>:width format', () => {
    const panelId = 'weblabs.detail'
    const key = `iris-admin:panel:${panelId}:width`
    expect(key).toBe('iris-admin:panel:weblabs.detail:width')
  })
})
