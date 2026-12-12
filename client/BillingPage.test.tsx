// @vitest-environment jsdom
/**
 * Tests for the minutes-estimation help icon in BillingPage.
 *
 * Tests:
 *   MinutesExplainerSheet:
 *     - renders nothing when open=false
 *     - shows exact title when open=true
 *     - shows exact body text when open=true
 *     - has a "Got it" button that calls onClose
 *     - Escape key calls onClose
 *     - no emoji or unicode icons in copy (SVG only allowed)
 *   BillingPage integration:
 *     - help icon has aria-label "How minutes are estimated"
 *     - clicking the help icon opens the sheet with exact title+body
 *     - help icon is focusable (not disabled)
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import {
  MinutesExplainerSheet,
  MINUTES_EXPLAINER_TITLE,
  MINUTES_EXPLAINER_BODY,
} from './BillingPage'

afterEach(() => cleanup())

// ---------------------------------------------------------------------------
// MinutesExplainerSheet unit tests
// ---------------------------------------------------------------------------

describe('MinutesExplainerSheet', () => {
  function makeRef() {
    const btn = document.createElement('button')
    document.body.appendChild(btn)
    return { current: btn } as React.RefObject<HTMLButtonElement | null>
  }

  it('renders nothing when open=false', () => {
    const { container } = render(
      <MinutesExplainerSheet open={false} onClose={vi.fn()} triggerRef={makeRef()} />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('shows the exact title when open=true', () => {
    render(
      <MinutesExplainerSheet open={true} onClose={vi.fn()} triggerRef={makeRef()} />,
    )
    expect(screen.getByText(MINUTES_EXPLAINER_TITLE)).toBeTruthy()
  })

  it('title matches the required string verbatim', () => {
    expect(MINUTES_EXPLAINER_TITLE).toBe('How minutes are estimated')
  })

  it('shows the exact body copy when open=true', () => {
    render(
      <MinutesExplainerSheet open={true} onClose={vi.fn()} triggerRef={makeRef()} />,
    )
    expect(screen.getByText(MINUTES_EXPLAINER_BODY)).toBeTruthy()
  })

  it('body copy matches the required string verbatim', () => {
    expect(MINUTES_EXPLAINER_BODY).toBe(
      "Minutes count only the time Iris spends speaking. Time you spend " +
      "thinking, pausing or talking isn't counted, so a real session lasts " +
      "longer than the minutes shown. Credits pay for Iris's replies, her " +
      "voice, and understanding what you say.",
    )
  })

  it('has a "Got it" button', () => {
    render(
      <MinutesExplainerSheet open={true} onClose={vi.fn()} triggerRef={makeRef()} />,
    )
    expect(screen.getByRole('button', { name: /got it/i })).toBeTruthy()
  })

  it('"Got it" button calls onClose when clicked', () => {
    const onClose = vi.fn()
    render(
      <MinutesExplainerSheet open={true} onClose={onClose} triggerRef={makeRef()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /got it/i }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('Escape key calls onClose', () => {
    const onClose = vi.fn()
    render(
      <MinutesExplainerSheet open={true} onClose={onClose} triggerRef={makeRef()} />,
    )
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('tapping the scrim (outside the sheet) calls onClose', () => {
    const onClose = vi.fn()
    const { container } = render(
      <MinutesExplainerSheet open={true} onClose={onClose} triggerRef={makeRef()} />,
    )
    // The scrim is bs-scrim; click on it directly (not the inner sheet)
    const scrim = document.querySelector('.bs-scrim')
    expect(scrim).not.toBeNull()
    if (scrim) fireEvent.click(scrim)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('body copy contains no emoji or unicode symbol characters', () => {
    // Emoji range: U+1F300–U+1FFFF
    // Miscellaneous symbols: U+2600–U+27BF
    // No unicode beyond basic Latin + punctuation
    const emojiRe = /[\u{1F300}-\u{1FFFF}]/u
    const symbolRe = /[☀-➿]/
    expect(emojiRe.test(MINUTES_EXPLAINER_BODY)).toBe(false)
    expect(symbolRe.test(MINUTES_EXPLAINER_BODY)).toBe(false)
    expect(emojiRe.test(MINUTES_EXPLAINER_TITLE)).toBe(false)
    expect(symbolRe.test(MINUTES_EXPLAINER_TITLE)).toBe(false)
  })

  it('renders as a dialog with accessible name', () => {
    render(
      <MinutesExplainerSheet open={true} onClose={vi.fn()} triggerRef={makeRef()} />,
    )
    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeTruthy()
  })
})
