/**
 * ErrorBoundary — class-component error boundaries for iris.
 *
 * React error boundaries must be class components; there is no hook
 * equivalent.
 *
 * FeedbackFormSheet is rendered via createPortal to document.body
 * inside each boundary's fallback render. This means the sheet mounts
 * OUTSIDE the crashed React subtree and can open normally even if the
 * tree above it is broken.
 *
 * Auto-submit: componentDidCatch fires a silent POST to
 * /api/menu-feedback regardless of whether the user interacts with
 * the sheet.
 *
 * Variants:
 *   SurfaceErrorBoundary — wraps major surfaces (chat widget, quiz,
 *                          Progress, Billing). Inline fallback +
 *                          auto-opened crash report sheet. Shell stays
 *                          usable.
 *   AppErrorBoundary     — wraps the app root. Full-page reload prompt
 *                          + auto-opened crash report sheet.
 *   RaceErrorBoundary    — wraps the race modal. Slim fallback.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'
import { FeedbackFormSheet, type CrashDetails } from './FeedbackFormSheet'

// --- Silent crash auto-submit (fires regardless of sheet interaction) ---

function submitCrash(details: CrashDetails): void {
  const body = {
    kind: 'crash',
    text: '',
    site_version: document.documentElement.dataset.siteVersion ?? null,
    user_agent: navigator.userAgent,
    client_ts: Date.now(),
    crash_error: details.error,
    crash_stack: details.componentStack ?? null,
    crash_route: details.route ?? window.location.pathname,
    crash_data: JSON.stringify({
      buildVersion: details.buildVersion ?? null,
      url: window.location.href,
    }),
  }
  fetch('/api/menu-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {
    // intentionally silent — crash logging must not trigger more errors
  })
}

// --- SurfaceErrorBoundary ---

interface SurfaceBoundaryProps {
  children: ReactNode
  /** Short label for console output, e.g. "chat" or "quiz". */
  label?: string
}

interface SurfaceBoundaryState {
  hasError: boolean
  crashDetails: CrashDetails | null
  sheetOpen: boolean
}

export class SurfaceErrorBoundary
  extends Component<SurfaceBoundaryProps, SurfaceBoundaryState> {

  constructor(props: SurfaceBoundaryProps) {
    super(props)
    this.state = { hasError: false, crashDetails: null, sheetOpen: false }
    this.closeSheet = this.closeSheet.bind(this)
  }

  static getDerivedStateFromError(error: Error): Partial<SurfaceBoundaryState> {
    return {
      hasError: true,
      crashDetails: {
        error: error.message,
        route: window.location.pathname,
        buildVersion: document.documentElement.dataset.siteVersion ?? undefined,
      },
      sheetOpen: true,
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const label = this.props.label ?? 'unnamed'
    console.error(`[iris] surface error boundary (${label}) caught:`, error)
    const details: CrashDetails = {
      error: error.message,
      componentStack: info.componentStack ?? undefined,
      route: window.location.pathname,
      buildVersion: document.documentElement.dataset.siteVersion ?? undefined,
    }
    // Auto-submit before user touches the sheet
    submitCrash(details)
    // Update state to include componentStack (not available in getDerivedStateFromError)
    this.setState({ crashDetails: details })
  }

  closeSheet() {
    this.setState({ sheetOpen: false })
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <>
        <div
          className="surface-error-fallback"
          role="alert"
          data-testid="surface-error-fallback"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2rem',
            gap: '1rem',
            minHeight: '8rem',
            color: 'var(--text-primary, #e8dfd4)',
          }}
        >
          <p style={{ margin: 0, fontSize: '1rem', textAlign: 'center' }}>
            Something went wrong. Reload to continue.
          </p>
          <button
            className="btn btn-md btn-ghost"
            onClick={() => window.location.reload()}
            data-testid="surface-error-reload"
          >
            Reload
          </button>
        </div>
        {/* Portal to document.body — renders outside the crashed subtree */}
        <FeedbackFormSheet
          kind="crash"
          open={this.state.sheetOpen}
          onClose={this.closeSheet}
          crashDetails={this.state.crashDetails ?? undefined}
        />
      </>
    )
  }
}

// --- AppErrorBoundary ---

interface AppBoundaryState {
  hasError: boolean
  crashDetails: CrashDetails | null
  sheetOpen: boolean
}

export class AppErrorBoundary
  extends Component<{ children: ReactNode }, AppBoundaryState> {

  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false, crashDetails: null, sheetOpen: false }
    this.closeSheet = this.closeSheet.bind(this)
  }

  static getDerivedStateFromError(error: Error): Partial<AppBoundaryState> {
    return {
      hasError: true,
      crashDetails: {
        error: error.message,
        route: window.location.pathname,
        buildVersion: document.documentElement.dataset.siteVersion ?? undefined,
      },
      sheetOpen: true,
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[iris] app error boundary caught:', error)
    const details: CrashDetails = {
      error: error.message,
      componentStack: info.componentStack ?? undefined,
      route: window.location.pathname,
      buildVersion: document.documentElement.dataset.siteVersion ?? undefined,
    }
    submitCrash(details)
    this.setState({ crashDetails: details })
  }

  closeSheet() {
    this.setState({ sheetOpen: false })
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100dvh',
          gap: '1rem',
          padding: '2rem',
          background: 'var(--bg-page, #1a1714)',
          color: 'var(--text-primary, #e8dfd4)',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <p style={{ margin: 0, fontSize: '1rem', textAlign: 'center' }}>
          Something went wrong. Please reload the page.
        </p>
        {this.state.crashDetails && (
          <p style={{
            margin: 0, fontSize: '0.75rem', opacity: 0.5,
            textAlign: 'center', maxWidth: '32ch', wordBreak: 'break-word',
          }}>
            {this.state.crashDetails.error}
          </p>
        )}
        <button
          style={{
            padding: '0.5rem 1.25rem',
            borderRadius: '999px',
            border: '1px solid rgba(255,255,255,0.15)',
            background: 'transparent',
            color: 'inherit',
            cursor: 'pointer',
            fontSize: '0.9rem',
          }}
          onClick={() => window.location.reload()}
          data-testid="app-error-reload"
        >
          Reload
        </button>
        {/* Portal to document.body — attaches outside crashed subtree */}
        <FeedbackFormSheet
          kind="crash"
          open={this.state.sheetOpen}
          onClose={this.closeSheet}
          crashDetails={this.state.crashDetails ?? undefined}
        />
      </div>
    )
  }
}

// --- RaceErrorBoundary ---

function RaceErrorFallback({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="quiz-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-label="Race error"
      style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        gap: '1rem', padding: '2rem',
      }}
    >
      <p style={{ margin: 0, fontSize: '1rem', color: 'var(--text-primary, #e8dfd4)' }}>
        Something went wrong with the race.
      </p>
      <button className="btn btn-md btn-ghost" onClick={onClose}>
        Back to chat
      </button>
    </div>
  )
}

interface RaceBoundaryProps {
  onClose: () => void
  children: ReactNode
}
interface RaceBoundaryState {
  hasError: boolean
}

export class RaceErrorBoundary
  extends Component<RaceBoundaryProps, RaceBoundaryState> {

  constructor(props: RaceBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): RaceBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[iris] race error boundary caught:', error, info.componentStack)
    submitCrash({
      error: error.message,
      componentStack: info.componentStack ?? undefined,
      route: window.location.pathname,
      buildVersion: document.documentElement.dataset.siteVersion ?? undefined,
    })
  }

  render() {
    if (this.state.hasError) {
      return <RaceErrorFallback onClose={this.props.onClose} />
    }
    return this.props.children
  }
}
