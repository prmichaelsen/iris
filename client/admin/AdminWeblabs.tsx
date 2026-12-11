/**
 * AdminWeblabs — the /admin/weblabs page.
 *
 * Desktop: table on the left with a resizable detail panel on the right.
 * Phone: card list; tapping a card opens the detail as a full-screen sheet.
 *
 * Access gate: hits /api/admin/weblabs (404 for non-admins).
 */
import { useEffect, useRef, useState, useCallback } from 'react'
import ResizablePanel from './ResizablePanel'
import WeblabDetail from './WeblabDetail'
import type { Weblab, RolloutAction } from './weblab-types'
import { pct, shortTreatment, effectiveState, STATE_LABELS } from './weblab-types'

type LoadState = 'loading' | 'denied' | 'ready' | 'error'

export default function AdminWeblabs({ me }: { me: string }) {
  const [load, setLoad] = useState<LoadState>('loading')
  const [weblabs, setWeblabs] = useState<Weblab[]>([])
  const [selKey, setSelKey] = useState<string | null>(null)
  const [detail, setDetail] = useState<Weblab | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const shellRef = useRef<HTMLDivElement>(null)

  // Initial list load
  useEffect(() => {
    fetch('/api/admin/weblabs', { credentials: 'include' })
      .then(async (r) => {
        if (r.status === 404) { setLoad('denied'); return }
        if (!r.ok) { setLoad('error'); return }
        const data = await r.json() as { weblabs: Weblab[] }
        setWeblabs(data.weblabs)
        setLoad('ready')
        if (data.weblabs.length > 0) setSelKey(data.weblabs[0].key)
      })
      .catch(() => setLoad('error'))
  }, [])

  // Fetch detail when selection changes
  useEffect(() => {
    if (!selKey) return
    fetch(`/api/admin/weblabs/${encodeURIComponent(selKey)}`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) return
        const data = await r.json() as Weblab
        setDetail(data)
        // Update override_count in list
        setWeblabs((prev) => prev.map((w) =>
          w.key === selKey
            ? { ...w, override_count: data.overrides?.length ?? w.override_count }
            : w,
        ))
      })
      .catch(() => { /* ignore */ })
  }, [selKey])

  const refreshDetail = useCallback(async (key: string) => {
    const r = await fetch(`/api/admin/weblabs/${encodeURIComponent(key)}`, { credentials: 'include' })
    if (!r.ok) return
    const data = await r.json() as Weblab
    setDetail(data)
    setWeblabs((prev) => prev.map((w) =>
      w.key === key
        ? { ...w, state: data.state, ramp_bp: data.ramp_bp, kill_switch: data.kill_switch, override_count: data.overrides?.length ?? w.override_count }
        : w,
    ))
  }, [])

  const handleOverrideChange = useCallback(async (email: string, treatment: string) => {
    if (!selKey) return
    await fetch(`/api/admin/weblabs/${encodeURIComponent(selKey)}/override`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, treatment }),
    })
    await refreshDetail(selKey)
  }, [selKey, refreshDetail])

  const handleRolloutAction = useCallback(async (action: RolloutAction, rampBp?: number) => {
    if (!selKey) return
    await fetch(`/api/admin/weblabs/${encodeURIComponent(selKey)}/rollout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ramp_bp: rampBp }),
    })
    await refreshDetail(selKey)
  }, [selKey, refreshDetail])

  function selectWeblab(key: string) {
    setSelKey(key)
    setDetailOpen(true)
  }

  if (load === 'loading') return <div className="adm-wrap"><p className="adm-empty" style={{ marginTop: '2rem' }}>Loading…</p></div>
  if (load === 'denied') return <div className="adm-wrap"><p className="adm-empty" style={{ marginTop: '2rem' }}>Not found.</p></div>
  if (load === 'error') return <div className="adm-wrap"><p className="adm-empty" style={{ marginTop: '2rem' }}>Error loading weblabs.</p></div>

  const selectedWeblab = detail && detail.key === selKey ? detail : (weblabs.find((w) => w.key === selKey) ?? null)

  return (
    <div ref={shellRef} className="adm-shell" style={{ '--adm-detail-w': '460px' } as React.CSSProperties}>
      {/* Left nav — rendered by AdminShell, slot here is content area */}
      {/* Main content area */}
      <main className="adm-wrap">
        <h1 className="adm-h1">Weblabs</h1>
        <p className="adm-sub">"You" switches your own treatment. Auto follows the rollout.</p>

        {/* Desktop table */}
        <table className="wla-table">
          <thead>
            <tr>
              <th>Weblab</th>
              <th className="wla-c-state">State</th>
              <th className="wla-c-ramp">Ramp</th>
              <th className="wla-c-ov">Overrides</th>
              <th>You</th>
            </tr>
          </thead>
          <tbody>
            {weblabs.map((w) => {
              const st = effectiveState(w)
              const myOv = detail?.key === w.key
                ? (detail.overrides?.find((o) => o.email === me.toLowerCase())?.treatment ?? 'auto')
                : 'auto'
              return (
                <tr
                  key={w.key}
                  className="wla-row"
                  aria-selected={w.key === selKey}
                  onClick={() => selectWeblab(w.key)}
                >
                  <td>
                    <div className="wla-key">{w.key}</div>
                    {w.description && <div className="wla-desc">{w.description}</div>}
                    <span className={`adm-pill wla-pill-inline adm-pill-${st}`}>
                      {w.kill_switch ? 'Killed' : STATE_LABELS[w.state]} · {pct(w.ramp_bp)}
                    </span>
                  </td>
                  <td className="wla-c-state">
                    <span className={`adm-pill adm-pill-${st}`}>
                      {w.kill_switch ? 'Killed' : STATE_LABELS[w.state]}
                      <span className="wla-pill-ramp"> · {pct(w.ramp_bp)}</span>
                    </span>
                  </td>
                  <td className="wla-ramp wla-c-ramp">{pct(w.ramp_bp)}</td>
                  <td className="wla-ramp wla-c-ov">{w.override_count}</td>
                  <td className="wla-c-you" onClick={(e) => e.stopPropagation()}>
                    <div className="adm-seg" role="group">
                      <button type="button" aria-pressed={myOv === 'auto'} onClick={() => handleOverrideChange(me, 'auto')}>Auto</button>
                      {w.treatments.map((t) => (
                        <button key={t.key} type="button" aria-pressed={myOv === t.key} onClick={() => handleOverrideChange(me, t.key)}>
                          {shortTreatment(t.key)}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {/* Phone card view */}
        <div className="wla-cards">
          {weblabs.map((w) => {
            const st = effectiveState(w)
            return (
              <div className="wla-card" key={w.key}>
                <button className="wla-card-top" type="button" onClick={() => selectWeblab(w.key)}>
                  <span className="wla-key">{w.key}</span>
                  <span className={`adm-pill adm-pill-${st}`}>
                    {w.kill_switch ? 'Killed' : STATE_LABELS[w.state]} · {pct(w.ramp_bp)}
                  </span>
                </button>
                <div className="wla-card-you">
                  <span>You</span>
                  <div className="adm-seg" role="group">
                    <button type="button" aria-pressed onClick={() => handleOverrideChange(me, 'auto')}>Auto</button>
                    {w.treatments.map((t) => (
                      <button key={t.key} type="button" aria-pressed={false} onClick={() => handleOverrideChange(me, t.key)}>
                        {shortTreatment(t.key)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </main>

      {/* Resizable handle (desktop only) */}
      <ResizablePanel
        shellRef={shellRef}
        panelId="weblabs.detail"
        cssVar="--adm-detail-w"
        defaultWidth={460}
        minWidth={360}
        reserveFn={() => 220 + 9 + 300}
      />

      {/* Detail panel (desktop) */}
      <aside className="adm-detail">
        {selectedWeblab ? (
          <WeblabDetail
            weblab={selectedWeblab}
            me={me}
            onOverrideChange={handleOverrideChange}
            onRolloutAction={handleRolloutAction}
          />
        ) : (
          <p className="adm-empty" style={{ marginTop: '2rem' }}>Select a weblab.</p>
        )}
      </aside>

      {/* Detail sheet (mobile) */}
      <div className={`adm-detail-sheet${detailOpen ? ' adm-open' : ''}`}>
        {selectedWeblab && (
          <WeblabDetail
            weblab={selectedWeblab}
            me={me}
            onOverrideChange={handleOverrideChange}
            onRolloutAction={handleRolloutAction}
            onBack={() => setDetailOpen(false)}
          />
        )}
      </div>
    </div>
  )
}
