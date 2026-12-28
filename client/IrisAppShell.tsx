/**
 * IrisAppShell — shared app shell for iris v1 visual frame.
 *
 * Used by IrisAppV2 to get the full app shell (header, overlays,
 * footer) without changing IrisAppV1 behavior. Shell manages:
 *   - App header with ... menu (Progress, Letters, Billing, Lang,
 *     Sign out)
 *   - Unread letters fetch on mount
 *   - Language change sheet
 *   - BillingPage / ProgressPage / LettersPage overlays
 *   - WordStudyView (registered via WordHoverText callback)
 *   - CreditNotice (low-balance / out-of-credits) above the footer
 *
 * Balance is supplied by the caller (IrisAppV2) so it can be kept in
 * sync with WS balance_update messages without a reload.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { searchLanguages, findLanguage } from './languages'
import { registerWordStudyCallback, type WordDefinition } from './WordHoverText'
import { WordStudyView } from './WordStudyView'
import { ConfirmationSheet, type ConfirmOutcome } from './ConfirmationSheet'
import BillingPage from './BillingPage'
import { redeemUnfinished } from './apple-iap'
import ProgressPage from './ProgressPage'
import LettersPage from './LettersPage'
import SettingsPage from './SettingsPage'
import HelpPage, { type HelpOpenTarget } from './HelpPage'
import { FeedbackFormSheet } from './FeedbackFormSheet'
import { SurfaceErrorBoundary } from './ErrorBoundary'
import { isMultiLanguageEnabled } from './multi-lang'
import { CreditNotice } from './CreditNotice'
import { LOW_BALANCE_THRESHOLD } from '../shared/billing-constants'
import type { AuthUser } from './AuthGate'
import { isLiveWebrtcEnabled } from './live-webrtc'

const IrisMyMemories = lazy(() => import('./IrisMyMemories'))

interface AppShellProps {
  user: AuthUser
  signOut: () => Promise<void>
  /** Current target language code, e.g. 'deu'. Defaults to user.targetLang?.code. */
  lang?: string
  /** Called when the user confirms a language change from the language sheet. */
  onLangChange?: (code: string) => void
  /** Content for the footer area (the talk button). */
  footer: React.ReactNode
  children: React.ReactNode
  /**
   * Called when the user changes speaking speed in Settings.
   * Caller should forward to the live DO via WS message.
   */
  onSpeedChange?: (speed: number) => void
  /**
   * Current credit balance. When set, the shell shows the balance in the
   * ... menu and renders a CreditNotice above the footer when it falls
   * below LOW_BALANCE_THRESHOLD (100) or PREFLIGHT_MIN_CREDITS (20).
   * Null while the first /api/billing fetch is in flight.
   */
  balance?: number | null
  /**
   * Called when the user taps Start on a help entry. Caller should send
   * a help_start WS message to the DO so Iris begins the activity.
   */
  onHelpStart?: (slug: string, title: string) => void
  /**
   * Text-only mode (users.text_only_mode). Settings opens for every user
   * (no weblab) and shows the text-only switch when onTextOnlyChange is set;
   * only the speaking-speed section (with its Play sample voice preview) is
   * behind the iris-speaking-speed weblab.
   * Every user needs Settings: the mic gate's "Type instead" turns text-only
   * mode on, and Settings is the way back to voice.
   */
  textOnlyMode?: boolean | null
  onTextOnlyChange?: (on: boolean) => void
}

export default function IrisAppShell({
  user, signOut, lang: langProp, onLangChange, footer, children, onSpeedChange,
  balance = null, onHelpStart, textOnlyMode = null, onTextOnlyChange,
}: AppShellProps) {
  const [lang, setLang] = useState<string>(langProp ?? user.targetLang?.code ?? 'auto')

  useEffect(() => {
    if (langProp !== undefined) setLang(langProp)
  }, [langProp])

  const menuRef = useRef<HTMLElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [progressOpen, setProgressOpen] = useState(false)
  const [billingOpen, setBillingOpen] = useState(false)
  const [lettersOpen, setLettersOpen] = useState(false)
  const [memoriesOpen, setMemoriesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [langSheetOpen, setLangSheetOpen] = useState(false)
  const [langSheetQuery, setLangSheetQuery] = useState('')
  const [langSheetSelection, setLangSheetSelection] = useState<string | null>(null)
  const langSheetRef = useRef<HTMLDivElement>(null)
  const langSheetPrevFocusRef = useRef<Element | null>(null)
  const [lettersUnread, setLettersUnread] = useState(0)
  const [wordStudyDef, setWordStudyDef] = useState<WordDefinition | null>(null)
  const [confirmOutcome, setConfirmOutcome] = useState<ConfirmOutcome | null>(null)
  const [confirmRef, setConfirmRef] = useState<string | null>(null)

  // Email confirmation URL params — worker redirects here with outcome param
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const url = new URL(window.location.href)
    if (params.get('confirmed') === '1') {
      setConfirmOutcome('confirmed')
      url.searchParams.delete('confirmed')
      window.history.replaceState({}, '', url.toString())
    } else if (params.get('confirm_already') === '1') {
      setConfirmOutcome('already')
      url.searchParams.delete('confirm_already')
      window.history.replaceState({}, '', url.toString())
    } else if (params.get('confirm_error') === '1') {
      setConfirmOutcome('error')
      const ref = params.get('ref')
      if (ref) setConfirmRef(ref)
      url.searchParams.delete('confirm_error')
      url.searchParams.delete('ref')
      window.history.replaceState({}, '', url.toString())
    }
  }, [])

  useEffect(() => {
    fetch('/api/letters/unread-count')
      .then((r) => r.json())
      .then((d: unknown) => {
        const data = d as Record<string, unknown>
        if (typeof data.count === 'number') setLettersUnread(data.count)
      })
      .catch(() => {/* silent */})
  }, [])

  // Auto-open billing overlay when Stripe redirects to /billing (or /billing?success=1).
  // Rewrites the URL to / (preserving any search params like ?success=1) so BillingPage
  // can detect the success param normally, and so the address bar shows a clean URL.
  useEffect(() => {
    if (window.location.pathname === '/billing') {
      const search = window.location.search
      window.history.replaceState({}, '', '/' + search)
      setBillingOpen(true)
    }
  }, [])

  // iPhone app: credit Apple purchases that were approved or redeemed late.
  useEffect(() => {
    const redeem = () => { if (document.visibilityState === 'visible') void redeemUnfinished() }
    redeem()
    document.addEventListener('visibilitychange', redeem)
    return () => document.removeEventListener('visibilitychange', redeem)
  }, [])

  useEffect(() => {
    registerWordStudyCallback((def) => setWordStudyDef(def))
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  // Focus trap + Escape dismissal + focus restoration for the lang sheet.
  useEffect(() => {
    if (!langSheetOpen) return
    const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled])'
    // Store current focus so we can restore it on close.
    langSheetPrevFocusRef.current = document.activeElement
    const sheet = langSheetRef.current
    if (sheet) {
      const first = sheet.querySelector<HTMLElement>(FOCUSABLE)
      first?.focus()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setLangSheetOpen(false)
        return
      }
      if (e.key !== 'Tab') return
      const s = langSheetRef.current
      if (!s) return
      const focusable = Array.from(s.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) return
      const firstEl = focusable[0]
      const lastEl = focusable[focusable.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === firstEl) {
          e.preventDefault()
          lastEl.focus()
        }
      } else {
        if (document.activeElement === lastEl) {
          e.preventDefault()
          firstEl.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      const prev = langSheetPrevFocusRef.current
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [langSheetOpen])

  const openLangSheet = useCallback(() => {
    setMenuOpen(false)
    setLangSheetQuery('')
    setLangSheetSelection(lang !== 'auto' ? lang : null)
    setLangSheetOpen(true)
  }, [lang])

  const confirmLangSheet = useCallback(() => {
    if (langSheetSelection) {
      setLang(langSheetSelection)
      onLangChange?.(langSheetSelection)
    }
    setLangSheetOpen(false)
  }, [langSheetSelection, onLangChange])

  const currentLangMeta = lang !== 'auto' ? findLanguage(lang) : null

  const sheetUserChats = useMemo(
    () => (currentLangMeta ? [currentLangMeta] : []),
    [currentLangMeta],
  )

  const sheetAllLangs = useMemo(() => {
    const userSet = new Set(sheetUserChats.map((m) => m.code))
    return searchLanguages(langSheetQuery, 100).filter((l) => !userSet.has(l.code))
  }, [langSheetQuery, sheetUserChats])

  const selectionMeta = langSheetSelection ? findLanguage(langSheetSelection) : null
  const selectionIsExisting = langSheetSelection
    ? sheetUserChats.some((m) => m.code === langSheetSelection)
    : false

  const multiLang = isMultiLanguageEnabled(user.features)

  return (
    <main className="app">
      {/* Compact 56px header */}
      <header className="app-header" ref={menuRef}>
        <span className="app-title">Iris</span>
        {multiLang && currentLangMeta && (
          <span className="lang-pill" data-testid="lang-pill">{currentLangMeta.name}</span>
        )}
        <button
          className="more-btn"
          aria-label="More"
          aria-expanded={menuOpen}
          aria-haspopup="true"
          onClick={() => setMenuOpen((v) => !v)}
          data-testid="more-btn"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <circle cx="4" cy="10" r="1.8" />
            <circle cx="10" cy="10" r="1.8" />
            <circle cx="16" cy="10" r="1.8" />
          </svg>
        </button>
        {menuOpen && (
          <div className="more-menu" role="menu" data-testid="more-menu">
            <div className="more-menu-email">
              <span className="more-menu-label">SIGNED IN AS</span>
              <span className="more-menu-user">{user.email}</span>
            </div>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setProgressOpen(true) }}
              data-testid="progress-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="12" width="4" height="9" rx="1" /><rect x="10" y="7" width="4" height="14" rx="1" /><rect x="17" y="2" width="4" height="19" rx="1" />
              </svg>
              Progress
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setLettersOpen(true) }}
              data-testid="letters-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2" /><path d="M2 7l10 7 10-7" />
              </svg>
              Letters
              {lettersUnread > 0 && (
                <span className="more-menu-badge">{lettersUnread}</span>
              )}
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setBillingOpen(true) }}
              data-testid="billing-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" />
              </svg>
              Billing
              {balance !== null && (
                <span
                  className={`more-menu-balance${balance < LOW_BALANCE_THRESHOLD ? ' more-menu-balance-low' : ''}`}
                  data-testid="menu-balance"
                >
                  {balance.toLocaleString()} cr
                </span>
              )}
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setMemoriesOpen(true) }}
              data-testid="memories-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 2v8l3-3 3 3V2" />
                <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
              </svg>
              Memories
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setSettingsOpen(true) }}
              data-testid="settings-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              Settings
            </button>
            <div className="more-menu-divider" />
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setFeedbackOpen(true) }}
              data-testid="send-feedback-btn"
            >
              {/* message-square */}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              Send feedback
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setReportOpen(true) }}
              data-testid="report-problem-btn"
            >
              {/* circle-alert */}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              Report a problem
            </button>
            <button className="more-menu-item" role="menuitem"
              onClick={() => { setMenuOpen(false); setHelpOpen(true) }}
              data-testid="help-btn"
            >
              {/* circle-help */}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <path d="M12 17h.01" />
              </svg>
              Help
            </button>
            {multiLang && (
              <>
                <div className="more-menu-divider" />
                <button className="more-menu-item" role="menuitem" onClick={openLangSheet} data-testid="change-language-btn">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                  </svg>
                  Change language
                </button>
              </>
            )}
            <button className="more-menu-item more-menu-signout" role="menuitem" onClick={signOut} data-testid="sign-out-btn">
              Sign out
            </button>
            <div className="more-menu-divider" />
            <div className="more-menu-legal">
              <a href="/terms" target="_blank" rel="noopener">Terms</a>
              {' · '}
              <a href="/privacy" target="_blank" rel="noopener">Privacy</a>
            </div>
          </div>
        )}
      </header>

      {/* Email confirmation sheet — shown when user arrives via email confirm link */}
      <ConfirmationSheet
        outcome={confirmOutcome}
        resendRef={confirmRef}
        onClose={() => { setConfirmOutcome(null); setConfirmRef(null) }}
      />

      {/* Main content area */}
      {children}

      {/* Low-balance / out-of-credits notice — sits between conversation
          and footer; shortens the transcript area, Virtuoso followOutput
          keeps the user pinned to the bottom automatically. */}
      {balance !== null && (
        <CreditNotice balance={balance} needsEmailConfirm={user.emailVerified === false} onTopUp={() => { setMenuOpen(false); setBillingOpen(true) }} />
      )}

      {/* Footer (talk button slot) */}
      <footer data-testid="app-shell-footer">
        {footer}
      </footer>

      {/* Language change sheet — only shown when multi-language is enabled */}
      {multiLang && langSheetOpen && (
        <div
          className="lang-sheet-overlay lang-sheet-overlay--t1"
          onClick={() => setLangSheetOpen(false)}
          data-testid="lang-sheet-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lang-sheet-heading"
        >
          <div className="lang-sheet" onClick={(e) => e.stopPropagation()} data-testid="lang-sheet" ref={langSheetRef}>
            <div className="lang-sheet-title-row">
              <h2 className="lang-sheet-title" id="lang-sheet-heading">Change language</h2>
            </div>
            <input
              type="text"
              className="lang-sheet-search"
              aria-label="Search languages"
              placeholder="Search 50+ languages"
              value={langSheetQuery}
              onChange={(e) => setLangSheetQuery(e.target.value)}
              autoComplete="off"
              data-testid="lang-sheet-search"
            />
            <div className="lang-sheet-lists">
              {sheetUserChats.length > 0 && (
                <>
                  <div className="lang-sheet-section">YOUR CHATS</div>
                  <ul className="lang-sheet-list" role="listbox">
                    {sheetUserChats.map((meta) => {
                      const isSelected = meta.code === langSheetSelection
                      return (
                        <li key={meta.code} role="option" aria-selected={isSelected}
                          className={`lang-sheet-item${isSelected ? ' is-selected' : ''}`}
                          onClick={() => setLangSheetSelection(meta.code)}
                        >
                          <span className="lang-sheet-item-name">{meta.name}</span>
                          <span className="lang-sheet-item-sub">{meta.english}</span>
                          {meta.code === lang && (
                            <svg className="lang-sheet-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="current">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
              <div className="lang-sheet-section">ALL LANGUAGES</div>
              <ul className="lang-sheet-list" role="listbox">
                {sheetAllLangs.map((meta) => {
                  const isSelected = meta.code === langSheetSelection
                  return (
                    <li key={meta.code} role="option" aria-selected={isSelected}
                      className={`lang-sheet-item${isSelected ? ' is-selected' : ''}`}
                      onClick={() => setLangSheetSelection(meta.code)}
                    >
                      <span className="lang-sheet-item-name">{meta.name}</span>
                      <span className="lang-sheet-item-sub">{meta.english}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
            <div className="lang-sheet-footer">
              {selectionMeta && (
                <button className="btn btn-md btn-primary btn--full" onClick={confirmLangSheet} data-testid="lang-sheet-confirm">
                  {selectionIsExisting
                    ? `Continue in ${selectionMeta.name}`
                    : `Start in ${selectionMeta.name}`}
                </button>
              )}
              <button className="btn btn-sm btn-ghost btn--full" onClick={() => setLangSheetOpen(false)} data-testid="lang-sheet-cancel">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {billingOpen && (
        <SurfaceErrorBoundary label="billing">
          <BillingPage onClose={() => setBillingOpen(false)} liveCalls={isLiveWebrtcEnabled(user.features)} />
        </SurfaceErrorBoundary>
      )}
      {progressOpen && (
        <SurfaceErrorBoundary label="progress">
          <ProgressPage
            lang={lang !== 'auto' ? lang : 'deu'}
            langName={currentLangMeta?.english ?? 'German'}
            onClose={() => setProgressOpen(false)}
          />
        </SurfaceErrorBoundary>
      )}
      {lettersOpen && (
        <SurfaceErrorBoundary label="letters">
          <LettersPage onClose={() => setLettersOpen(false)} />
        </SurfaceErrorBoundary>
      )}
      {memoriesOpen && (
        <Suspense fallback={null}>
          <IrisMyMemories onClose={() => setMemoriesOpen(false)} />
        </Suspense>
      )}
      {wordStudyDef && (
        <WordStudyView
          def={wordStudyDef}
          language={lang !== 'auto' ? lang : 'deu'}
          onClose={() => setWordStudyDef(null)}
        />
      )}
      {settingsOpen && (
        <SettingsPage
          onClose={() => setSettingsOpen(false)}
          onSpeedChange={onSpeedChange}
          features={user.features}
          textOnlyMode={textOnlyMode}
          onTextOnlyChange={onTextOnlyChange}
        />
      )}
      <FeedbackFormSheet
        kind="feedback"
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
      <FeedbackFormSheet
        kind="bug"
        open={reportOpen}
        onClose={() => setReportOpen(false)}
      />
      {helpOpen && (
        <HelpPage
          onClose={() => setHelpOpen(false)}
          onHelpStart={(slug, title) => {
            setHelpOpen(false)
            onHelpStart?.(slug, title)
          }}
          onOpenTarget={(target: HelpOpenTarget) => {
            setHelpOpen(false)
            if (target === 'progress')  { setProgressOpen(true); return }
            if (target === 'letters')   { setLettersOpen(true);  return }
            if (target === 'memories')  { setMemoriesOpen(true); return }
            if (target === 'billing')   { setBillingOpen(true);  return }
            if (target === 'report')    { setReportOpen(true);   return }
            if (target === 'feedback')  { setFeedbackOpen(true); return }
          }}
        />
      )}
    </main>
  )
}
