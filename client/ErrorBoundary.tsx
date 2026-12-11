/**
 * ErrorBoundary — class-component error boundaries for iris.
 *
 * React error boundaries must be class components; there is no hook equivalent.
 * Two variants are exported:
 *
 *   RaceErrorBoundary   — wraps the race modal; shows a slim "race crashed"
 *                         fallback with a Close button that navigates back to chat.
 *
 *   AppErrorBoundary    — wraps the entire app; shows a full-page reload prompt
 *                         so a stray render error never leaves the user on a
 *                         blank dark screen.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'

// ---- Race error fallback ----

function RaceErrorFallback({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="quiz-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-label="Race error"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', padding: '2rem' }}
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

export class RaceErrorBoundary extends Component<RaceBoundaryProps, RaceBoundaryState> {
  constructor(props: RaceBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): RaceBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[iris] race error boundary caught:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return <RaceErrorFallback onClose={this.props.onClose} />
    }
    return this.props.children
  }
}

// ---- App-level error fallback ----

function AppErrorFallback({ error }: { error: Error | null }) {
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
      {error && (
        <p style={{ margin: 0, fontSize: '0.75rem', opacity: 0.5, textAlign: 'center', maxWidth: '32ch', wordBreak: 'break-word' }}>
          {error.message}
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
      >
        Reload
      </button>
    </div>
  )
}

interface AppBoundaryState {
  hasError: boolean
  error: Error | null
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, AppBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): AppBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[iris] app error boundary caught:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return <AppErrorFallback error={this.state.error} />
    }
    return this.props.children
  }
}
