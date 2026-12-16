import { createPortal } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { callBreakdownText } from './live-call-summary'

// ---- Types (mirror server shapes) ----

interface BillingActivity {
  id: string
  type: 'grant' | 'topup' | 'debit' | 'refund'
  credits: number
  source: string
  conversation_id: string | null
  created_at: number  // unix seconds
  /** iris-live-webrtc: a settled live call's breakdown (Q5). */
  call?: {
    call_seconds: number
    voice_min: number
    silence_min: number
    iris_speaking_s: number
    replies: number
    reply_credits: number
  }
}

interface MonthUsage {
  tts_credits: number
  claude_credits: number
  stt_credits: number
  total_credits: number
}

interface ActivityCounts {
  all: number
  use: number
  top: number
}

interface RollingStats {
  credits_per_exchange:     number
  seconds_per_exchange:     number
  sample_size:              number
  is_fallback:              boolean
  minutes_per_1000_credits: number
  session_sample_size:      number
  real_conversation_ratio:  number
}

// Returned by /api/billing (initial load)
interface BillingData {
  balance: number
  /** Dynamic label: "~N turns · ~N Iris voice minutes" */
  approx_label: string
  /** Pack time labels keyed by pack id — dynamic from server rolling stats */
  pack_labels: Record<string, string>
  stats: RollingStats
  month_usage: MonthUsage
  activity_counts: ActivityCounts
  activity: BillingActivity[]
  next_cursor: number | null
  has_more: boolean
}

// Returned by /api/billing/activity (load-more pages)
interface ActivityPage {
  rows: BillingActivity[]
  next_cursor: number | null
  has_more: boolean
}

// ---- Constants ----

const PACKS = [
  { id: 'pack_1000', credits: '1,000', price: '$10' },
  { id: 'pack_2500', credits: '2,500', price: '$25' },
  { id: 'pack_5000', credits: '5,000', price: '$50' },
] as const

type PackId = 'pack_1000' | 'pack_2500' | 'pack_5000'
type Filter = 'all' | 'use' | 'top'

/** Compute "~N turns · ~X min" label from credits and rolling-stats. */
function creditsToLabel(
  credits: number,
  creditsPerExchange: number,
  minutesPer1000Credits: number,
): string {
  if (credits <= 0) return ''
  const exchanges = Math.round(credits / creditsPerExchange)
  const totalMins = Math.round(credits * minutesPer1000Credits / 1000)
  const timePart  = totalMins < 60
    ? `${totalMins} min`
    : `${Math.floor(totalMins / 60)} hr${totalMins % 60 > 0 ? ` ${totalMins % 60} min` : ''}`
  return `~${exchanges} turns · ~${timePart}`
}

// ---- Time helpers ----

function relativeTime(ts: number): string {
  const now = Date.now()
  const s = (now - ts * 1000) / 1000
  if (s < 60) return 'just now'
  const mi = Math.round(s / 60)
  if (mi < 60) return `${mi} min ago`
  const h = Math.round(mi / 60)
  if (h < 24) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  const dd = Math.round(h / 24)
  if (dd === 1) return 'yesterday'
  if (dd < 7) return `${dd} days ago`
  return new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function exactTime(ts: number): string {
  const d = new Date(ts * 1000)
  const datePart = d.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', second: '2-digit',
  })
  return `${datePart} · ${timePart}`
}

function dayKey(ts: number): string {
  return new Date(ts * 1000).toDateString()
}

function dayLabel(ts: number): string {
  const now = new Date()
  const d = new Date(ts * 1000)
  const nowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dDate = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const diff = Math.round((nowDate.getTime() - dDate.getTime()) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

// ---- Entry categorization ----

function isUsage(row: BillingActivity): boolean {
  return row.type === 'debit'
}

function entryLabel(row: BillingActivity): string {
  if (row.type === 'debit') {
    if (row.source === 'translation') return 'Translation'
    if (row.source === 'stt' || row.source === 'listening') return 'Listening'
    if (row.source === 'tts' || row.source === 'voice') return 'Voice'
    if (row.source === 'live_call') return 'Live call'
    return 'Conversation'
  }
  if (row.source === 'welcome') return 'Welcome credits'
  if (row.source === 'promo') return 'Promo credit'
  if (row.source === 'comp' || row.source === 'auto_comp') return 'Complimentary top-up'
  if (row.type === 'refund') return 'Refund'
  return 'Top-up'
}

function entryTag(row: BillingActivity): string | null {
  if (row.source === 'comp' || row.source === 'auto_comp') return 'COMP'
  if (row.source === 'welcome' || row.source === 'promo') return 'FREE'
  return null
}

function entrySub(row: BillingActivity): string | null {
  if (row.type === 'refund') {
    const dollars = (Math.abs(row.credits) / 100).toFixed(2)
    return `$${dollars} returned to card`
  }
  // Paid top-ups: show dollar amount + pack label (exclude comp/auto_comp)
  if (row.type === 'topup' && !['comp', 'auto_comp'].includes(row.source)) {
    const dollars = (Math.abs(row.credits) / 100).toFixed(2)
    if (row.source === 'pack_1000') return `$${dollars} · 1,000-credit pack`
    if (row.source === 'pack_2500') return `$${dollars} · 2,500-credit pack`
    if (row.source === 'pack_5000') return `$${dollars} · 5,000-credit pack`
    return `$${dollars} · custom amount`  // source === 'custom' or legacy 'stripe'
  }
  return null
}

function fmtCredits(c: number): string {
  const abs = Math.round(Math.abs(c)).toLocaleString()
  if (c > 0) return '+' + abs
  if (c < 0) return '−' + abs  // true minus −
  return '0'
}

// ---- Minutes-estimation explainer ----

export const MINUTES_EXPLAINER_TITLE = 'How minutes are estimated'
export const MINUTES_EXPLAINER_BODY =
  "Minutes count only the time Iris spends speaking. Time you spend " +
  "thinking, pausing or talking isn't counted, so a real session lasts " +
  "longer than the minutes shown. Credits pay for Iris's replies, her " +
  "voice, and understanding what you say."

/**
 * iris-live-webrtc unit 2: live calls are charged by call time as well as
 * replies (design.iris-live-webrtc~dd89c0cf, Q2). Shown only to learners
 * in the iris-live-webrtc weblab.
 */
export const LIVE_CALL_EXPLAINER =
  "On a live call, credits also pay for call time: talking time at the " +
  "full rate, and pauses longer than 10 seconds at one twentieth of it."

/** Format a minute count as "N min" or "N hr M min". */
function fmtConvMins(mins: number): string {
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`
}

/**
 * Round real-conversation minutes for display:
 *   < 60 min → round to nearest 5 min
 *   >= 60 min → round to nearest 15 min
 */
function roundConvMins(mins: number): string {
  if (mins < 60) {
    const r = Math.round(mins / 5) * 5
    return `${r} min`
  }
  const r = Math.round(mins / 15) * 15
  const h = Math.floor(r / 60)
  const m = r % 60
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`
}

/** Lucide circle-help path (inline — client/ does not use lucide-react). */
function CircleHelpIcon() {
  return (
    <svg
      width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </svg>
  )
}

const FOCUSABLE_SEL = 'button:not([disabled]),a[href],input:not([disabled])'

interface MinutesExplainerSheetProps {
  open: boolean
  onClose: () => void
  triggerRef: RefObject<HTMLButtonElement | null>
  /** Optional sentence appended after the main body when present. */
  convSentence?: string
  /** Learner is in iris-live-webrtc: explain call-time charges. */
  liveCalls?: boolean
}

/**
 * Info sheet explaining how minute estimates are calculated.
 * Phone: slides up from bottom (bs-* classes).
 * Desktop: centred modal (the bs CSS promotes to centered at ≥768px).
 * Escape closes; focus is returned to the trigger button.
 */
export function MinutesExplainerSheet({ open, onClose, triggerRef, convSentence, liveCalls }: MinutesExplainerSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)

  // Focus trap + Escape
  useEffect(() => {
    if (!open) return
    const sheet = sheetRef.current
    if (!sheet) return
    const first = sheet.querySelector<HTMLElement>(FOCUSABLE_SEL)
    first?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (!sheet) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SEL))
      if (focusable.length === 0) return
      if (e.shiftKey) {
        if (document.activeElement === focusable[0]) {
          e.preventDefault(); focusable[focusable.length - 1].focus()
        }
      } else {
        if (document.activeElement === focusable[focusable.length - 1]) {
          e.preventDefault(); focusable[0].focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  // Return focus to trigger on close
  useEffect(() => {
    if (!open) triggerRef.current?.focus()
  }, [open, triggerRef])

  if (!open) return null

  return createPortal(
    <div
      className="bs-scrim"
      aria-modal="true"
      role="dialog"
      aria-labelledby="me-sheet-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bs-sheet" ref={sheetRef}>
        <div className="bs-handle" aria-hidden="true" />
        <h2 className="bs-title" id="me-sheet-title">{MINUTES_EXPLAINER_TITLE}</h2>
        <p className="bs-body">{MINUTES_EXPLAINER_BODY}</p>
        {convSentence && <p className="bs-body">{convSentence}</p>}
        {liveCalls && <p className="bs-body">{LIVE_CALL_EXPLAINER}</p>}
        <div className="bs-actions">
          <button className="btn btn-md btn-ghost btn--full" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ---- Popover (exact time) ----

interface TimeChipProps {
  ts: number
  label?: string
}

function TimeChip({ ts }: TimeChipProps) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  // Compute position after render so popover size is known.
  useLayoutEffect(() => {
    if (!open || !btnRef.current || !popRef.current) return
    const br = btnRef.current.getBoundingClientRect()
    const pw = popRef.current.offsetWidth
    const ph = popRef.current.offsetHeight
    let left = br.left
    let top = br.bottom + 6
    // Flip above if no room below
    if (top + ph > window.innerHeight - 8) top = br.top - ph - 6
    // Clamp horizontal
    left = Math.max(8, Math.min(left, window.innerWidth - pw - 8))
    setPos({ left, top })
  }, [open])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (btnRef.current?.contains(e.target as Node)) return
      if (popRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        className="billing-time-chip"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v) }}
        aria-expanded={open}
        aria-label="Show exact time"
      >
        {relativeTime(ts)}
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          className="billing-time-pop"
          style={pos
            ? { position: 'fixed', left: pos.left, top: pos.top }
            : { position: 'fixed', left: -9999, top: -9999 }}
        >
          <span className="billing-time-pop-exact">{exactTime(ts)}</span>
          <span className="billing-time-pop-sub">your local time</span>
        </div>,
        document.body,
      )}
    </>
  )
}

// ---- Day group (expandable usage row) ----

interface DayGroupProps {
  dayTs: number          // any timestamp from this day (for label)
  entries: BillingActivity[]
  total: number
}

function DayGroup({ dayTs, entries, total }: DayGroupProps) {
  const [expanded, setExpanded] = useState(false)
  const count = entries.length
  const label = `${dayLabel(dayTs)} · usage`
  const sub = `${count} ${count === 1 ? 'charge' : 'charges'}`

  return (
    <div className="billing-day-group">
      <button
        className="billing-day-row"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span className="billing-day-label">
          <span className="billing-day-title">{label}</span>
          <span className="billing-day-sub">{sub}</span>
        </span>
        <span className="billing-day-total">{fmtCredits(total)}</span>
        <span className={`billing-day-chev${expanded ? ' billing-day-chev-open' : ''}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      {expanded && (
        <div className="billing-day-subs">
          {entries.map((row) => (
            <div key={row.id} className="billing-sub-row">
              <div className="billing-sub-info">
                <span className="billing-sub-label">{entryLabel(row)}</span>
                {row.call && (
                  <span className="billing-day-sub" data-testid="live-call-breakdown">
                    {callBreakdownText(row.call)}
                  </span>
                )}
                <TimeChip ts={row.created_at} />
              </div>
              <span className="billing-sub-amt">{fmtCredits(row.credits)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- Top-up / grant / refund row ----

interface TopupRowProps {
  row: BillingActivity
}

function TopupRow({ row }: TopupRowProps) {
  const label = entryLabel(row)
  const tag = entryTag(row)
  const sub = entrySub(row)
  const positive = row.credits > 0

  return (
    <div className="billing-topup-row">
      <div className="billing-topup-info">
        <span className="billing-topup-label">
          {label}
          {tag && <span className="billing-topup-tag">{tag}</span>}
        </span>
        <span className="billing-topup-sub">
          {sub
            ? <>{sub} · <TimeChip ts={row.created_at} /></>
            : <TimeChip ts={row.created_at} />}
        </span>
      </div>
      <span className={`billing-topup-amt${positive ? ' billing-topup-amt-plus' : ''}`}>
        {fmtCredits(row.credits)}
      </span>
    </div>
  )
}

// ---- Activity list with grouping ----

type ActivityItem =
  | {
      kind: 'day'
      dayKey: string
      dayTs: number
      entries: BillingActivity[]
      total: number
    }
  | {
      kind: 'topup'
      row: BillingActivity
    }

// Build items from a single page of rows — O(page_size), not O(total).
// Server applies the filter, so rows are already filtered.
function buildPageItems(rows: BillingActivity[]): ActivityItem[] {
  const items: ActivityItem[] = []
  const dayMap = new Map<string, Extract<ActivityItem, { kind: 'day' }>>()

  for (const row of rows) {
    if (isUsage(row)) {
      const dk = dayKey(row.created_at)
      if (!dayMap.has(dk)) {
        const item: Extract<ActivityItem, { kind: 'day' }> = {
          kind: 'day', dayKey: dk, dayTs: row.created_at, entries: [], total: 0,
        }
        dayMap.set(dk, item)
        items.push(item)
      }
      const item = dayMap.get(dk)!
      item.entries.push(row)
      item.total += row.credits
    } else {
      items.push({ kind: 'topup', row })
    }
  }

  return items
}

// Merge new page items into accumulated list — O(newItems.length).
// If the last accumulated item and the first new item are both day groups
// with the same dayKey (cursor fell mid-day), merge their entries.
function mergeItems(existing: ActivityItem[], newItems: ActivityItem[]): ActivityItem[] {
  if (newItems.length === 0) return existing
  if (existing.length === 0) return newItems

  const last = existing[existing.length - 1]
  const first = newItems[0]
  if (
    last.kind === 'day' &&
    first.kind === 'day' &&
    last.dayKey === first.dayKey
  ) {
    const merged: Extract<ActivityItem, { kind: 'day' }> = {
      ...last,
      entries: [...last.entries, ...first.entries],
      total: last.total + first.total,
    }
    return [...existing.slice(0, -1), merged, ...newItems.slice(1)]
  }

  return [...existing, ...newItems]
}

// ---- Main component ----

interface BillingPageProps {
  onClose: () => void
  /** iris-live-webrtc T1: the explainer adds the call-time sentence. */
  liveCalls?: boolean
}

export default function BillingPage({ onClose, liveCalls }: BillingPageProps) {
  // Balance + month_usage header data (fetched once on mount)
  const [billingHeader, setBillingHeader] = useState<Omit<BillingData, 'activity' | 'has_more' | 'next_cursor'> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Minutes-explainer sheet
  const [explainerOpen, setExplainerOpen] = useState(false)
  const helpBtnRef = useRef<HTMLButtonElement>(null)

  // Pack selection
  const [selectedPack, setSelectedPack] = useState<PackId | 'custom'>('pack_2500')
  const [customDollars, setCustomDollars] = useState('')
  const [buyLoading, setBuyLoading] = useState(false)
  const [buyError, setBuyError] = useState<string | null>(null)

  // Activity filter (applied server-side)
  const [filter, setFilter] = useState<Filter>('all')

  // Stripe success detection
  const [purchaseSuccess, setPurchaseSuccess] = useState(false)

  // Activity list — cursor-paginated, append-only
  const [items, setItems] = useState<ActivityItem[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadMoreLoading, setLoadMoreLoading] = useState(false)

  // Custom amount estimate
  const customCents = (() => {
    const v = parseFloat(customDollars)
    return isNaN(v) ? 0 : Math.round(v * 100)
  })()
  const customInRange = customCents >= 500 && customCents <= 50000
  const stats = billingHeader?.stats
  const customTimeEstimate = (customInRange && stats)
    ? creditsToLabel(customCents, stats.credits_per_exchange, stats.minutes_per_1000_credits)
    : ''

  // Sentence appended in the minutes explainer sheet:
  // "Your ~N hr M min of Iris voice is about ~X hr Y min of real conversation,
  //  counting your turns and pauses."
  // Hidden when balance is 0 or stats not yet loaded.
  const convSentence = (() => {
    if (!billingHeader || billingHeader.balance <= 0 || !stats) return undefined
    const irisMins = Math.round(billingHeader.balance * stats.minutes_per_1000_credits / 1000)
    if (irisMins <= 0) return undefined
    const realMins = irisMins * stats.real_conversation_ratio
    const irisTime = fmtConvMins(irisMins)
    const realTime = roundConvMins(realMins)
    return `Your ~${irisTime} of Iris voice is about ~${realTime} of real conversation, counting your turns and pauses.`
  })()

  // Success/cancel query param detection
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('success') === '1') {
      setPurchaseSuccess(true)
      const url = new URL(window.location.href)
      url.searchParams.delete('success')
      window.history.replaceState({}, '', url.toString())
    }
  }, [])

  // Initial load: fetch balance + month_usage + first page of activity.
  // Re-runs when filter changes (replaces items atomically when data arrives —
  // do NOT clear items before the fetch completes; clearing mid-flight shrinks
  // the page, which clamps .progress-main's scrollTop back to 0 on iOS).
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setCursor(null)
    setHasMore(false)

    const url = filter === 'all'
      ? '/api/billing'
      : `/api/billing?filter=${filter}`

    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<BillingData>
      })
      .then((data) => {
        if (cancelled) return
        setBillingHeader({
          balance: data.balance,
          approx_label: data.approx_label,
          pack_labels:  data.pack_labels,
          stats:        data.stats,
          month_usage:  data.month_usage,
          activity_counts: data.activity_counts,
        })
        setItems(buildPageItems(data.activity))
        setCursor(data.next_cursor)
        setHasMore(data.has_more)
      })
      .catch(() => {
        if (!cancelled) setError('Could not load billing data.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => { cancelled = true }
  }, [filter])

  const loadMore = useCallback(async () => {
    if (loadMoreLoading || !hasMore || cursor === null) return
    setLoadMoreLoading(true)
    try {
      const url = `/api/billing/activity?cursor=${cursor}&filter=${filter}`
      const r = await fetch(url)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const page = await r.json() as ActivityPage
      setItems((prev) => mergeItems(prev, buildPageItems(page.rows)))
      setCursor(page.next_cursor)
      setHasMore(page.has_more)
    } catch {
      // silent — the Load more button stays; user can retry
    } finally {
      setLoadMoreLoading(false)
    }
  }, [loadMoreLoading, hasMore, cursor, filter])

  const handleBuy = async () => {
    setBuyError(null)
    setBuyLoading(true)
    try {
      const body: Record<string, unknown> = { pack: selectedPack }
      if (selectedPack === 'custom') {
        const v = parseFloat(customDollars)
        if (isNaN(v) || v < 5 || v > 500) {
          setBuyError('Enter an amount between $5 and $500.')
          setBuyLoading(false)
          return
        }
        body.amount = v
      }
      const r = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!r.ok) {
        const errBody = await r.json().catch(() => ({ error: 'Unknown error' })) as { error?: string }
        throw new Error(errBody.error || `HTTP ${r.status}`)
      }
      const { url } = await r.json() as { url: string }
      window.location.href = url
    } catch (e) {
      setBuyError(e instanceof Error ? e.message : 'Could not start checkout.')
      setBuyLoading(false)
    }
  }

  // Buy button label
  const buyLabel = (() => {
    if (selectedPack === 'custom') {
      const v = parseFloat(customDollars)
      if (isNaN(v) || v < 5 || v > 500) return 'Buy credits'
      return `Buy credits · $${v.toFixed(0)}`
    }
    const pack = PACKS.find((p) => p.id === selectedPack)
    if (!pack) return 'Buy credits'
    return `Buy ${pack.credits} credits · ${pack.price}`
  })()

  // Usage bar widths
  const usageBar = (() => {
    if (!billingHeader || billingHeader.month_usage.total_credits === 0) return null
    const t = billingHeader.month_usage.total_credits
    const tts = Math.round((billingHeader.month_usage.tts_credits / t) * 100)
    const ai  = Math.round((billingHeader.month_usage.claude_credits / t) * 100)
    const stt = 100 - tts - ai
    return { tts, ai, stt }
  })()

  const counts = billingHeader?.activity_counts ?? { all: 0, use: 0, top: 0 }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        display: 'flex', flexDirection: 'column',
        paddingTop: 'var(--safe-top, 0px)', // below the iOS status bar
        background: '#1b1a18', color: '#f0ebe1',
        fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
      }}
    >
      {/* Header */}
      <header className="progress-header" style={{ height: 56, borderBottom: '1px solid rgba(240,235,225,.14)' }}>
        <div className="progress-header-inner">
          <button
            type="button"
            aria-label="Back"
            onClick={onClose}
            style={{
              width: 44, height: 44, display: 'flex', alignItems: 'center',
              justifyContent: 'center', background: 'none', border: 'none',
              color: '#f0ebe1', cursor: 'pointer', borderRadius: 8,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span style={{ fontSize: 22, fontWeight: 700, fontStyle: 'italic' }}>Billing</span>
        </div>
      </header>

      {/* Scrollable body */}
      <main className="progress-main">
      <div className="progress-main-inner" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {purchaseSuccess && (
          <div
            role="status"
            aria-live="polite"
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '12px 14px', borderRadius: 10,
              background: 'var(--status-ok-bg)', border: '1px solid var(--status-ok-border)',
              color: 'var(--status-ok)',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <span style={{ fontSize: 15 }}>Top-up successful! Your new balance will appear below.</span>
            <button
              aria-label="Dismiss"
              onClick={() => setPurchaseSuccess(false)}
              style={{
                marginLeft: 'auto', background: 'none', border: 'none',
                color: 'var(--status-ok)', cursor: 'pointer', padding: 4,
                display: 'flex', alignItems: 'center',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        )}

        {loading && !billingHeader && (
          <p style={{ color: '#a39b8e', textAlign: 'center', marginTop: 32 }}>Loading…</p>
        )}
        {error && !billingHeader && (
          <p style={{ color: '#c87070', textAlign: 'center', marginTop: 32 }}>{error}</p>
        )}

        {billingHeader && (
          <>
            {/* Balance card */}
            <section style={{
              background: '#211f1c', border: '1px solid #3a3631',
              borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 6,
            }}>
              <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>CREDIT BALANCE</span>
              <span style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.1 }}>
                {billingHeader.balance.toLocaleString()}&nbsp;
                <span style={{ fontSize: 20, fontWeight: 400, color: '#d7d0c5' }}>credits</span>
              </span>
              <span style={{ fontSize: 15, color: '#d7d0c5', display: 'flex', alignItems: 'center', gap: 4 }}>
                {billingHeader.approx_label && <span>{billingHeader.approx_label}</span>}
                <button
                  ref={helpBtnRef}
                  aria-label="How minutes are estimated"
                  onClick={() => setExplainerOpen(true)}
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    minWidth: 44, minHeight: 44, width: 44, height: 44,
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: 'var(--accent)', borderRadius: 8, flexShrink: 0,
                    marginLeft: billingHeader.approx_label ? -6 : 0,
                  }}
                >
                  <CircleHelpIcon />
                </button>
              </span>
              <MinutesExplainerSheet
                open={explainerOpen}
                onClose={() => setExplainerOpen(false)}
                triggerRef={helpBtnRef}
                convSentence={convSentence}
                liveCalls={liveCalls}
              />
            </section>

            {/* Top-up section */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>TOP UP</span>

              {/* Pack tiles */}
              <div
                role="radiogroup"
                aria-label="Top-up pack"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}
              >
                {PACKS.map((pack) => {
                  const checked = selectedPack === pack.id
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={(e) => {
                        setSelectedPack(pack.id as PackId)
                        // Blur immediately to prevent iOS from scroll-to-focused-element
                        // inside the .progress-main overflow container.
                        ;(e.currentTarget as HTMLButtonElement).blur()
                      }}
                      style={{
                        minHeight: 64, padding: '10px 4px', boxSizing: 'border-box',
                        borderRadius: 10, cursor: 'pointer',
                        border: checked ? '2px solid var(--accent)' : '1px solid #3a3631',
                        background: checked ? 'rgba(199,93,58,.16)' : 'transparent',
                        color: '#f0ebe1',
                        fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
                        display: 'flex', flexDirection: 'column',
                        alignItems: 'center', justifyContent: 'center', gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 18, fontWeight: 700 }}>{pack.credits}</span>
                      <span style={{ fontSize: 12, color: '#a39b8e', textAlign: 'center' }}>
                        {pack.price} · {billingHeader?.pack_labels?.[pack.id] ?? ''}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* Custom amount */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <label
                  htmlFor="billing-custom"
                  style={{ fontSize: 15, color: '#d7d0c5' }}
                >
                  Or enter an amount
                </label>
                <div
                  onClick={() => setSelectedPack('custom')}
                  style={{
                    minWidth: 0, boxSizing: 'border-box',
                    display: 'flex', alignItems: 'center', gap: 6,
                    height: 48, padding: '0 12px',
                    border: selectedPack === 'custom' ? '2px solid var(--accent)' : '1px solid #4a453e',
                    borderRadius: 10, background: '#211f1c', cursor: 'text',
                  }}
                >
                  <span style={{ fontSize: 17, color: '#a39b8e', flexShrink: 0 }}>$</span>
                  <input
                    id="billing-custom"
                    inputMode="decimal"
                    value={customDollars}
                    onFocus={() => setSelectedPack('custom')}
                    onChange={(e) => { setSelectedPack('custom'); setCustomDollars(e.target.value) }}
                    placeholder="0"
                    style={{
                      flexGrow: 1, minWidth: 0, border: 0,
                      background: 'transparent', color: '#f0ebe1',
                      fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
                      fontSize: 17, outline: 'none',
                    }}
                  />
                  <span
                    aria-live="polite"
                    style={{ flexShrink: 0, fontSize: 14, color: '#a39b8e' }}
                  >
                    {customTimeEstimate}
                  </span>
                </div>
              </div>
              <span style={{ fontSize: 13, color: '#a39b8e' }}>Any amount from $5 to $500.</span>

              {/* Buy button */}
              <button
                onClick={handleBuy}
                disabled={buyLoading}
                style={{
                  height: 56, border: 0, borderRadius: 999,
                  background: buyLoading ? '#7a4a30' : 'var(--accent)',
                  color: '#fbf6ee',
                  fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
                  fontSize: 20, fontStyle: 'italic', cursor: buyLoading ? 'default' : 'pointer',
                }}
              >
                {buyLoading ? 'Opening checkout…' : buyLabel}
              </button>
              {buyError && (
                <p style={{ fontSize: 13, color: '#c87070', margin: 0, textAlign: 'center' }}>{buyError}</p>
              )}
              <span style={{ fontSize: 13, color: '#a39b8e', textAlign: 'center' }}>
                Secure checkout by Stripe. Credits never expire. Purchased credits still unused after 12 months are refunded.
              </span>
            </section>

            {/* Usage this month */}
            {billingHeader.month_usage.total_credits > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>USAGE THIS MONTH</span>
                  <span style={{ flexGrow: 1 }} />
                  <span style={{ fontSize: 15 }}>{billingHeader.month_usage.total_credits.toLocaleString()} credits</span>
                </div>
                {usageBar && (
                  <>
                    <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: '#2a2722' }}>
                      {usageBar.tts > 0 && <span style={{ width: `${usageBar.tts}%`, background: 'var(--brand-mark)' }} />}
                      {usageBar.ai  > 0 && <span style={{ width: `${usageBar.ai}%`,  background: '#d9b26a' }} />}
                      {usageBar.stt > 0 && <span style={{ width: `${usageBar.stt}%`, background: '#7fb08a' }} />}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13, color: '#d7d0c5' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--brand-mark)', flexShrink: 0 }} />
                        Voice {billingHeader.month_usage.tts_credits.toLocaleString()}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: '#d9b26a', flexShrink: 0 }} />
                        Conversation {billingHeader.month_usage.claude_credits.toLocaleString()}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: '#7fb08a', flexShrink: 0 }} />
                        Listening {billingHeader.month_usage.stt_credits.toLocaleString()}
                      </span>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Recent activity */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>
                  RECENT ACTIVITY
                </span>
              </div>

              {/* Filter chips — counts come from the total-count query,
                  so they're accurate even before loading all pages */}
              {counts.all > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['all', 'use', 'top'] as Filter[]).map((f) => {
                    const labels: Record<Filter, string> = { all: 'All', use: 'Usage', top: 'Top-ups' }
                    const on = filter === f
                    return (
                      <button
                        key={f}
                        type="button"
                        className={`billing-filter-chip${on ? ' billing-filter-chip-on' : ''}`}
                        onClick={(e) => {
                          setFilter(f)
                          // Blur to prevent iOS scroll-to-focused-element in
                          // .progress-main when the chip is near the viewport edge.
                          ;(e.currentTarget as HTMLButtonElement).blur()
                        }}
                        aria-pressed={on}
                        disabled={loading}
                      >
                        {labels[f]}
                        <span className="billing-filter-count">{counts[f]}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Activity list — append-only across Load more pages */}
              {!loading && counts.all === 0 && (
                <p style={{ color: '#a39b8e', fontSize: 15, textAlign: 'center' }}>No activity yet.</p>
              )}
              {!loading && counts.all > 0 && items.length === 0 && (
                <p style={{ color: '#a39b8e', fontSize: 15, textAlign: 'center' }}>Nothing here yet.</p>
              )}
              {items.length > 0 && (
                <div className="billing-activity-list">
                  {items.map((item) => {
                    if (item.kind === 'day') {
                      return (
                        <DayGroup
                          key={item.dayKey}
                          dayTs={item.dayTs}
                          entries={item.entries}
                          total={item.total}
                        />
                      )
                    }
                    return <TopupRow key={item.row.id} row={item.row} />
                  })}
                </div>
              )}

              {/* Load more / end-of-list */}
              {hasMore && (
                <button
                  onClick={loadMore}
                  disabled={loadMoreLoading}
                  style={{
                    background: 'none', border: '1px solid #4a453e', borderRadius: 8,
                    color: loadMoreLoading ? '#6a6560' : '#a39b8e',
                    fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
                    fontSize: 15, padding: '10px 0', cursor: loadMoreLoading ? 'default' : 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  }}
                >
                  {loadMoreLoading ? (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                        strokeLinejoin="round" aria-hidden="true"
                        style={{ animation: 'billing-spin 0.8s linear infinite' }}>
                        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                      </svg>
                      Loading…
                    </>
                  ) : 'Load more'}
                </button>
              )}
              {!loading && !hasMore && items.length > 0 && (
                <p style={{ color: '#6a6560', fontSize: 13, textAlign: 'center', margin: 0 }}>
                  All activity loaded
                </p>
              )}
            </section>
          </>
        )}
      </div>
      </main>
    </div>
  )
}
