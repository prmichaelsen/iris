/**
 * FeedbackFormSheet — "Send feedback", "Report a problem", and crash report
 * bottom sheets.
 *
 * Usage (menu):
 *   <FeedbackFormSheet kind="feedback" open={open} onClose={close} />
 *   <FeedbackFormSheet kind="bug"      open={open} onClose={close} />
 *
 * Usage (crash boundary — auto-opened by ErrorBoundary):
 *   <FeedbackFormSheet kind="crash" open={open} onClose={close}
 *     crashDetails={{ error, componentStack, route }} />
 *
 * - Phone: slides up from bottom (.bs-scrim/.bs-sheet pattern).
 * - Desktop (hover+fine+768px+): centered modal.
 * - Primary button disabled while textarea empty/whitespace (except crash,
 *   which can be sent with no additional note).
 * - On submit: "Sending…" in-flight state.
 * - On success: in-sheet confirmation (circle-check, text, auto-close ~1.6s).
 * - On error: inline error, sheet stays open.
 * - Escape closes. Focus trapped. createPortal.
 */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ClientEventLog } from './client-event-log'

export type FeedbackKind = 'feedback' | 'bug' | 'crash'

export interface CrashDetails {
  error: string
  componentStack?: string
  route?: string
  buildVersion?: string
}

interface FeedbackFormSheetProps {
  kind: FeedbackKind
  open: boolean
  onClose: () => void
  /** Pre-filled crash context — only used when kind='crash'. */
  crashDetails?: CrashDetails
}

const FOCUSABLE = 'button:not([disabled]),textarea:not([disabled])'

type FormState = 'idle' | 'submitting' | 'success' | 'error'

const CONFIG = {
  feedback: {
    title: 'Send feedback',
    body: "Ideas, wishes, things you like or don't.",
    placeholder: "What's on your mind?",
    primaryLabel: 'Send',
    apiKind: 'other' as const,
    note: null,
    testId: 'feedback-sheet',
    requireText: true,
  },
  bug: {
    title: 'Report a problem',
    body: 'Describe what happened and what you expected to happen.',
    placeholder: 'What went wrong?',
    primaryLabel: 'Send report',
    apiKind: 'bug' as const,
    note: "We'll include the time, your browser and device, and the version of the site you were using.",
    testId: 'report-sheet',
    requireText: true,
  },
  crash: {
    title: 'Something went wrong',
    body: 'Iris ran into an error. Your report has been sent automatically. Add a note if you can.',
    placeholder: 'What were you doing? (optional)',
    primaryLabel: 'Send',
    apiKind: 'crash' as const,
    note: null,
    testId: 'crash-report-sheet',
    requireText: false,
  },
}

export function FeedbackFormSheet({
  kind, open, onClose, crashDetails,
}: FeedbackFormSheetProps) {
  const cfg = CONFIG[kind]
  const sheetRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const [text, setText] = useState('')
  const [state, setFormState] = useState<FormState>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  // bug kind only: attach the client-side event log to the report
  const [includeLog, setIncludeLog] = useState(true)

  // Store the element that opened the sheet so we can return focus
  useEffect(() => {
    if (open) {
      triggerRef.current = document.activeElement as HTMLElement
    }
  }, [open])

  // Reset form when opened
  useEffect(() => {
    if (open) {
      setText('')
      setFormState('idle')
      setErrorMsg(null)
      setIncludeLog(true)
    }
  }, [open, kind])

  // Auto-close after success
  useEffect(() => {
    if (state !== 'success') return
    const t = setTimeout(() => {
      onClose()
      triggerRef.current?.focus()
    }, 1600)
    return () => clearTimeout(t)
  }, [state, onClose])

  // Focus trap + Escape
  useEffect(() => {
    if (!open) return
    const sheet = sheetRef.current
    if (!sheet) return

    const first = sheet.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (!sheet) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE))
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
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  const isEmpty = text.trim().length === 0
  const canSubmit = cfg.requireText ? !isEmpty : true

  async function handleSubmit() {
    if ((cfg.requireText && isEmpty) || state === 'submitting') return
    setFormState('submitting')
    setErrorMsg(null)

    try {
      let endpoint = '/api/menu-feedback'
      let body: Record<string, unknown>

      if (kind === 'bug') {
        // Route "Report a problem" to the dedicated endpoint with event log
        const evtLog = ClientEventLog.instance()
        const events = includeLog ? evtLog.export() : []
        body = {
          user_text: text.trim(),
          conversation_id: evtLog.conversation_id || undefined,
          build_id: evtLog.build_id || undefined,
          page_load_id: evtLog.page_load_id,
          event_log: includeLog ? events : [],
        }
        endpoint = '/api/problem-report'
      } else {
        body = {
          kind: cfg.apiKind,
          text: text.trim(),
          site_version: document.documentElement.dataset.siteVersion ?? null,
          user_agent: navigator.userAgent,
          client_ts: Date.now(),
        }
        if (kind === 'crash' && crashDetails) {
          body.crash_error = crashDetails.error
          body.crash_stack = crashDetails.componentStack ?? null
          body.crash_route = crashDetails.route ?? window.location.pathname
          body.crash_data = JSON.stringify({
            buildVersion: crashDetails.buildVersion ?? null,
            url: window.location.href,
          })
        }
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error ?? `HTTP ${resp.status}`)
      }

      setFormState('success')
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Something went wrong. Please try again.',
      )
      setFormState('error')
    }
  }

  const content = (
    <div
      className="bs-scrim fbs-scrim"
      aria-modal="true"
      role="dialog"
      aria-labelledby="fbs-title"
      data-testid={cfg.testId}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bs-sheet fbs-sheet" ref={sheetRef}>
        <div className="bs-handle" aria-hidden="true" />

        {state === 'success' ? (
          <div className="fbs-confirm" data-testid="fbs-confirm">
            {/* circle-check icon, Lucide */}
            <svg
              width="40" height="40" viewBox="0 0 24 24"
              fill="none" stroke="var(--accent, #c75d3a)"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
              aria-hidden="true" className="fbs-confirm-icon"
            >
              <circle cx="12" cy="12" r="10" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
            <p className="fbs-confirm-text">
              {kind === 'crash' ? 'Report sent. Thank you.' : 'Thanks. We received your message.'}
            </p>
          </div>
        ) : (
          <>
            <h2 className="bs-title" id="fbs-title">{cfg.title}</h2>
            <p className="bs-body">{cfg.body}</p>
            {kind === 'crash' && crashDetails && (
              <div className="fbs-crash-detail" data-testid="fbs-crash-detail">
                <code className="fbs-crash-error">{crashDetails.error}</code>
              </div>
            )}
            <textarea
              className="fbs-textarea"
              placeholder={cfg.placeholder}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              disabled={state === 'submitting'}
              data-testid="fbs-textarea"
              style={{ fontSize: '16px' }}
            />
            {kind === 'bug' && (
              <label className="report-problem-log-row" data-testid="fbs-log-checkbox-row">
                <input
                  type="checkbox"
                  checked={includeLog}
                  onChange={(e) => setIncludeLog(e.target.checked)}
                  disabled={state === 'submitting'}
                  data-testid="fbs-log-checkbox"
                />
                <span className="report-problem-log-label">
                  Include event log
                  <span className="fbs-note">
                    Connection, mic, and voice-turn events from your last 10 minutes
                    — no audio, no message text.
                  </span>
                </span>
              </label>
            )}
            {cfg.note && kind !== 'bug' && (
              <p className="fbs-note" data-testid="fbs-note">{cfg.note}</p>
            )}
            {state === 'error' && errorMsg && (
              <p className="fbs-error" role="alert" data-testid="fbs-error">{errorMsg}</p>
            )}
            <div className="bs-actions">
              <button
                className="btn btn-md btn-primary btn--full"
                onClick={handleSubmit}
                disabled={!canSubmit || state === 'submitting'}
                data-testid="fbs-submit"
              >
                {state === 'submitting' ? 'Sending…' : cfg.primaryLabel}
              </button>
              <button
                className="btn btn-md btn-ghost btn--full"
                onClick={onClose}
                data-testid="fbs-cancel"
              >
                {kind === 'crash' ? 'Dismiss' : 'Cancel'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
