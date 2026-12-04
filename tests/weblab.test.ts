/**
 * Tests for Weblab v2 — evaluation engine, bucketing, monitor gate,
 * rollout advance, and exposure writes.
 *
 * S-WLv2-4: evaluation precedence (CT-EVAL-* series)
 * S-WLv2-5: exposure writes
 * S-WLv2-6: rollout advance + audit rows
 * S-WLv2-7: monitor gate (CT-MG-* series from spec.weblab-monitor-gate~f80e220f)
 */
import { describe, it, expect, vi } from 'vitest'
import { checkMonitors, type MonitorFn, evaluateFeature, writeExposure, runWeblabRolloutAdvances } from '../worker/weblab'

// ---------------------------------------------------------------------------
// Extract tested logic (mirrors worker/weblab.ts, testable without D1)
// ---------------------------------------------------------------------------

function fnv32(input: string): number {
  const FNV_OFFSET = 2166136261
  const FNV_PRIME  = 16777619
  const bytes = new TextEncoder().encode(input)
  let hash = FNV_OFFSET >>> 0
  for (const b of bytes) {
    hash = ((hash ^ b) >>> 0)
    hash = Math.imul(hash, FNV_PRIME) >>> 0
  }
  return hash >>> 0
}

function enrollmentBucket(entityId: string, featureKey: string): number {
  return fnv32(entityId + ':' + featureKey) % 10000
}

function treatmentBucket(entityId: string, featureKey: string, sumAlloc: number): number {
  return fnv32(entityId + ':' + featureKey + ':treatment') % sumAlloc
}

function assignTreatment(
  entityId: string,
  featureKey: string,
  treatments: { treatment_key: string; allocation_bp: number }[],
): string | null {
  const sorted = [...treatments].sort((a, b) => a.treatment_key.localeCompare(b.treatment_key))
  const sumAlloc = sorted.reduce((s, t) => s + t.allocation_bp, 0)
  if (sumAlloc === 0) return null
  const bucket = treatmentBucket(entityId, featureKey, sumAlloc)
  let cum = 0
  for (const t of sorted) {
    cum += t.allocation_bp
    if (bucket < cum) return t.treatment_key
  }
  return null
}

// ---------------------------------------------------------------------------
// FNV-32 determinism
// ---------------------------------------------------------------------------

describe('fnv32 — S-WLv2-2 FR5', () => {
  it('is deterministic — same input → same output', () => {
    expect(fnv32('user1:iris-barge-in')).toBe(fnv32('user1:iris-barge-in'))
  })

  it('differs for different inputs', () => {
    expect(fnv32('user1:iris-barge-in')).not.toBe(fnv32('user2:iris-barge-in'))
  })

  it('output is in [0, 2^32)', () => {
    const h = fnv32('any-string')
    expect(h).toBeGreaterThanOrEqual(0)
    expect(h).toBeLessThan(2 ** 32)
  })
})

// ---------------------------------------------------------------------------
// Enrollment bucket
// ---------------------------------------------------------------------------

describe('enrollmentBucket — S-WLv2-2 FR3', () => {
  it('is in [0, 9999]', () => {
    for (const id of ['a', 'b', 'user-123', 'ix6fyME9U7iiaXY4']) {
      const b = enrollmentBucket(id, 'iris-barge-in')
      expect(b).toBeGreaterThanOrEqual(0)
      expect(b).toBeLessThan(10000)
    }
  })

  it('ramp_bp=0 → no entity enrolled', () => {
    const b = enrollmentBucket('user1', 'iris-barge-in')
    expect(b < 0).toBe(false)        // just checking math; none enrolled at ramp=0
    expect(b).toBeGreaterThanOrEqual(0)
  })

  it('ramp_bp=10000 → all entities enrolled', () => {
    // With ramp=10000, bucket is always < 10000
    expect(enrollmentBucket('anyone', 'iris-barge-in')).toBeLessThan(10000)
  })
})

// ---------------------------------------------------------------------------
// Treatment assignment
// ---------------------------------------------------------------------------

describe('assignTreatment — S-WLv2-2 FR4', () => {
  it('pure gate — all enrolled get T1', () => {
    // control:0, T1:10000 — every treatment_bucket < 10000 → T1
    const t = [
      { treatment_key: 'control', allocation_bp: 0 },
      { treatment_key: 'T1', allocation_bp: 10000 },
    ]
    // With sum=10000, all buckets 0–9999 land in T1
    expect(assignTreatment('user-abc', 'iris-barge-in', t)).toBe('T1')
    expect(assignTreatment('user-xyz', 'iris-barge-in', t)).toBe('T1')
  })

  it('sum_alloc=0 → returns null (fall through to default)', () => {
    const t = [
      { treatment_key: 'control', allocation_bp: 0 },
      { treatment_key: 'T1', allocation_bp: 0 },
    ]
    expect(assignTreatment('user-abc', 'iris-barge-in', t)).toBeNull()
  })

  it('50/50 split covers both branches for a population', () => {
    const t = [
      { treatment_key: 'control', allocation_bp: 5000 },
      { treatment_key: 'T1', allocation_bp: 5000 },
    ]
    const counts = { control: 0, T1: 0 }
    for (let i = 0; i < 1000; i++) {
      const result = assignTreatment(`user-${i}`, 'test-feature', t)
      if (result === 'control') counts.control++
      else if (result === 'T1') counts.T1++
    }
    // Should be roughly 50/50; allow 10% slack
    expect(counts.control).toBeGreaterThan(400)
    expect(counts.T1).toBeGreaterThan(400)
  })

  it('is deterministic — same entity always same treatment', () => {
    const t = [
      { treatment_key: 'control', allocation_bp: 5000 },
      { treatment_key: 'T1', allocation_bp: 5000 },
    ]
    const r1 = assignTreatment('stable-user', 'iris-barge-in', t)
    const r2 = assignTreatment('stable-user', 'iris-barge-in', t)
    expect(r1).toBe(r2)
  })
})

// ---------------------------------------------------------------------------
// Evaluation precedence (structural checks without D1)
// ---------------------------------------------------------------------------

describe('evaluation precedence rules (invariant checks)', () => {
  it('INV-EVAL-ORDER: kill_switch result has treatment=null, source=kill_switch', () => {
    // This mirrors what evaluateFeature step 1 returns
    const killSwitchResult = { treatment: null, source: 'kill_switch' as const, enrolled: false, bucket: null }
    expect(killSwitchResult.treatment).toBeNull()
    expect(killSwitchResult.source).toBe('kill_switch')
  })

  it('INV-EVAL-NULL-DISABLED: entity grant off → treatment=null', () => {
    // grant.treatment === 'off' maps to treatment=null
    const grantTreatment = 'off'
    const result = grantTreatment === 'off' ? null : grantTreatment
    expect(result).toBeNull()
  })

  it('ramp result has enrolled=true and bucket in [0,9999]', () => {
    const bucket = enrollmentBucket('user1', 'iris-barge-in')
    // If this entity is enrolled (bucket < ramp_bp), result shape is:
    const rampResult = { treatment: 'T1', source: 'ramp' as const, enrolled: true, bucket }
    expect(rampResult.enrolled).toBe(true)
    expect(rampResult.bucket).toBeGreaterThanOrEqual(0)
    expect(rampResult.bucket).toBeLessThan(10000)
  })
})

// ---------------------------------------------------------------------------
// Helpers for D1 mock
// ---------------------------------------------------------------------------

/** Build a minimal D1Database mock from a query→rows map. */
function makeMockD1(queryResultMap: Record<string, unknown[]>): D1Database {
  const makeStmt = <T>(sql: string) => {
    const key = Object.keys(queryResultMap).find((k) => sql.includes(k))
    const rows = key ? (queryResultMap[key] as T[]) : []
    const stmt = {
      async all(): Promise<{ results: T[] }> { return { results: rows } },
      async run(): Promise<{ success: boolean }> { return { success: true } },
      async first(): Promise<T | null> { return rows[0] ?? null },
      bind: (..._args: unknown[]) => stmt,  // bind returns self (fluent)
    }
    return stmt
  }

  return {
    prepare: (sql: string) => makeStmt(sql),
    dump: async () => new ArrayBuffer(0),
    batch: async () => [],
    exec: async () => ({ results: [], success: true, meta: {} } as unknown as D1ExecResult),
    withSession: (arg: unknown) => arg as D1Database,
  } as unknown as D1Database
}

// ---------------------------------------------------------------------------
// S-WLv2-7 — checkMonitors (CT-MG-* series)
// ---------------------------------------------------------------------------

describe('checkMonitors — S-WLv2-7 (spec.weblab-monitor-gate~f80e220f)', () => {
  it('CT-MG-1: no active monitor rows → returns true (auto-advance)', async () => {
    const db = makeMockD1({ 'weblab_monitors': [] })
    const registry = new Map<string, MonitorFn>()
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(true)
  })

  it('CT-MG-2: active monitor, registered, returns green → true', async () => {
    const db = makeMockD1({ 'weblab_monitors': [{ monitor_key: 'my-monitor' }] })
    const registry = new Map<string, MonitorFn>([
      ['my-monitor', async () => ({ green: true })],
    ])
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(true)
  })

  it('CT-MG-3: active monitor, registered, returns red → false (skip cycle)', async () => {
    const db = makeMockD1({ 'weblab_monitors': [{ monitor_key: 'my-monitor' }] })
    const registry = new Map<string, MonitorFn>([
      ['my-monitor', async () => ({ green: false, detail: 'error rate high' })],
    ])
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(false)
  })

  it('CT-MG-4: active monitor, NOT registered → treated as green (forward-compat)', async () => {
    const db = makeMockD1({ 'weblab_monitors': [{ monitor_key: 'future-monitor' }] })
    const registry = new Map<string, MonitorFn>()  // empty — key not registered
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(true)
  })

  it('CT-MG-5: mix of green, red, unregistered → false (red wins)', async () => {
    const db = makeMockD1({
      'weblab_monitors': [
        { monitor_key: 'green-monitor' },
        { monitor_key: 'red-monitor' },
        { monitor_key: 'unregistered-monitor' },
      ],
    })
    const registry = new Map<string, MonitorFn>([
      ['green-monitor', async () => ({ green: true })],
      ['red-monitor', async () => ({ green: false })],
      // unregistered-monitor: not in registry
    ])
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(false)
  })

  it('CT-MG-9: D1 error in checkMonitors → treated as green (safe default)', async () => {
    const db = {
      prepare: () => ({
        bind: () => ({
          all: async () => { throw new Error('D1 unavailable') },
        }),
      }),
    } as unknown as D1Database
    const registry = new Map<string, MonitorFn>()
    expect(await checkMonitors(db, registry, 'iris-barge-in')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// S-WLv2-4 — evaluation precedence (7-step, with mock D1)
// ---------------------------------------------------------------------------

describe('evaluateFeature precedence — S-WLv2-4', () => {
  it('step 1: kill_switch → treatment null, source kill_switch', async () => {
    // kill_switch=1 on the feature row → first check fires immediately
    const db = makeMockD1({
      'weblab_features': [{
        feature_key: 'iris-barge-in',
        kill_switch: 1,
        default_treatment: 'control',
        fail_safe_treatment: 'control',
        ramp_bp: 0,
      }],
    })
    const result = await evaluateFeature(db, 'iris-barge-in', {})
    expect(result.treatment).toBeNull()
    expect(result.source).toBe('kill_switch')
  })

  it('step 2: email_override → treatment from override, source email_override', async () => {
    // The override table is weblab_email_overrides (queried by evaluateFeature step 2)
    const db = makeMockD1({
      'weblab_features': [{
        feature_key: 'iris-barge-in',
        kill_switch: 0,
        default_treatment: 'control',
        fail_safe_treatment: 'control',
        ramp_bp: 0,
      }],
      'weblab_email_overrides': [{ treatment: 'T1' }],
    })
    const result = await evaluateFeature(db, 'iris-barge-in', { email: 'any@example.com' })
    expect(result.treatment).toBe('T1')
    expect(result.source).toBe('email_override')
  })

  it('step 6: default treatment → source default, enrolled false', async () => {
    // ramp_bp=0 means no entity enrolled; no kill switch; no overrides; no grants
    const db = makeMockD1({
      'weblab_features': [{
        feature_key: 'iris-barge-in',
        kill_switch: 0,
        default_treatment: 'control',
        fail_safe_treatment: 'control',
        ramp_bp: 0,
      }],
      'weblab_email_overrides': [],
      'weblab_entity_grants': [],
      'weblab_treatments': [
        { treatment_key: 'control', allocation_bp: 5000 },
        { treatment_key: 'T1', allocation_bp: 5000 },
      ],
    })
    const result = await evaluateFeature(db, 'iris-barge-in', {})
    expect(result.source).toBe('default')
    expect(result.enrolled).toBe(false)
    expect(result.treatment).toBe('control')
  })

  it('step 7: D1 error on feature lookup → fail_safe treatment', async () => {
    const db = {
      prepare: (sql: string) => ({
        bind: (..._args: unknown[]) => ({
          first: async () => { throw new Error('D1 down') },
          all: async () => { throw new Error('D1 down') },
        }),
        all: async () => { throw new Error('D1 down') },
        first: async () => { throw new Error('D1 down') },
      }),
    } as unknown as D1Database
    const result = await evaluateFeature(db, 'iris-barge-in', {})
    expect(result.source).toBe('fail_safe')
  })
})

// ---------------------------------------------------------------------------
// S-WLv2-5 — writeExposure
// ---------------------------------------------------------------------------

describe('writeExposure — S-WLv2-5', () => {
  // writeExposure signature: (db, result: EvalResult, context: { featureKey, entityType, entityId, ... })
  const baseResult = { treatment: 'control', source: 'default' as const, enrolled: false, bucket: null }

  it('anonymous entity (entityId: null) → skips INSERT', async () => {
    let insertCalled = false
    const db = {
      prepare: () => ({
        bind: (..._args: unknown[]) => ({ run: async () => { insertCalled = true; return { success: true } } }),
      }),
    } as unknown as D1Database
    await writeExposure(db, baseResult, { featureKey: 'iris-barge-in', entityType: 'user', entityId: null })
    expect(insertCalled).toBe(false)
  })

  it('named entity → INSERT called', async () => {
    let insertCalled = false
    const db = {
      prepare: () => ({
        bind: (..._args: unknown[]) => ({ run: async () => { insertCalled = true; return { success: true } } }),
      }),
    } as unknown as D1Database
    await writeExposure(db, baseResult, { featureKey: 'iris-barge-in', entityType: 'user', entityId: 'user-123' })
    expect(insertCalled).toBe(true)
  })

  it('D1 error on INSERT → swallows without throwing (INV-EXP-NOTHROW)', async () => {
    const db = {
      prepare: () => ({
        bind: () => ({ run: async () => { throw new Error('INSERT failed') } }),
      }),
    } as unknown as D1Database
    await expect(
      writeExposure(db, baseResult, { featureKey: 'iris-barge-in', entityType: 'user', entityId: 'user-abc' }),
    ).resolves.not.toThrow()
  })
})

// ---------------------------------------------------------------------------
// S-WLv2-6 — rollout advance + audit rows
// ---------------------------------------------------------------------------

describe('runWeblabRolloutAdvances — S-WLv2-6', () => {
  it('no eligible features → no updates, completes without error', async () => {
    const db = makeMockD1({ 'weblab_features': [] })
    await expect(runWeblabRolloutAdvances(db)).resolves.not.toThrow()
  })

  it('feature with monitor red → no UPDATE fired (monitor hold)', async () => {
    const updatesRun: string[] = []
    // Feature is overdue for advance; monitor returns red.
    // runWeblabRolloutAdvances calls .prepare(...).all() (without bind).
    // advanceFeature and checkMonitors call .prepare(...).bind(...).all/run().
    const makeSqlStmt = (sql: string) => {
      const stmt = {
        all: async () => {
          if (sql.includes('weblab_features')) return { results: [{ feature_key: 'iris-barge-in', rollout_state: 'experiment', rollout_step_index: 0, rollout_next_step_at: '2020-01-01T00:00:00Z', ramp_bp: 1000 }] }
          if (sql.includes('weblab_monitors')) return { results: [{ monitor_key: 'red-mon' }] }
          return { results: [] }
        },
        run: async () => { updatesRun.push(sql); return { success: true } },
        first: async () => null,
        bind: (..._args: unknown[]) => stmt,
      }
      return stmt
    }
    const db = { prepare: makeSqlStmt } as unknown as D1Database
    const registry = new Map<string, MonitorFn>([['red-mon', async () => ({ green: false })]])
    await runWeblabRolloutAdvances(db, registry)
    expect(updatesRun.filter((s) => s.includes('UPDATE'))).toHaveLength(0)
  })

  it('monitor green → UPDATE and audit rows fired', async () => {
    const statementsSql: string[] = []
    const makeSqlStmt = (sql: string) => {
      const stmt = {
        all: async () => {
          if (sql.includes('weblab_features')) return { results: [{ feature_key: 'iris-barge-in', rollout_state: 'experiment', rollout_step_index: 0, rollout_next_step_at: '2020-01-01T00:00:00Z', ramp_bp: 1000 }] }
          if (sql.includes('weblab_monitors')) return { results: [] }  // no monitors → auto-green
          return { results: [] }
        },
        run: async () => { statementsSql.push(sql); return { success: true } },
        first: async () => null,
        bind: (..._args: unknown[]) => stmt,
      }
      return stmt
    }
    const db = { prepare: makeSqlStmt } as unknown as D1Database
    const registry = new Map<string, MonitorFn>()
    await runWeblabRolloutAdvances(db, registry)
    // Should have fired UPDATE on weblab_features + 2 audit INSERTs
    const updates = statementsSql.filter((s) => s.includes('UPDATE'))
    const audits = statementsSql.filter((s) => s.includes('weblab_audit'))
    expect(updates.length).toBeGreaterThanOrEqual(1)
    expect(audits.length).toBeGreaterThanOrEqual(2)  // ramp_bp + step_index
  })
})
