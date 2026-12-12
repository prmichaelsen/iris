/**
 * ConfirmationSheet — email confirmation outcome sheet.
 *
 * Shows one of three states after a user follows an email confirm link:
 *   'confirmed'  — Email confirmed!             [Ok, let's go!]
 *   'already'    — Email already confirmed!     [Ok, let's go!]
 *   'error'      — Link expired or invalid      [Resend] [Later]
 *
 * Phone: slides up from bottom (bs-* classes).
 * Desktop: centred modal (bs CSS promotes at >=768px).
 * Escape / scrim tap closes; focus trap and return-focus.
 */

import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { InlineSpinner } from './InlineSpinner'

const FOCUSABLE_SEL = 'button:not([disabled]),a[href],input:not([disabled])'

export type ConfirmOutcome = 'confirmed' | 'already' | 'error'

interface ConfirmationSheetProps {
  outcome: ConfirmOutcome | null
  /** Opaque ref from ?ref= URL param — allows signed-out resend. */
  resendRef?: string | null
  onClose: () => void
}

function titleFor(outcome: ConfirmOutcome): string {
  switch (outcome) {
    case 'confirmed': return 'Email confirmed!'
    case 'already':  return 'Email already confirmed!'
    case 'error':    return 'Email confirmation link expired or invalid'
  }
}

/** POST /api/auth/resend-confirmation — returns { ok: true } always */
async function postResend(ref?: string | null): Promise<void> {
  await fetch('/api/auth/resend-confirmation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ref ? { ref } : {}),
  })
}

export function ConfirmationSheet({ outcome, resendRef, onClose }: ConfirmationSheetProps) {
  const sheetRef  = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLElement | null>(null)

  // For 'error' outcome: 'idle' | 'sending' | 'sent' | 'failed'
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')

  // Capture the element that opened the sheet so focus returns there on close.
  useEffect(() => {
    if (outcome) {
      triggerRef.current = document.activeElement as HTMLElement | null
    } else {
      triggerRef.current?.focus()
      setResendState('idle')
    }
  }, [outcome])

  // Focus trap + Escape key
  useEffect(() => {
    if (!outcome) return
    const sheet = sheetRef.current
    if (!sheet) return
    const first = sheet.querySelector<HTMLElement>(FOCUSABLE_SEL)
    first?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (!sheet) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SEL))
      if (focusable.length === 0) return
      if (e.shiftKey) {
        if (document.activeElement === focusable[0]) {
          e.preventDefault()
          focusable[focusable.length - 1].focus()
        }
      } else {
        if (document.activeElement === focusable[focusable.length - 1]) {
          e.preventDefault()
          focusable[0].focus()
        }
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [outcome, onClose])

  if (!outcome) return null

  const sheetId = 'confirm-sheet-title'

  async function handleResend() {
    setResendState('sending')
    try {
      await postResend(resendRef)
      setResendState('sent')
      setTimeout(() => onClose(), 2000)
    } catch {
      setResendState('failed')
    }
  }

  return createPortal(
    <div
      className="bs-scrim"
      aria-modal="true"
      role="dialog"
      aria-labelledby={sheetId}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bs-sheet" ref={sheetRef}>
        <div className="bs-handle" aria-hidden="true" />
        <h2 className="bs-title" id={sheetId}>{titleFor(outcome)}</h2>

        <div className="bs-actions">
          {outcome !== 'error' && (
            <button
              className="btn btn-md btn-primary btn--full"
              onClick={onClose}
            >
              Ok, let&apos;s go!
            </button>
          )}

          {outcome === 'error' && resendState === 'idle' && (
            <>
              <button
                className="btn btn-md btn-primary btn--full"
                onClick={handleResend}
              >
                Resend
              </button>
              <button
                className="btn btn-md btn-ghost btn--full"
                onClick={onClose}
              >
                Later
              </button>
            </>
          )}

          {outcome === 'error' && resendState === 'sending' && (
            <button className="btn btn-md btn-primary btn--full" disabled>
              <InlineSpinner size={16} />
            </button>
          )}

          {outcome === 'error' && resendState === 'sent' && (
            <p className="bs-body" style={{ textAlign: 'center', margin: 0 }}>
              Sent. Check your email.
            </p>
          )}

          {outcome === 'error' && resendState === 'failed' && (
            <>
              <p className="bs-body confirm-sheet-error" style={{ textAlign: 'center', margin: '0 0 12px' }}>
                Could not send — please try again.
              </p>
              <button
                className="btn btn-md btn-primary btn--full"
                onClick={handleResend}
              >
                Retry
              </button>
              <button
                className="btn btn-md btn-ghost btn--full"
                onClick={onClose}
              >
                Later
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
