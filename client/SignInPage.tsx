import { useState, type FormEvent } from 'react'
import { TurnstileBox } from './TurnstileBox'

type View = 'signin' | 'forgot' | 'forgot-sent'

export default function SignInPage() {
  // /sign-in?view=forgot opens the request form (used by the expired-link screen).
  const [view, setView] = useState<View>(
    () => (new URLSearchParams(window.location.search).get('view') === 'forgot' ? 'forgot' : 'signin'),
  )
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [resetEmail, setResetEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [attempt, setAttempt] = useState(0)

  const onSignIn = async (e: FormEvent) => {
    e.preventDefault()
    if (!turnstileToken) {
      setError('Still checking that you are human. Try again in a moment.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { user?: unknown; error?: string }
      if (!res.ok) {
        setAttempt((n) => n + 1)
        setError(data.error || `Sign in failed (${res.status})`)
        return
      }
      window.location.href = '/'
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  const onResetRequest = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (data.error === 'password_reset_unavailable') {
        setError(
          'Password reset is not set up yet. Email us at support@askiris.chat and we will reset it for you.',
        )
        return
      }
      if (res.status === 429) {
        setError(data.error || 'Too many attempts. Try again in a few minutes.')
        return
      }
      // Any other response (200 or error) → show generic "sent" message
      setView('forgot-sent')
    } catch {
      setView('forgot-sent')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="authpage">
      {/* Header */}
      <header className="authpage-header">
        <a href="/" aria-label="Back" className="authpage-back">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 6l-6 6 6 6"/>
          </svg>
        </a>
        <span className="authpage-wordmark">Iris</span>
      </header>

      <main className="authpage-main">
        {view === 'signin' && (
          <>
            <h1 className="authpage-h1">Welcome back</h1>

            <form className="authpage-form" onSubmit={onSignIn}>
              <label htmlFor="si-email" className="authpage-label">
                EMAIL
                <input
                  id="si-email"
                  type="email"
                  autoComplete="username"
                  placeholder="you@example.com"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                  className="authpage-input"
                />
              </label>

              <label htmlFor="si-pw" className="authpage-label">
                PASSWORD
                <input
                  id="si-pw"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  className="authpage-input"
                />
              </label>

              <button
                type="button"
                className="authpage-forgot-link"
                onClick={() => { setView('forgot'); setError(null) }}
              >
                Forgot password?
              </button>

              {error && <div className="authpage-error">{error}</div>}

              <TurnstileBox onToken={setTurnstileToken} attempt={attempt} />

              <button type="submit" disabled={busy} className="btn btn-md btn-primary btn--full">
                {busy ? '…' : 'Sign in'}
              </button>
            </form>

            <div className="authpage-footer-link-row">
              <p className="authpage-alt-link">
                New to Iris?{' '}
                <a href="/sign-up" className="authpage-alt-action">Create an account</a>
              </p>
            </div>
          </>
        )}

        {view === 'forgot' && (
          <>
            <h1 className="authpage-h1">Reset your password</h1>
            <p className="authpage-welcome">
              Enter your email address and we'll send you a link to reset your password.
            </p>

            <form className="authpage-form" onSubmit={onResetRequest}>
              <label htmlFor="reset-email" className="authpage-label">
                EMAIL
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  disabled={busy}
                  className="authpage-input"
                />
              </label>

              {error && <div className="authpage-error">{error}</div>}

              <button type="submit" disabled={busy} className="btn btn-md btn-primary btn--full">
                {busy ? '…' : 'Send reset link'}
              </button>
            </form>

            <div className="authpage-footer-link-row">
              <button
                type="button"
                className="authpage-back-link"
                onClick={() => { setView('signin'); setError(null) }}
              >
                Back to sign in
              </button>
            </div>
          </>
        )}

        {view === 'forgot-sent' && (
          <>
            <h1 className="authpage-h1">Check your email</h1>
            <p className="authpage-welcome">
              If that address is registered, a password reset link is on its way.
              Check your spam folder if you don't see it.
            </p>
            <div className="authpage-footer-link-row" style={{ marginTop: 'auto' }}>
              <button
                type="button"
                className="authpage-back-link"
                onClick={() => { setView('signin'); setError(null) }}
              >
                Back to sign in
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  )
}
