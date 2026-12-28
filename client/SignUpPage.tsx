import { useEffect, useState, type FormEvent } from 'react'
import { LANGUAGES } from './languages'
import { isMultiLanguageEnabled, GERMAN } from './multi-lang'
import type { FeatureBundle } from './barge-in'
import { TurnstileBox } from './TurnstileBox'

// Quick-pick chips shown without search
const QUICK_LANGS = ['deu', 'spa', 'fra', 'ita']

function findLang(code: string) {
  return LANGUAGES.find((l) => l.code === code)
}

// Fallback minutes (see billing.ts MINUTES_PER_1000_CREDITS_FALLBACK)
const MINUTES_PER_1000_FALLBACK = 20
const REAL_CONV_RATIO = 3

export default function SignUpPage() {
  const [selectedCode, setSelectedCode] = useState<string>('deu')
  const [showMore, setShowMore] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [features, setFeatures] = useState<FeatureBundle | null>(null)
  const [irisMins, setIrisMins] = useState(MINUTES_PER_1000_FALLBACK)

  // Fetch public feature flags (unauthenticated) — also includes billing stats.
  useEffect(() => {
    fetch('/api/features/public')
      .then((r) => r.json() as Promise<{ features?: FeatureBundle; billing?: { minutes_per_1000_credits?: number } }>)
      .then((d) => {
        setFeatures(d.features ?? {})
        const v = d.billing?.minutes_per_1000_credits
        if (typeof v === 'number' && v > 0) setIrisMins(v)
      })
      .catch(() => setFeatures({}))
  }, [])

  const realMins = Math.round(irisMins * REAL_CONV_RATIO)

  const multiLang = isMultiLanguageEnabled(features ?? undefined)

  const selectedLang = findLang(selectedCode)

  // Filter languages for search
  const searchResults = searchQuery.trim()
    ? LANGUAGES.filter(
        (l) =>
          l.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          l.english.toLowerCase().includes(searchQuery.toLowerCase()),
      ).slice(0, 8)
    : LANGUAGES.slice(0, 12)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!turnstileToken) {
      setError('Still checking that you are human. Try again in a moment.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      // When multi-language is off, always sign up in German.
      const langToSend = multiLang
        ? (selectedLang
            ? { code: selectedLang.code, name: selectedLang.name, english: selectedLang.english }
            : GERMAN)
        : GERMAN
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password, lang: langToSend, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { user?: unknown; error?: string }
      if (!res.ok) {
        setAttempt((n) => n + 1)
        setError(data.error || `Sign up failed (${res.status})`)
        return
      }
      // Success — navigate to app
      window.location.href = '/'
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed')
    } finally {
      setBusy(false)
    }
  }

  const selectLang = (code: string) => {
    setSelectedCode(code)
    setShowMore(false)
    setSearchQuery('')
  }

  const isQuickSelected =
    QUICK_LANGS.includes(selectedCode) && !showMore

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
        <h1 className="authpage-h1">Create your account</h1>
        <p className="authpage-welcome">
          1,000 welcome credits when you confirm your email, about {irisMins} Iris voice minutes, an estimated {realMins} min of real conversation time.
        </p>

        {/* Language chips — only shown when multi-language is enabled */}
        {multiLang && (
          <div className="authpage-lang-group">
            <span className="authpage-lang-label">I WANT TO LEARN</span>
            <div className="authpage-lang-chips" role="radiogroup" aria-label="Language to learn">
              {QUICK_LANGS.map((code) => {
                const l = findLang(code)
                if (!l) return null
                const on = selectedCode === code && !showMore
                return (
                  <button
                    key={code}
                    role="radio"
                    aria-checked={on}
                    onClick={() => selectLang(code)}
                    className={`authpage-lang-chip${on ? ' authpage-lang-chip-active' : ''}`}
                  >
                    {l.name}
                  </button>
                )
              })}
              <button
                role="radio"
                aria-checked={showMore || (!isQuickSelected && selectedCode !== '')}
                onClick={() => setShowMore(!showMore)}
                className={`authpage-lang-chip${showMore || (!QUICK_LANGS.includes(selectedCode)) ? ' authpage-lang-chip-active' : ''}`}
              >
                {showMore || !QUICK_LANGS.includes(selectedCode)
                  ? (selectedLang && !QUICK_LANGS.includes(selectedCode) ? selectedLang.name : 'More')
                  : 'More'}
              </button>
            </div>

            {/* Search dropdown */}
            {showMore && (
              <div className="authpage-lang-search-wrap">
                <label htmlFor="lang-search" className="sr-only">Search languages</label>
                <input
                  id="lang-search"
                  type="text"
                  placeholder="Search 50+ languages"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="authpage-lang-search"
                  autoFocus
                />
                <div className="authpage-lang-results">
                  {searchResults.map((l) => (
                    <button
                      key={l.code}
                      onClick={() => selectLang(l.code)}
                      className="authpage-lang-result"
                    >
                      <span>{l.name}</span>
                      <span className="authpage-lang-result-en">{l.english}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <form className="authpage-form" onSubmit={onSubmit}>
          <label htmlFor="su-email" className="authpage-label">
            EMAIL
            <input
              id="su-email"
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

          <label htmlFor="su-pw" className="authpage-label">
            PASSWORD
            <input
              id="su-pw"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              className="authpage-input"
            />
          </label>

          {error && <div className="authpage-error">{error}</div>}

          <TurnstileBox onToken={setTurnstileToken} attempt={attempt} />

          <button type="submit" disabled={busy} className="btn btn-md btn-primary btn--full">
            {busy ? '…' : (multiLang ? `Start talking in ${selectedLang?.name ?? 'German'}` : 'Start talking in German')}
          </button>
        </form>

        <p className="authpage-legal">
          By creating an account you agree to the{' '}
          <a href="/terms" target="_blank" rel="noopener" className="authpage-legal-link">Terms</a>
          {' '}and{' '}
          <a href="/privacy" target="_blank" rel="noopener" className="authpage-legal-link">Privacy policy</a>.
          {' '}We'll send a link to confirm your email.
        </p>

        <div className="authpage-footer-link-row">
          <p className="authpage-alt-link">
            Already have an account?{' '}
            <a href="/sign-in" className="authpage-alt-action">Sign in</a>
          </p>
        </div>
      </main>
    </div>
  )
}
