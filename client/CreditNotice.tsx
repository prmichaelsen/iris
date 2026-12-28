/**
 * CreditNotice — persistent notice above the talk buttons when the user
 * is low on or out of credits.
 *
 * Low  (balance < LOW_BALANCE_THRESHOLD, >= PREFLIGHT_MIN_CREDITS):
 *   "You're running low on credits. / N credits left."
 *
 * Out  (balance < PREFLIGHT_MIN_CREDITS):
 *   "You're out of credits. / Top up to keep talking with Iris."
 *   Talk buttons disabled; Top up button stays.
 *
 * "Top up" calls onTopUp (opens the Billing page).
 *
 * Out and email not confirmed: the welcome credits are still waiting, so it
 * says so and offers "Resend email" in place of "Top up".
 */

import { useState } from 'react'
import {
  PREFLIGHT_MIN_CREDITS,
  LOW_BALANCE_THRESHOLD,
} from '../shared/billing-constants'

interface CreditNoticeProps {
  balance: number
  onTopUp: () => void
  needsEmailConfirm?: boolean
}

export function CreditNotice({ balance, onTopUp, needsEmailConfirm }: CreditNoticeProps) {
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const isOut = balance < PREFLIGHT_MIN_CREDITS
  const isLow = !isOut && balance < LOW_BALANCE_THRESHOLD

  if (!isOut && !isLow) return null

  const awaitingEmail = isOut && needsEmailConfirm
  const onResend = async () => {
    setResend('sending')
    try {
      const res = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(15_000),
      })
      setResend(res.ok ? 'sent' : 'failed')
    } catch {
      setResend('failed')
    }
  }

  return (
    <div
      className={`credit-notice${isOut ? ' credit-notice-out' : ''}`}
      role="status"
      aria-live="polite"
    >
      {/* Lucide credit-card icon */}
      <svg
        className="credit-notice-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
      </svg>

      <span className="credit-notice-text">
        {awaitingEmail ? (
          <>
            {'Confirm your email to get 1,000 free credits.'}
            <span className="credit-notice-sub">
              {resend === 'sent' ? 'Sent. Check your inbox and spam folder.'
                : resend === 'failed' ? 'Could not send. Try again in a few minutes.'
                : 'Follow the link we sent you, then reload.'}
            </span>
          </>
        ) : isOut ? (
          <>
            {"You're out of credits."}
            <span className="credit-notice-sub">Top up to keep talking with Iris.</span>
          </>
        ) : (
          <>
            {"You're running low on credits."}
            <span className="credit-notice-sub">{balance.toLocaleString()} credits left.</span>
          </>
        )}
      </span>

      {awaitingEmail ? (
        <button
          className="live-toggle credit-notice-topup"
          onClick={onResend}
          disabled={resend === 'sending' || resend === 'sent'}
          aria-label="Resend confirmation email"
        >
          Resend
        </button>
      ) : (
        <button
          className="live-toggle credit-notice-topup"
          onClick={onTopUp}
          aria-label="Top up credits"
        >
          Top up
        </button>
      )}
    </div>
  )
}

/** True when the user has fewer than PREFLIGHT_MIN_CREDITS and cannot talk. */
export function isOutOfCredits(balance: number): boolean {
  return balance < PREFLIGHT_MIN_CREDITS
}
