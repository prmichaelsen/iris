/**
 * WeblabDetail — right panel of the admin weblabs page.
 * Shows: You switch, Rollout (ramp dial + actions), Treatments split,
 * Overrides list + add form, History (audit log).
 */
import { useState } from 'react'
import type {
  Weblab, RolloutAction, Override,
} from './weblab-types'
import {
  pct, shortTreatment, effectiveState, nextStepNote, availableActions,
  confirmMessage, RAMP_STEPS, SPLIT_COLORS, STATE_LABELS,
} from './weblab-types'

// SVG icons (Lucide-style, no emoji)
function IconX() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

interface Props {
  weblab: Weblab
  me: string
  onOverrideChange: (email: string, treatment: string) => Promise<void>
  onRolloutAction: (action: RolloutAction, rampBp?: number) => Promise<void>
  onBack?: () => void
}

export default function WeblabDetail({ weblab: w, me, onOverrideChange, onRolloutAction, onBack }: Props) {
  const [pending, setPending] = useState<{ action: RolloutAction; rampBp?: number } | null>(null)
  const [addEmail, setAddEmail] = useState('')
  const [addTreatment, setAddTreatment] = useState(w.treatments[0]?.key ?? 'T1')
  const [addErr, setAddErr] = useState('')
  const [busy, setBusy] = useState(false)

  const st = effectiveState(w)
  const myOverride = w.overrides?.find((o) => o.email === me.toLowerCase())
  const myTreatment = myOverride?.treatment ?? 'auto'

  const totalAlloc = w.treatments.reduce((s, t) => s + t.allocation_bp, 0) || 1
  const overrides = w.overrides ?? []
  const sorted = [...overrides].sort((a, b) =>
    a.email === me ? -1 : b.email === me ? 1 : a.email < b.email ? -1 : 1,
  )

  async function doOverride(email: string, treatment: string) {
    setBusy(true)
    try { await onOverrideChange(email, treatment) } finally { setBusy(false) }
  }

  async function doAction() {
    if (!pending) return
    setBusy(true)
    try { await onRolloutAction(pending.action, pending.rampBp) } finally {
      setBusy(false)
      setPending(null)
    }
  }

  async function addOverride() {
    const email = addEmail.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAddErr('Enter a valid email address.')
      return
    }
    setAddErr('')
    await doOverride(email, addTreatment)
    setAddEmail('')
  }

  const actions = availableActions(w)

  return (
    <div>
      {onBack && (
        <button className="adm-back" onClick={onBack} type="button">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          Weblabs
        </button>
      )}

      <div className="adm-detail-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="adm-detail-title">{w.key}</h2>
          {w.description && <p className="adm-detail-desc">{w.description}</p>}
        </div>
        <span className={`adm-pill adm-pill-${st}`}>
          {w.kill_switch ? 'Killed' : STATE_LABELS[w.state]}
        </span>
      </div>

      {/* You section */}
      <div className="adm-sec">
        <p className="adm-label">You</p>
        <div className="adm-seg" role="group">
          <button
            type="button"
            aria-pressed={myTreatment === 'auto'}
            onClick={() => doOverride(me, 'auto')}
            disabled={busy}
          >Auto</button>
          {w.treatments.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={myTreatment === t.key}
              onClick={() => doOverride(me, t.key)}
              disabled={busy}
            >{shortTreatment(t.key)}</button>
          ))}
        </div>
        <p className="adm-sec-note">
          {myOverride
            ? `Override: you get ${shortTreatment(myOverride.treatment)}. Auto removes it.`
            : `No override. Reload the app to see treatment changes.`}
        </p>
      </div>

      {/* Rollout section */}
      <div className="adm-sec">
        <p className="adm-label">Rollout</p>
        <div
          className="adm-seg adm-seg-ramp"
          role="group"
          aria-label="Ramp"
        >
          {RAMP_STEPS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={(pending?.action === 'ramp' ? pending.rampBp : w.ramp_bp) === s}
              onClick={() => {
                if (s === w.ramp_bp) {
                  setPending(null)
                } else {
                  setPending({ action: 'ramp', rampBp: s })
                }
              }}
              disabled={busy}
            >{pct(s)}</button>
          ))}
        </div>
        <p className="adm-sec-note">
          {pct(w.ramp_bp)} of users are enrolled. {nextStepNote(w)}
        </p>
        {pending ? (
          <div className="adm-confirm" role="alert">
            <p>{confirmMessage(w, pending.action, pending.rampBp)}</p>
            <div className="adm-actions" style={{ margin: 0 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => setPending(null)} type="button" disabled={busy}>Cancel</button>
              <button className="btn btn-sm btn-primary" onClick={doAction} type="button" disabled={busy}>
                {pending.action === 'ramp' ? `Set to ${pct(pending.rampBp ?? 0)}` : actions.find((a) => a.id === pending.action)?.label ?? pending.action}
              </button>
            </div>
          </div>
        ) : (
          <div className="adm-actions">
            {actions.map((a) => (
              <button
                key={a.id}
                className="btn btn-sm btn-ghost"
                type="button"
                disabled={busy}
                onClick={() => setPending({ action: a.id })}
              >{a.label}</button>
            ))}
          </div>
        )}
      </div>

      {/* Treatments split */}
      <div className="adm-sec">
        <p className="adm-label">Treatments</p>
        <div className="adm-split">
          {w.treatments.map((t, j) => (
            <span
              key={t.key}
              style={{ width: `${(t.allocation_bp / totalAlloc) * 100}%`, background: SPLIT_COLORS[j % SPLIT_COLORS.length] }}
            />
          ))}
        </div>
        <div className="adm-split-legend">
          {w.treatments.map((t) => (
            <span key={t.key}>{shortTreatment(t.key)} {pct(t.allocation_bp)}</span>
          ))}
        </div>
        <p className="adm-sec-note">Split among enrolled users. Not enrolled: {shortTreatment(w.default_treatment ?? 'control')}.</p>
      </div>

      {/* Overrides */}
      <div className="adm-sec">
        <p className="adm-label">Overrides</p>
        {sorted.length > 0 ? (
          <div className="adm-ov-list">
            {sorted.map((o: Override) => (
              <div className="adm-ov" key={o.email}>
                <span className="adm-ov-email">
                  {o.email}{o.email === me.toLowerCase() && <span className="adm-ov-you"> (you)</span>}
                </span>
                <div className="adm-seg" role="group">
                  {w.treatments.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={o.treatment === t.key}
                      onClick={() => doOverride(o.email, t.key)}
                      disabled={busy}
                    >{shortTreatment(t.key)}</button>
                  ))}
                </div>
                <button
                  className="adm-icon-btn"
                  type="button"
                  aria-label={`Remove override for ${o.email}`}
                  onClick={() => doOverride(o.email, 'auto')}
                  disabled={busy}
                ><IconX /></button>
              </div>
            ))}
          </div>
        ) : (
          <p className="adm-empty">No overrides.</p>
        )}
        <div className="adm-ov-add">
          <input
            className="adm-input"
            id="adm-add-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="Email address"
            aria-label="Email address"
            value={addEmail}
            onChange={(e) => setAddEmail(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addOverride() }}
          />
          <div className="adm-seg" role="group">
            {w.treatments.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={addTreatment === t.key}
                onClick={() => setAddTreatment(t.key)}
              >{shortTreatment(t.key)}</button>
            ))}
          </div>
          <button className="btn btn-sm btn-primary" type="button" onClick={addOverride} disabled={busy}>
            Add override
          </button>
          {addErr && <p className="adm-err">{addErr}</p>}
        </div>
      </div>

      {/* History */}
      <div className="adm-sec">
        <p className="adm-label">History</p>
        {(w.audit ?? []).length > 0 ? (
          <ul className="adm-audit">
            {(w.audit ?? []).slice(0, 20).map((a, i) => (
              <li key={i}>
                <time>{new Date(a.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
                <span>
                  {a.field} {a.old != null ? `${a.old} → ` : ''}{a.new ?? '—'} by {a.by}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="adm-empty">No history.</p>
        )}
      </div>
    </div>
  )
}
