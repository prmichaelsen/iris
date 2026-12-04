#!/usr/bin/env tsx
/**
 * Weblab v2 admin script — iris.
 * S-WLv2-8: full command set.
 *
 * Usage: tsx scripts/weblab.ts <command> [args]
 *
 * Feature lifecycle:
 *   create   <key> <description> [--fail_mode=closed|open]
 *                                [--default_treatment=control]
 *                                [--treatments=control:0,T1:10000]
 *   status   [key]
 *   kill     <key>
 *   revive   <key>
 *
 * Email overrides:
 *   override add    <key> <email> <treatment>
 *   override revoke <key> <email>
 *   override list   <key>
 *
 * Entity grants:
 *   grant add    <key> user|business <id> <treatment>
 *   grant revoke <key> user|business <id>
 *   grant list   <key>
 *
 * Scheduled rollout:
 *   rollout start   <key>
 *   rollout pause   <key>
 *   rollout resume  <key>
 *   rollout launch  <key>
 *   rollout reset   <key>
 *   rollout status  [key]
 *
 * Manual ramp:
 *   ramp set <key> <bp>   (0–10000 basis points)
 *
 * Env vars required: CLOUDFLARE_API_TOKEN
 * Optional:          CLOUDFLARE_ACCOUNT_ID (defaults to iris account)
 */

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID ?? '5be58dbe7a541bafc437b00e87457249'
const DB_ID      = 'b321796f-e099-42cd-8add-54502dd65da3'

// ---------------------------------------------------------------------------
// D1 REST API helpers
// ---------------------------------------------------------------------------

async function queryRemote(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!token) throw new Error('CLOUDFLARE_API_TOKEN required')
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DB_ID}/query`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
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

function isoNow() { return new Date().toISOString() }
function isoPlus(ms: number) { return new Date(Date.now() + ms).toISOString() }
const H24 = 24 * 60 * 60 * 1000
const H48 = 48 * 60 * 60 * 1000

async function emitAudit(
  key: string, by: string, field: string, old_: string | null, new_: string | null,
) {
  await execRemote(
    `INSERT INTO weblab_audit (feature_key,changed_at,changed_by,field_changed,old_value,new_value)
     VALUES (?,?,?,?,?,?)`,
    [key, isoNow(), by, field, old_, new_],
  )
}

function usage(): never {
  console.log(`weblab admin — iris

Feature lifecycle:
  create   <key> <description> [--fail_mode=closed|open]
                               [--default_treatment=control]
                               [--treatments=control:0,T1:10000]
  status   [key]
  kill     <key>
  revive   <key>

Email overrides:
  override add    <key> <email> <treatment>
  override revoke <key> <email>
  override list   <key>

Entity grants:
  grant add    <key> user|business <id> <treatment>
  grant revoke <key> user|business <id>
  grant list   <key>

Scheduled rollout:
  rollout start   <key>
  rollout pause   <key>
  rollout resume  <key>
  rollout launch  <key>
  rollout reset   <key>
  rollout status  [key]

Manual ramp:
  ramp set <key> <bp>   (0–10000 basis points)`)
  process.exit(1)
}

function parseFlag(args: string[], name: string, def: string): string {
  const f = args.find(a => a.startsWith(`--${name}=`))
  return f ? f.slice(name.length + 3) : def
}

// ---------------------------------------------------------------------------
// Feature lifecycle
// ---------------------------------------------------------------------------

async function cmdCreate(args: string[]): Promise<void> {
  if (args.length < 2) usage()
  const [key, description, ...rest] = args
  const failMode = parseFlag(rest, 'fail_mode', 'closed')
  const defaultTreatment = parseFlag(rest, 'default_treatment', 'control')
  const treatmentsStr = parseFlag(rest, 'treatments', 'control:0,T1:10000')
  const treatments = treatmentsStr.split(',').map(t => {
    const [k, bp] = t.split(':')
    return { key: k, bp: parseInt(bp, 10) || 0 }
  })
  const now = isoNow()
  await execRemote(
    `INSERT INTO weblab_features (feature_key,description,fail_mode,default_treatment,rollout_state,created_at,updated_at)
     VALUES (?,?,?,?,'off',?,?)`,
    [key, description, failMode, defaultTreatment, now, now],
  )
  for (const t of treatments) {
    await execRemote(
      `INSERT INTO weblab_treatments (feature_key,treatment_key,allocation_bp) VALUES (?,?,?)`,
      [key, t.key, t.bp],
    )
  }
  await emitAudit(key, 'admin-script', 'feature_created', null, key)
  console.log(`[weblab] created: ${key} (fail_mode=${failMode}, default=${defaultTreatment})`)
  for (const t of treatments) {
    console.log(`  treatment ${t.key}: ${t.bp}bp`)
  }
}

async function cmdStatus(key?: string): Promise<void> {
  let rows: Record<string, unknown>[]
  if (key) {
    rows = await queryRemote(
      `SELECT f.feature_key, f.description, f.kill_switch, f.default_treatment,
              f.rollout_state, f.ramp_bp, f.rollout_step_index,
              f.rollout_next_step_at,
              GROUP_CONCAT(t.treatment_key || ':' || t.allocation_bp) AS treatments
       FROM weblab_features f
       LEFT JOIN weblab_treatments t ON t.feature_key = f.feature_key
       WHERE f.feature_key = ? GROUP BY f.feature_key`,
      [key],
    )
  } else {
    rows = await queryRemote(
      `SELECT f.feature_key, f.description, f.kill_switch, f.default_treatment,
              f.rollout_state, f.ramp_bp, f.rollout_step_index,
              f.rollout_next_step_at,
              GROUP_CONCAT(t.treatment_key || ':' || t.allocation_bp) AS treatments
       FROM weblab_features f
       LEFT JOIN weblab_treatments t ON t.feature_key = f.feature_key
       GROUP BY f.feature_key ORDER BY f.feature_key`,
    )
  }
  if (rows.length === 0) {
    console.log(key ? `[weblab] unknown feature: ${key}` : '[weblab] no features found')
    return
  }
  for (const r of rows) {
    const ks = r.kill_switch === 1 ? ' [KILLED]' : ''
    console.log(`${r.feature_key}${ks}`)
    console.log(`  description: ${r.description}`)
    console.log(`  default: ${r.default_treatment}  state: ${r.rollout_state}  ramp: ${r.ramp_bp}bp  step: ${r.rollout_step_index}`)
    if (r.rollout_next_step_at) console.log(`  next_step_at: ${r.rollout_next_step_at}`)
    if (r.treatments) console.log(`  treatments: ${r.treatments}`)
  }
}

async function cmdKill(key: string): Promise<void> {
  const before = await queryRemote('SELECT kill_switch FROM weblab_features WHERE feature_key=?', [key])
  const old_ = String((before[0] as Record<string, unknown>)?.kill_switch ?? '0')
  await execRemote(
    `UPDATE weblab_features SET kill_switch=1, updated_at=? WHERE feature_key=?`,
    [isoNow(), key],
  )
  await emitAudit(key, 'admin-script', 'kill_switch', old_, '1')
  console.log(`[weblab] kill switch ON for ${key}`)
}

async function cmdRevive(key: string): Promise<void> {
  await execRemote(
    `UPDATE weblab_features SET kill_switch=0, rollout_state='off', updated_at=? WHERE feature_key=?`,
    [isoNow(), key],
  )
  await emitAudit(key, 'admin-script', 'kill_switch', '1', '0')
  await emitAudit(key, 'admin-script', 'rollout_state', 'killed', 'off')
  console.log(`[weblab] kill switch OFF for ${key}`)
}

// ---------------------------------------------------------------------------
// Email overrides
// ---------------------------------------------------------------------------

async function cmdOverrideAdd(key: string, email: string, treatment: string): Promise<void> {
  const lc = email.toLowerCase()
  await execRemote(
    `INSERT INTO weblab_email_overrides (feature_key,email,treatment,created_by,created_at)
     VALUES (?,?,?,'admin-script',?)
     ON CONFLICT (feature_key,email) WHERE revoked_at IS NULL
     DO UPDATE SET treatment=excluded.treatment, created_at=excluded.created_at`,
    [key, lc, treatment, isoNow()],
  )
  await emitAudit(key, 'admin-script', 'email_override', null, `${lc}=${treatment}`)
  console.log(`[weblab] override added: ${key} ${lc} → ${treatment}`)
}

async function cmdOverrideRevoke(key: string, email: string): Promise<void> {
  const lc = email.toLowerCase()
  await execRemote(
    `UPDATE weblab_email_overrides SET revoked_at=?
     WHERE feature_key=? AND email=? AND revoked_at IS NULL`,
    [isoNow(), key, lc],
  )
  await emitAudit(key, 'admin-script', 'email_override_revoked', lc, null)
  console.log(`[weblab] override revoked: ${key} ${lc}`)
}

async function cmdOverrideList(key: string): Promise<void> {
  const rows = await queryRemote(
    `SELECT email,treatment,created_by,created_at FROM weblab_email_overrides
     WHERE feature_key=? AND revoked_at IS NULL ORDER BY created_at DESC`,
    [key],
  )
  if (rows.length === 0) { console.log(`[weblab] no active overrides for ${key}`); return }
  console.log(`[weblab] active overrides for ${key}:`)
  for (const r of rows) console.log(`  ${r.email}  →  ${r.treatment}  (by ${r.created_by} at ${r.created_at})`)
}

// ---------------------------------------------------------------------------
// Entity grants
// ---------------------------------------------------------------------------

async function cmdGrantAdd(
  key: string, entityType: string, entityId: string, treatment: string,
): Promise<void> {
  if (entityType !== 'user' && entityType !== 'business') usage()
  const now = isoNow()
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  await execRemote(
    `INSERT INTO weblab_entity_grants
       (id,feature_key,entity_type,entity_id,treatment,created_at,created_by)
     VALUES (?,?,?,?,?,?,'admin-script')
     ON CONFLICT (feature_key,entity_type,entity_id) WHERE revoked_at IS NULL
     DO UPDATE SET treatment=excluded.treatment, created_at=excluded.created_at`,
    [id, key, entityType, entityId, treatment, now],
  )
  await emitAudit(key, 'admin-script', 'entity_grant', null, `${entityType}:${entityId}=${treatment}`)
  console.log(`[weblab] grant added: ${key} ${entityType}/${entityId} → ${treatment}`)
}

async function cmdGrantRevoke(key: string, entityType: string, entityId: string): Promise<void> {
  if (entityType !== 'user' && entityType !== 'business') usage()
  await execRemote(
    `UPDATE weblab_entity_grants SET revoked_at=?, revoked_by='admin-script'
     WHERE feature_key=? AND entity_type=? AND entity_id=? AND revoked_at IS NULL`,
    [isoNow(), key, entityType, entityId],
  )
  await emitAudit(key, 'admin-script', 'entity_grant_revoked', `${entityType}:${entityId}`, null)
  console.log(`[weblab] grant revoked: ${key} ${entityType}/${entityId}`)
}

async function cmdGrantList(key: string): Promise<void> {
  const rows = await queryRemote(
    `SELECT entity_type,entity_id,treatment,created_by,created_at FROM weblab_entity_grants
     WHERE feature_key=? AND revoked_at IS NULL ORDER BY created_at DESC`,
    [key],
  )
  if (rows.length === 0) { console.log(`[weblab] no active grants for ${key}`); return }
  console.log(`[weblab] active grants for ${key}:`)
  for (const r of rows) console.log(`  ${r.entity_type}/${r.entity_id}  →  ${r.treatment}  (by ${r.created_by} at ${r.created_at})`)
}

// ---------------------------------------------------------------------------
// Rollout commands
// ---------------------------------------------------------------------------

async function cmdRolloutStart(key: string): Promise<void> {
  const row = await queryRemote('SELECT rollout_state FROM weblab_features WHERE feature_key=?', [key])
  const state = (row[0] as Record<string, unknown>)?.rollout_state
  if (state !== 'off') throw new Error(`start: state must be 'off', got '${state}'`)
  const now = isoNow()
  await execRemote(
    `UPDATE weblab_features SET rollout_state='experiment', rollout_step_index=0,
       ramp_bp=100, rollout_started_at=?, rollout_next_step_at=?, updated_at=?
     WHERE feature_key=?`,
    [now, isoPlus(H24), now, key],
  )
  await emitAudit(key, 'admin-script', 'rollout_state', 'off', 'experiment')
  console.log(`[weblab] rollout started: ${key} (experiment step 0, ramp=1%, next step in 24h)`)
}

async function cmdRolloutPause(key: string): Promise<void> {
  const row = await queryRemote('SELECT rollout_state FROM weblab_features WHERE feature_key=?', [key])
  const state = String((row[0] as Record<string, unknown>)?.rollout_state ?? '')
  if (!['experiment', 'launch'].includes(state)) throw new Error(`pause: state must be experiment or launch, got '${state}'`)
  await execRemote(
    `UPDATE weblab_features SET rollout_state='paused', rollout_next_step_at=NULL, updated_at=?
     WHERE feature_key=?`,
    [isoNow(), key],
  )
  await emitAudit(key, 'admin-script', 'rollout_state', state, 'paused')
  console.log(`[weblab] rollout paused: ${key}`)
}

async function cmdRolloutResume(key: string): Promise<void> {
  const row = await queryRemote('SELECT rollout_state FROM weblab_features WHERE feature_key=?', [key])
  const state = String((row[0] as Record<string, unknown>)?.rollout_state ?? '')
  if (state !== 'paused') throw new Error(`resume: state must be 'paused', got '${state}'`)
  const audit = await queryRemote(
    `SELECT new_value FROM weblab_audit
     WHERE feature_key=? AND field_changed='rollout_state'
       AND new_value IN ('experiment','launch')
     ORDER BY changed_at DESC LIMIT 1`,
    [key],
  )
  const prior = String((audit[0] as Record<string, unknown>)?.new_value ?? 'experiment')
  const interval = prior === 'launch' ? H48 : H24
  const now = isoNow()
  await execRemote(
    `UPDATE weblab_features SET rollout_state=?, rollout_next_step_at=?, updated_at=?
     WHERE feature_key=?`,
    [prior, isoPlus(interval), now, key],
  )
  await emitAudit(key, 'admin-script', 'rollout_state', 'paused', prior)
  console.log(`[weblab] rollout resumed: ${key} → ${prior}`)
}

async function cmdRolloutLaunch(key: string): Promise<void> {
  const row = await queryRemote('SELECT rollout_state FROM weblab_features WHERE feature_key=?', [key])
  const state = String((row[0] as Record<string, unknown>)?.rollout_state ?? '')
  if (state !== 'experiment_hold') throw new Error(`launch: state must be 'experiment_hold', got '${state}'`)
  const now = isoNow()
  await execRemote(
    `UPDATE weblab_features SET rollout_state='launch', rollout_step_index=0,
       rollout_next_step_at=?, updated_at=? WHERE feature_key=?`,
    [isoPlus(H48), now, key],
  )
  await emitAudit(key, 'admin-script', 'rollout_state', 'experiment_hold', 'launch')
  console.log(`[weblab] rollout launched: ${key} (launch step 0, ramp=50%, next step in 48h)`)
}

async function cmdRolloutReset(key: string): Promise<void> {
  const row = await queryRemote('SELECT rollout_state FROM weblab_features WHERE feature_key=?', [key])
  const state = String((row[0] as Record<string, unknown>)?.rollout_state ?? '')
  const now = isoNow()
  await execRemote(
    `UPDATE weblab_features SET rollout_state='off', ramp_bp=0, rollout_step_index=0,
       rollout_started_at=NULL, rollout_next_step_at=NULL, updated_at=?
     WHERE feature_key=?`,
    [now, key],
  )
  await emitAudit(key, 'admin-script', 'rollout_state', state, 'off')
  console.log(`[weblab] rollout reset: ${key} → off`)
}

async function cmdRolloutStatus(key?: string): Promise<void> {
  let rows: Record<string, unknown>[]
  const sql = `SELECT feature_key, rollout_state, rollout_step_index, ramp_bp,
                      rollout_started_at, rollout_next_step_at
               FROM weblab_features${key ? ' WHERE feature_key=?' : ' ORDER BY feature_key'}`
  rows = key ? await queryRemote(sql, [key]) : await queryRemote(sql)
  if (rows.length === 0) {
    console.log(key ? `[weblab] unknown feature: ${key}` : '[weblab] no features found')
    return
  }
  for (const r of rows) {
    console.log(`${r.feature_key}  state=${r.rollout_state}  step=${r.rollout_step_index}  ramp=${r.ramp_bp}bp`)
    if (r.rollout_started_at) console.log(`  started_at: ${r.rollout_started_at}`)
    if (r.rollout_next_step_at) console.log(`  next_step_at: ${r.rollout_next_step_at}`)
  }
}

// ---------------------------------------------------------------------------
// Ramp
// ---------------------------------------------------------------------------

async function cmdRampSet(key: string, bpStr: string): Promise<void> {
  const bp = parseInt(bpStr, 10)
  if (isNaN(bp) || bp < 0 || bp > 10000) throw new Error(`ramp_bp must be 0–10000, got ${bpStr}`)
  const before = await queryRemote('SELECT ramp_bp FROM weblab_features WHERE feature_key=?', [key])
  const old_ = String((before[0] as Record<string, unknown>)?.ramp_bp ?? '0')
  await execRemote(
    `UPDATE weblab_features SET ramp_bp=?, updated_at=? WHERE feature_key=?`,
    [bp, isoNow(), key],
  )
  await emitAudit(key, 'admin-script', 'ramp_bp', old_, String(bp))
  console.log(`[weblab] ramp set: ${key} → ${bp}bp (${(bp / 100).toFixed(1)}%)`)
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2)
if (argv.length === 0) usage()

const cmd = argv[0]
switch (cmd) {
  case 'create':
    await cmdCreate(argv.slice(1)); break

  case 'status':
    await cmdStatus(argv[1]); break

  case 'kill':
    if (!argv[1]) usage()
    await cmdKill(argv[1]); break

  case 'revive':
    if (!argv[1]) usage()
    await cmdRevive(argv[1]); break

  case 'override': {
    const sub = argv[1]
    if (sub === 'add' && argv.length >= 5) await cmdOverrideAdd(argv[2], argv[3], argv[4])
    else if (sub === 'revoke' && argv.length >= 4) await cmdOverrideRevoke(argv[2], argv[3])
    else if (sub === 'list' && argv.length >= 3) await cmdOverrideList(argv[2])
    else usage()
    break
  }

  case 'grant': {
    const sub = argv[1]
    if (sub === 'add' && argv.length >= 6) await cmdGrantAdd(argv[2], argv[3], argv[4], argv[5])
    else if (sub === 'revoke' && argv.length >= 5) await cmdGrantRevoke(argv[2], argv[3], argv[4])
    else if (sub === 'list' && argv.length >= 3) await cmdGrantList(argv[2])
    else usage()
    break
  }

  case 'rollout': {
    const sub = argv[1]
    if (sub === 'start' && argv[2]) await cmdRolloutStart(argv[2])
    else if (sub === 'pause' && argv[2]) await cmdRolloutPause(argv[2])
    else if (sub === 'resume' && argv[2]) await cmdRolloutResume(argv[2])
    else if (sub === 'launch' && argv[2]) await cmdRolloutLaunch(argv[2])
    else if (sub === 'reset' && argv[2]) await cmdRolloutReset(argv[2])
    else if (sub === 'status') await cmdRolloutStatus(argv[2])
    else usage()
    break
  }

  case 'ramp': {
    const sub = argv[1]
    if (sub === 'set' && argv.length >= 4) await cmdRampSet(argv[2], argv[3])
    else usage()
    break
  }

  default:
    usage()
}
