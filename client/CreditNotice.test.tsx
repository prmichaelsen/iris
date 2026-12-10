// @vitest-environment jsdom
/**
 * Unit tests for CreditNotice and isOutOfCredits.
 *
 * Tests:
 *   CreditNotice:
 *     - renders nothing when balance >= LOW_BALANCE_THRESHOLD (100)
 *     - renders low-balance notice when balance < 100 and >= PREFLIGHT_MIN (20)
 *     - renders out-of-credits notice when balance < PREFLIGHT_MIN (20)
 *     - out notice has credit-notice-out class
 *     - low notice shows remaining credits
 *     - both states render a "Top up" button that calls onTopUp
 *     - out state: notice text says "out of credits"
 *     - out state: sub-text says "Top up to keep talking with Iris"
 *     - low state: sub-text shows the balance number
 *     - no emoji or unicode icons (SVG only)
 *   isOutOfCredits:
 *     - true when balance < 20
 *     - false when balance >= 20
 */

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { CreditNotice, isOutOfCredits } from './CreditNotice'
import { PREFLIGHT_MIN_CREDITS, LOW_BALANCE_THRESHOLD } from '../shared/billing-constants'

afterEach(() => cleanup())

// ---------------------------------------------------------------------------
// isOutOfCredits
// ---------------------------------------------------------------------------

describe('isOutOfCredits', () => {
  it('is true when balance < PREFLIGHT_MIN_CREDITS', () => {
    expect(isOutOfCredits(PREFLIGHT_MIN_CREDITS - 1)).toBe(true)
    expect(isOutOfCredits(0)).toBe(true)
    expect(isOutOfCredits(1)).toBe(true)
    expect(isOutOfCredits(19)).toBe(true)
  })

  it('is false when balance >= PREFLIGHT_MIN_CREDITS', () => {
    expect(isOutOfCredits(PREFLIGHT_MIN_CREDITS)).toBe(false)
    expect(isOutOfCredits(20)).toBe(false)
    expect(isOutOfCredits(50)).toBe(false)
    expect(isOutOfCredits(100)).toBe(false)
    expect(isOutOfCredits(1000)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// CreditNotice component
// ---------------------------------------------------------------------------

describe('CreditNotice', () => {
  const noop = vi.fn()

  it('renders nothing when balance is at or above LOW_BALANCE_THRESHOLD', () => {
    const { container } = render(
      <CreditNotice balance={LOW_BALANCE_THRESHOLD} onTopUp={noop} />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing when balance is well above threshold', () => {
    const { container } = render(<CreditNotice balance={500} onTopUp={noop} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders low-balance notice when balance is between PREFLIGHT_MIN and LOW threshold', () => {
    render(<CreditNotice balance={50} onTopUp={noop} />)
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.getByText(/running low on credits/i)).toBeTruthy()
    expect(screen.getByText(/50 credits left/i)).toBeTruthy()
  })

  it('renders out-of-credits notice when balance < PREFLIGHT_MIN_CREDITS', () => {
    render(<CreditNotice balance={PREFLIGHT_MIN_CREDITS - 1} onTopUp={noop} />)
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.getByText(/out of credits/i)).toBeTruthy()
    expect(screen.getByText(/top up to keep talking/i)).toBeTruthy()
  })

  it('out state has credit-notice-out class', () => {
    const { container } = render(<CreditNotice balance={5} onTopUp={noop} />)
    const notice = container.querySelector('.credit-notice')
    expect(notice?.classList.contains('credit-notice-out')).toBe(true)
  })

  it('low state does NOT have credit-notice-out class', () => {
    const { container } = render(<CreditNotice balance={50} onTopUp={noop} />)
    const notice = container.querySelector('.credit-notice')
    expect(notice?.classList.contains('credit-notice-out')).toBe(false)
  })

  it('renders a Top up button in low state', () => {
    render(<CreditNotice balance={80} onTopUp={noop} />)
    expect(screen.getByRole('button', { name: /top up/i })).toBeTruthy()
  })

  it('renders a Top up button in out state', () => {
    render(<CreditNotice balance={0} onTopUp={noop} />)
    expect(screen.getByRole('button', { name: /top up/i })).toBeTruthy()
  })

  it('Top up button calls onTopUp when clicked', () => {
    const onTopUp = vi.fn()
    render(<CreditNotice balance={5} onTopUp={onTopUp} />)
    fireEvent.click(screen.getByRole('button', { name: /top up/i }))
    expect(onTopUp).toHaveBeenCalledOnce()
  })

  it('low-balance notice shows the exact credit count', () => {
    render(<CreditNotice balance={37} onTopUp={noop} />)
    expect(screen.getByText(/37 credits left/i)).toBeTruthy()
  })

  it('renders an SVG icon, not an emoji', () => {
    const { container } = render(<CreditNotice balance={50} onTopUp={noop} />)
    const svgs = container.querySelectorAll('svg')
    expect(svgs.length).toBeGreaterThan(0)
    // No emoji or unicode-symbol characters in the notice text
    const textContent = container.textContent ?? ''
    // Simple sanity check: no non-ASCII in the visible notice text that looks like emoji
    expect(/[\u{1F000}-\u{1FFFF}]/u.test(textContent)).toBe(false)
  })

  it('notice disappears when balance recovers above LOW_BALANCE_THRESHOLD', () => {
    const { rerender, container } = render(<CreditNotice balance={5} onTopUp={noop} />)
    expect(container.querySelector('.credit-notice')).not.toBeNull()
    rerender(<CreditNotice balance={150} onTopUp={noop} />)
    expect(container.firstChild).toBeNull()
  })

  it('out state renders when balance is exactly PREFLIGHT_MIN_CREDITS - 1', () => {
    render(<CreditNotice balance={PREFLIGHT_MIN_CREDITS - 1} onTopUp={noop} />)
    expect(screen.getByText(/out of credits/i)).toBeTruthy()
  })

  it('low state renders when balance is exactly PREFLIGHT_MIN_CREDITS', () => {
    render(<CreditNotice balance={PREFLIGHT_MIN_CREDITS} onTopUp={noop} />)
    expect(screen.getByText(/running low on credits/i)).toBeTruthy()
  })

  it('no state at exactly LOW_BALANCE_THRESHOLD', () => {
    const { container } = render(
      <CreditNotice balance={LOW_BALANCE_THRESHOLD} onTopUp={noop} />,
    )
    expect(container.firstChild).toBeNull()
  })
})
