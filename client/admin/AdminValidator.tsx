/**
 * Admin content validator review page — /admin/validator
 *
 * Shows:
 *   - Summary tile (total items, verified, in-progress, flagged, auto-fixes)
 *   - Human review queue with accept/keep/edit actions
 *   - Recent auto-fixes log
 *   - Backfill trigger button
 *
 * Gated server-side by ADMIN_USER_IDS; this page assumes the user is admin
 * (the API returns 404 for non-admins).
 *
 * Icon rule: Lucide SVGs only. No emoji. 16px+ form controls.
 */

import { useCallback, useEffect, useState } from 'react'

// ---- Types ----

interface ValidatorSummary {
  total_items: number
  verified: number
  in_progress: number
  human_review_flagged: number
  auto_fixes_applied: number
}

interface ReviewItem {
  item_kind: string
  item_key: string
  field_name: string
  flip_flop_count: number
  total_passes: number
  last_verdict: string | null
  last_checked_at: number | null
  latest_original: string | null
  latest_corrected: string | null
  latest_issues: string | null
  review_action: string | null
}

interface RecentFix {
  item_kind: string
  item_key: string
  field_name: string
  original_value: string | null
  corrected_value: string | null
  checked_at: number
  model: string
}

interface ValidatorData {
  summary: ValidatorSummary
  human_review_queue: ReviewItem[]
  recent_fixes: RecentFix[]
}

interface BackfillResult {
  total: number
  checked: number
  auto_fixed: number
  routed_to_review: number
  errors: number
  cost_estimate_usd: number
}

// ---- Icon helpers (Lucide-style inline SVG) ----

const CheckIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const XIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

const EditIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
)

const RefreshIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
)

// ---- Styles ----

const styles: Record<string, React.CSSProperties> = {
  page: {
    maxWidth: '900px',
    margin: '0 auto',
    padding: '32px 16px',
    fontFamily: 'var(--font-sans)',
    color: 'inherit',
  },
  heading: {
    fontSize: '22px',
    fontWeight: 600,
    marginBottom: '24px',
  },
  section: {
    marginBottom: '32px',
  },
  sectionTitle: {
    fontSize: '16px',
    fontWeight: 600,
    marginBottom: '12px',
    color: 'inherit',
    opacity: 0.75,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '12px',
    marginBottom: '24px',
  },
  tile: {
    border: '1px solid',
    borderColor: 'rgba(128,128,128,0.2)',
    borderRadius: '8px',
    padding: '16px',
    textAlign: 'center' as const,
  },
  tileValue: {
    fontSize: '28px',
    fontWeight: 700,
    lineHeight: 1.1,
  },
  tileLabel: {
    fontSize: '12px',
    marginTop: '4px',
    opacity: 0.6,
  },
  card: {
    border: '1px solid',
    borderColor: 'rgba(128,128,128,0.2)',
    borderRadius: '8px',
    padding: '16px',
    marginBottom: '12px',
  },
  itemMeta: {
    fontSize: '12px',
    opacity: 0.6,
    marginBottom: '8px',
    fontFamily: 'var(--font-mono, monospace)',
  },
  fieldRow: {
    display: 'flex',
    gap: '8px',
    marginBottom: '8px',
    flexWrap: 'wrap' as const,
    alignItems: 'flex-start',
  },
  fieldLabel: {
    fontSize: '12px',
    opacity: 0.5,
    minWidth: '80px',
  },
  fieldValue: {
    fontSize: '14px',
    flex: 1,
    minWidth: '200px',
    wordBreak: 'break-word' as const,
  },
  actionRow: {
    display: 'flex',
    gap: '8px',
    marginTop: '12px',
    flexWrap: 'wrap' as const,
  },
  btn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 14px',
    borderRadius: '6px',
    border: '1px solid',
    borderColor: 'rgba(128,128,128,0.3)',
    background: 'transparent',
    cursor: 'pointer',
    fontSize: '14px',
    fontFamily: 'var(--font-sans)',
    color: 'inherit',
  },
  btnPrimary: {
    background: '#2563eb',
    borderColor: '#2563eb',
    color: '#fff',
  },
  btnDanger: {
    background: 'transparent',
    borderColor: 'rgba(128,128,128,0.3)',
  },
  editArea: {
    width: '100%',
    padding: '8px',
    borderRadius: '6px',
    border: '1px solid rgba(128,128,128,0.3)',
    background: 'transparent',
    fontSize: '16px',
    fontFamily: 'var(--font-sans)',
    color: 'inherit',
    minHeight: '60px',
    resize: 'vertical' as const,
    marginTop: '8px',
  },
  passChip: {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '4px',
    fontSize: '12px',
    marginRight: '4px',
    marginBottom: '4px',
  },
  error: {
    color: '#dc2626',
    fontSize: '14px',
    padding: '12px',
    border: '1px solid #dc2626',
    borderRadius: '8px',
  },
}

// ---- ReviewCard ----

interface ReviewCardProps {
  item: ReviewItem
  onAction: () => void
}

function ReviewCard({ item, onAction }: ReviewCardProps) {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState(item.latest_corrected ?? '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const issues = item.latest_issues
    ? (JSON.parse(item.latest_issues) as string[])
    : []

  async function post(endpoint: string, body: object) {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch(`/api/admin/validator/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_kind: item.item_kind,
          item_key: item.item_key,
          field_name: item.field_name,
          ...body,
        }),
      })
      const data = await r.json() as { ok?: boolean; error?: string }
      if (!r.ok) { setMsg(data.error ?? 'Error'); return }
      onAction()
    } catch (e) {
      setMsg(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={styles.card}>
      <div style={styles.itemMeta}>
        {item.item_kind} / {item.item_key} / {item.field_name}
        {' '}·{' '}
        {item.total_passes} pass{item.total_passes !== 1 ? 'es' : ''}
        {item.flip_flop_count > 0 && (
          <span style={{ color: '#f59e0b', marginLeft: '8px' }}>
            flip-flop: {item.flip_flop_count}
          </span>
        )}
      </div>

      <div style={styles.fieldRow}>
        <span style={styles.fieldLabel}>Original</span>
        <span style={styles.fieldValue}>{item.latest_original ?? '—'}</span>
      </div>
      <div style={styles.fieldRow}>
        <span style={styles.fieldLabel}>Proposed</span>
        <span style={styles.fieldValue}>{item.latest_corrected ?? '—'}</span>
      </div>

      {issues.length > 0 && (
        <div style={{ marginBottom: '8px', fontSize: '13px', opacity: 0.7 }}>
          {issues.map((iss, i) => (
            <span key={i} style={{ ...styles.passChip, background: 'rgba(220,38,38,0.12)' }}>
              {iss}
            </span>
          ))}
        </div>
      )}

      {editing && (
        <div>
          <textarea
            style={styles.editArea}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            aria-label="Custom corrected value"
          />
        </div>
      )}

      <div style={styles.actionRow}>
        {!editing && (
          <>
            <button
              style={{ ...styles.btn, ...styles.btnPrimary }}
              onClick={() => post('accept', {})}
              disabled={busy || !item.latest_corrected}
              aria-label="Accept proposed fix"
            >
              <CheckIcon /> Accept fix
            </button>
            <button
              style={styles.btn}
              onClick={() => post('keep', {})}
              disabled={busy}
              aria-label="Keep original value"
            >
              <XIcon /> Keep original
            </button>
            <button
              style={styles.btn}
              onClick={() => setEditing(true)}
              disabled={busy}
              aria-label="Edit then accept"
            >
              <EditIcon /> Edit &amp; accept
            </button>
          </>
        )}
        {editing && (
          <>
            <button
              style={{ ...styles.btn, ...styles.btnPrimary }}
              onClick={() => post('edit', { corrected_value: editValue })}
              disabled={busy || !editValue.trim()}
              aria-label="Submit edited value"
            >
              <CheckIcon /> Submit edit
            </button>
            <button
              style={styles.btn}
              onClick={() => setEditing(false)}
              disabled={busy}
              aria-label="Cancel edit"
            >
              Cancel
            </button>
          </>
        )}
      </div>
      {msg && <div style={{ ...styles.error, marginTop: '8px' }}>{msg}</div>}
    </div>
  )
}

// ---- Main page ----

export default function AdminValidatorPage() {
  const [data, setData] = useState<ValidatorData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [backfillResult, setBackfillResult] = useState<BackfillResult | null>(null)
  const [backfillBusy, setBackfillBusy] = useState(false)
  const [backfillError, setBackfillError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/admin/validator')
      if (!r.ok) {
        const j = await r.json() as { error?: string }
        setError(j.error ?? `HTTP ${r.status}`)
        return
      }
      setData(await r.json() as ValidatorData)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function triggerBackfill() {
    setBackfillBusy(true)
    setBackfillError(null)
    setBackfillResult(null)
    try {
      const r = await fetch('/api/admin/validator/backfill', { method: 'POST' })
      const j = await r.json() as BackfillResult & { error?: string }
      if (!r.ok) { setBackfillError(j.error ?? `HTTP ${r.status}`); return }
      setBackfillResult(j)
      void load()
    } catch (e) {
      setBackfillError(String(e))
    } finally {
      setBackfillBusy(false)
    }
  }

  if (loading) {
    return (
      <div style={styles.page}>
        <p style={{ opacity: 0.6 }}>Loading…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div style={styles.page}>
        <div style={styles.error}>{error}</div>
      </div>
    )
  }

  if (!data) return null
  const { summary, human_review_queue, recent_fixes } = data

  return (
    <div style={styles.page}>
      <h1 style={styles.heading}>Content Validator</h1>

      {/* Summary tiles */}
      <section style={styles.section}>
        <div style={styles.summaryGrid}>
          <div style={styles.tile}>
            <div style={styles.tileValue}>{summary.total_items}</div>
            <div style={styles.tileLabel}>Total items</div>
          </div>
          <div style={styles.tile}>
            <div style={{ ...styles.tileValue, color: '#16a34a' }}>{summary.verified}</div>
            <div style={styles.tileLabel}>Verified</div>
          </div>
          <div style={styles.tile}>
            <div style={styles.tileValue}>{summary.in_progress}</div>
            <div style={styles.tileLabel}>In progress</div>
          </div>
          <div style={styles.tile}>
            <div style={{ ...styles.tileValue, color: '#d97706' }}>
              {summary.human_review_flagged}
            </div>
            <div style={styles.tileLabel}>Needs review</div>
          </div>
          <div style={styles.tile}>
            <div style={styles.tileValue}>{summary.auto_fixes_applied}</div>
            <div style={styles.tileLabel}>Auto-fixed</div>
          </div>
        </div>
      </section>

      {/* Backfill */}
      <section style={styles.section}>
        <div style={styles.sectionTitle}>Backfill</div>
        <p style={{ fontSize: '14px', opacity: 0.7, marginBottom: '12px' }}>
          Run all unchecked items through the validator (up to 200). One-time
          operation; throttled to avoid rate limits. May take several minutes.
        </p>
        <button
          style={{ ...styles.btn, ...styles.btnPrimary }}
          onClick={triggerBackfill}
          disabled={backfillBusy}
          aria-label="Trigger backfill"
        >
          <RefreshIcon />
          {backfillBusy ? 'Running…' : 'Run backfill'}
        </button>
        {backfillResult && (
          <div style={{ marginTop: '12px', fontSize: '14px' }}>
            <strong>Result:</strong> {backfillResult.checked} checked,{' '}
            {backfillResult.auto_fixed} auto-fixed,{' '}
            {backfillResult.routed_to_review} to review,{' '}
            {backfillResult.errors} errors.{' '}
            Estimated cost: ${backfillResult.cost_estimate_usd.toFixed(4)} USD.
            {backfillResult.total > 200 && (
              <span style={{ opacity: 0.6 }}>
                {' '}({backfillResult.total - 200} items remain unchecked)
              </span>
            )}
          </div>
        )}
        {backfillError && <div style={{ ...styles.error, marginTop: '8px' }}>{backfillError}</div>}
      </section>

      {/* Human review queue */}
      <section style={styles.section}>
        <div style={styles.sectionTitle}>
          Human review ({human_review_queue.length})
        </div>
        {human_review_queue.length === 0 ? (
          <p style={{ fontSize: '14px', opacity: 0.6 }}>No items pending review.</p>
        ) : (
          human_review_queue.map((item, i) => (
            <ReviewCard
              key={`${item.item_kind}:${item.item_key}:${item.field_name}:${i}`}
              item={item}
              onAction={load}
            />
          ))
        )}
      </section>

      {/* Recent auto-fixes */}
      <section style={styles.section}>
        <div style={styles.sectionTitle}>
          Recent auto-fixes ({recent_fixes.length})
        </div>
        {recent_fixes.length === 0 ? (
          <p style={{ fontSize: '14px', opacity: 0.6 }}>No auto-fixes yet.</p>
        ) : (
          recent_fixes.map((fix, i) => (
            <div key={i} style={{ ...styles.card, opacity: 0.85 }}>
              <div style={styles.itemMeta}>
                {fix.item_kind} / {fix.item_key} / {fix.field_name}
                {' '}·{' '}
                {new Date(fix.checked_at * 1000).toLocaleDateString()}
              </div>
              <div style={styles.fieldRow}>
                <span style={styles.fieldLabel}>Before</span>
                <span style={{ ...styles.fieldValue, opacity: 0.6, textDecoration: 'line-through' }}>
                  {fix.original_value ?? '—'}
                </span>
              </div>
              <div style={styles.fieldRow}>
                <span style={styles.fieldLabel}>After</span>
                <span style={{ ...styles.fieldValue, color: '#16a34a' }}>
                  {fix.corrected_value ?? '—'}
                </span>
              </div>
            </div>
          ))
        )}
      </section>

      <div style={{ marginTop: '24px' }}>
        <button style={styles.btn} onClick={load} aria-label="Refresh">
          <RefreshIcon /> Refresh
        </button>
      </div>
    </div>
  )
}
