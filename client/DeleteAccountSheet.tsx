import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { InlineSpinner } from './InlineSpinner'

const FOCUSABLE_SEL = 'button:not([disabled]),input:not([disabled])'
const TIMEOUT_MS = 20_000

/**
 * Settings > Delete account: says what is lost, asks for the password, and
 * deletes. Escape, the scrim and Cancel always close it, also mid-request.
 */
export function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Once the account is gone, every way out leads to the signed-out page.
  const close = () => {
    abortRef.current?.abort()
    if (done) window.location.href = '/'
    else onClose()
  }
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    sheetRef.current?.querySelector<HTMLElement>('input')?.focus()
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab' || !sheetRef.current) return
      const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SEL))
      if (items.length === 0) return
      const [first, last] = [items[0], items[items.length - 1]]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      opener?.focus()
    }
  }, [])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const abort = new AbortController()
    abortRef.current = abort
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
        signal: abort.signal,
      })
      if (res.ok) {
        setDone(true)
        return
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      setError(res.status === 429 ? 'Too many tries. Wait a few minutes.' : data.error || 'That did not work. Try again.')
    } catch {
      setError('Could not reach Iris. Check your connection and try again.')
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="bs-scrim delete-account-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-title"
      onClick={(e) => { if (e.target === e.currentTarget) close() }}
    >
      <div className="bs-sheet" ref={sheetRef}>
        <div className="bs-handle" aria-hidden="true" />
        {done ? (
          <>
            <h2 className="bs-title" id="delete-account-title">Your account has been deleted</h2>
            <p className="delete-account-text">We sent a confirmation to your email.</p>
            <div className="bs-actions">
              <button type="button" className="btn btn-md btn-primary btn--full" onClick={close}>OK</button>
            </div>
          </>
        ) : (
          <form onSubmit={onSubmit}>
            <h2 className="bs-title" id="delete-account-title">Delete your account?</h2>
            <p className="delete-account-text">
              This deletes your conversations, your progress and everything Iris remembers about you.
              Free credits are lost. Bought credits you have not used are refunded to your card
              12 months after you bought them; Apple handles refunds for credits bought through the
              App Store. We keep billing records for accounting.
              This cannot be undone.
            </p>
            <label className="authpage-label" htmlFor="delete-account-pw">
              PASSWORD
              <input
                id="delete-account-pw"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                className="authpage-input"
              />
            </label>
            {error && <div className="authpage-error" role="alert">{error}</div>}
            <div className="bs-actions">
              <button type="submit" className="btn btn-md btn-primary bs-btn-danger btn--full" disabled={busy}>
                {busy ? <InlineSpinner /> : 'Delete my account'}
              </button>
              <button type="button" className="btn btn-md btn-ghost btn--full" onClick={close}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
