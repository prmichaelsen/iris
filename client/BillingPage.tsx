import { useCallback, useEffect, useRef, useState } from 'react'

// ---- Types (mirror server shapes) ----

interface BillingActivity {
  id: string
  type: 'grant' | 'topup' | 'debit' | 'refund'
  credits: number
  source: string
  conversation_id: string | null
  created_at: number
}

interface MonthUsage {
  tts_credits: number
  claude_credits: number
  stt_credits: number
  total_credits: number
}

interface BillingData {
  balance: number
  approx_minutes: string
  month_usage: MonthUsage
  activity: BillingActivity[]
  page: number
  has_more: boolean
}

// ---- Constants ----

const PACKS = [
  { id: 'pack_1000', credits: '1,000', price: '$10', time: '~50 min' },
  { id: 'pack_2500', credits: '2,500', price: '$25', time: '~2 hr' },
  { id: 'pack_5000', credits: '5,000', price: '$50', time: '~4 hr' },
] as const

type PackId = 'pack_1000' | 'pack_2500' | 'pack_5000'

const CREDITS_PER_MIN_ESTIMATE = 7.8  // must match billing.ts

function creditsToTime(credits: number): string {
  if (credits <= 0) return ''
  const totalMinutes = credits / CREDITS_PER_MIN_ESTIMATE
  const hours = Math.floor(totalMinutes / 60)
  const minutes = Math.round(totalMinutes % 60)
  if (hours === 0) return `~${minutes} min`
  if (minutes === 0) return `~${hours} hr`
  return `~${hours} hr ${minutes} min`
}

function centsToTime(amountCents: number): string {
  return creditsToTime(amountCents)  // 1 cent = 1 credit
}

function formatActivity(row: BillingActivity): { what: string; when: string; amount: string; positive: boolean } {
  const date = new Date(row.created_at * 1000)
  const now = new Date()
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000)
  let when: string
  if (diffDays === 0) when = 'today'
  else if (diffDays === 1) when = 'yesterday'
  else when = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  let what: string
  const positive = row.credits > 0
  const absCredits = Math.abs(row.credits).toLocaleString()

  if (row.type === 'debit') {
    what = row.conversation_id ? 'Conversation' : 'Usage charge'
  } else if (row.source === 'welcome') {
    what = 'Welcome credit'
  } else if (row.source === 'promo') {
    what = 'Promo credit'
  } else if (row.source === 'comp') {
    what = 'Complimentary'
  } else if (row.type === 'refund') {
    what = 'Refund'
  } else {
    what = 'Top up'
  }

  const amount = positive ? `+${absCredits}` : `-${absCredits}`
  return { what, when, amount, positive }
}

// ---- Main component ----

interface BillingPageProps {
  onClose: () => void
}

export default function BillingPage({ onClose }: BillingPageProps) {
  const [data, setData] = useState<BillingData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Pack selection
  const [selectedPack, setSelectedPack] = useState<PackId | 'custom'>('pack_2500')
  const [customDollars, setCustomDollars] = useState('')
  const [buyLoading, setBuyLoading] = useState(false)
  const [buyError, setBuyError] = useState<string | null>(null)

  // Custom amount estimate
  const customCents = (() => {
    const v = parseFloat(customDollars)
    return isNaN(v) ? 0 : Math.round(v * 100)
  })()
  const customInRange = customCents >= 500 && customCents <= 50000
  const customTimeEstimate = customInRange ? centsToTime(customCents) : ''

  // Success/cancel query param detection
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('success') === '1') {
      // Clear query param without reload
      const url = new URL(window.location.href)
      url.searchParams.delete('success')
      window.history.replaceState({}, '', url.toString())
      // Reload billing data to show updated balance
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/billing')
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setData(await r.json())
    } catch (e) {
      setError('Could not load billing data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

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
    if (!data || data.month_usage.total_credits === 0) return null
    const t = data.month_usage.total_credits
    const tts = Math.round((data.month_usage.tts_credits / t) * 100)
    const ai  = Math.round((data.month_usage.claude_credits / t) * 100)
    const stt = 100 - tts - ai
    return { tts, ai, stt }
  })()

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        display: 'flex', flexDirection: 'column',
        background: '#1b1a18', color: '#f0ebe1',
        fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
      }}
    >
      {/* Header: controls constrained to column width */}
      <header className="progress-header" style={{ height: 56, borderBottom: '1px solid rgba(240,235,225,.14)' }}>
        <div className="progress-header-inner">
          <button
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

      {/* Scrollable body: content constrained to column width */}
      <main className="progress-main">
      <div className="progress-main-inner" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        {loading && !data && (
          <p style={{ color: '#a39b8e', textAlign: 'center', marginTop: 32 }}>Loading…</p>
        )}
        {error && !data && (
          <p style={{ color: '#c87070', textAlign: 'center', marginTop: 32 }}>{error}</p>
        )}

        {data && (
          <>
            {/* Balance card */}
            <section style={{
              background: '#211f1c', border: '1px solid #3a3631',
              borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 6,
            }}>
              <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>CREDIT BALANCE</span>
              <span style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.1 }}>
                {data.balance.toLocaleString()}&nbsp;
                <span style={{ fontSize: 20, fontWeight: 400, color: '#d7d0c5' }}>credits</span>
              </span>
              <span style={{ fontSize: 15, color: '#d7d0c5' }}>{data.approx_minutes}</span>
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
                      role="radio"
                      aria-checked={checked}
                      onClick={() => setSelectedPack(pack.id as PackId)}
                      style={{
                        height: 64, borderRadius: 10, cursor: 'pointer',
                        border: checked ? '2px solid #b8613f' : '1px solid #3a3631',
                        background: checked ? 'rgba(184,97,63,.16)' : 'transparent',
                        color: '#f0ebe1',
                        fontFamily: "Georgia, 'Iowan Old Style', Palatino, serif",
                        display: 'flex', flexDirection: 'column',
                        alignItems: 'center', justifyContent: 'center', gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 18, fontWeight: 700 }}>{pack.credits}</span>
                      <span style={{ fontSize: 12, color: '#a39b8e' }}>{pack.price} · {pack.time}</span>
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
                    border: selectedPack === 'custom' ? '2px solid #b8613f' : '1px solid #4a453e',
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
                  {/* Live time estimate — right-aligned inside input row */}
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
                  background: buyLoading ? '#7a4a30' : '#b8613f',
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
            {data.month_usage.total_credits > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e' }}>USAGE THIS MONTH</span>
                  <span style={{ flexGrow: 1 }} />
                  <span style={{ fontSize: 15 }}>{data.month_usage.total_credits.toLocaleString()} credits</span>
                </div>
                {usageBar && (
                  <>
                    <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: '#2a2722' }}>
                      {usageBar.tts > 0 && <span style={{ width: `${usageBar.tts}%`, background: '#b8613f' }} />}
                      {usageBar.ai  > 0 && <span style={{ width: `${usageBar.ai}%`,  background: '#d9b26a' }} />}
                      {usageBar.stt > 0 && <span style={{ width: `${usageBar.stt}%`, background: '#7fb08a' }} />}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13, color: '#d7d0c5' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: '#b8613f', flexShrink: 0 }} />
                        Voice {data.month_usage.tts_credits.toLocaleString()}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: '#d9b26a', flexShrink: 0 }} />
                        Conversation {data.month_usage.claude_credits.toLocaleString()}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 10, height: 10, borderRadius: 2, background: '#7fb08a', flexShrink: 0 }} />
                        Listening {data.month_usage.stt_credits.toLocaleString()}
                      </span>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Recent activity */}
            {data.activity.length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 12, letterSpacing: '.12em', color: '#a39b8e', paddingBottom: 6 }}>
                  RECENT ACTIVITY
                </span>
                {data.activity.map((row) => {
                  const { what, when, amount, positive } = formatActivity(row)
                  return (
                    <div
                      key={row.id}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '11px 0', borderBottom: '1px solid #3a3631',
                      }}
                    >
                      <div style={{ flexGrow: 1 }}>
                        <div style={{ fontSize: 16 }}>{what}</div>
                        <div style={{ fontSize: 13, color: '#a39b8e' }}>{when}</div>
                      </div>
                      <span style={{ fontSize: 16, color: positive ? '#7fb08a' : '#f0ebe1' }}>
                        {amount}
                      </span>
                    </div>
                  )
                })}
              </section>
            )}

            {data.activity.length === 0 && (
              <p style={{ color: '#a39b8e', fontSize: 15, textAlign: 'center' }}>No activity yet.</p>
            )}
          </>
        )}
      </div>
      </main>
    </div>
  )
}
