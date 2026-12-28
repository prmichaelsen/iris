import { useState, type FormEvent } from 'react'

type View = 'form' | 'done' | 'bad-link'

const TIMEOUT_MS = 15_000

/** /reset-password?token=... — the page the reset email links to. */
export default function ResetPasswordPage() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') ?? '')
  const [view, setView] = useState<View>(token ? 'form' : 'bad-link')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (password !== confirm) {
      setError('The two passwords do not match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (res.ok) {
        setView('done')
      } else if (data.error === 'invalid_or_expired') {
        setView('bad-link')
      } else {
        setError(data.error || 'That did not work. Try again.')
      }
    } catch {
      setError('Could not reach Iris. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="authpage">
      <header className="authpage-header">
        <a href="/sign-in" aria-label="Back" className="authpage-back">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6"/>
          </svg>
        </a>
        <span className="authpage-wordmark">Iris</span>
      </header>

      <main className="authpage-main">
        {view === 'form' && (
          <>
            <h1 className="authpage-h1">Choose a new password</h1>
            <form className="authpage-form" onSubmit={onSubmit}>
              <label htmlFor="rp-pw" className="authpage-label">
                NEW PASSWORD
                <input
                  id="rp-pw"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  className="authpage-input"
                />
              </label>
              <label htmlFor="rp-pw2" className="authpage-label">
                NEW PASSWORD AGAIN
                <input
                  id="rp-pw2"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={busy}
                  className="authpage-input"
                />
              </label>

              {error && <div className="authpage-error" role="alert">{error}</div>}

              <button type="submit" disabled={busy} className="btn btn-md btn-primary btn--full">
                {busy ? '…' : 'Set new password'}
              </button>
            </form>
          </>
        )}

        {view === 'done' && (
          <>
            <h1 className="authpage-h1">Password changed</h1>
            <p className="authpage-welcome">
              You have been signed out everywhere. Sign in with your new password.
            </p>
            <a href="/sign-in" className="btn btn-md btn-primary btn--full">Sign in</a>
          </>
        )}

        {view === 'bad-link' && (
          <>
            <h1 className="authpage-h1">This link does not work</h1>
            <p className="authpage-welcome">
              A reset link works once, for one hour. Ask for a new one.
            </p>
            <a href="/sign-in?view=forgot" className="btn btn-md btn-primary btn--full">Send a new link</a>
          </>
        )}
      </main>
    </div>
  )
}
