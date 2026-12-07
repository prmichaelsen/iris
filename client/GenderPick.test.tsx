// @vitest-environment jsdom
/**
 * Component tests for GenderPickActive double-tap advance.
 *
 * Tests:
 *   GenderPickActive double-tap:
 *     - second tap on selected article advances immediately (no 400ms wait)
 *     - tap on a different article after selecting does nothing
 *     - second tap on last item calls onSubmit
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react'
import { GenderPickActive } from './widgets/GenderPick'
import type { GenderPickWidget } from '../shared/types/widgets'

afterEach(cleanup)

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeGpWidget(numCards = 2): GenderPickWidget {
  return {
    type: 'gender-pick',
    widget_id: 'gp-w1',
    cards: Array.from({ length: numCards }, (_, i) => ({
      card_id: `gp-c${i}`,
      noun: `Nomen${i}`,
      correct_article: 'der' as const,
    })),
  }
}

// ---------------------------------------------------------------------------
// GenderPickActive: double-tap
// ---------------------------------------------------------------------------

describe('GenderPickActive double-tap advance', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('second tap on selected article advances immediately without waiting 400ms', async () => {
    render(
      <GenderPickActive widget={makeGpWidget(2)} onSubmit={vi.fn()} />,
    )

    // Card 0 visible
    expect(screen.getByText('Nomen0')).toBeTruthy()

    // First tap: select "der"
    const derBtn = screen.getByRole('button', { name: /^der/i })
    await act(async () => { fireEvent.click(derBtn) })

    // Timer is pending but not yet fired
    // Second tap on "der" should advance immediately (no need to advance timer)
    await act(async () => { fireEvent.click(derBtn) })

    // Card 1 should be visible right away (no timer advance needed)
    expect(screen.getByText('Nomen1')).toBeTruthy()
  })

  it('tap on a different article after selecting does nothing', async () => {
    render(
      <GenderPickActive widget={makeGpWidget(2)} onSubmit={vi.fn()} />,
    )

    // First tap: select "der"
    const derBtn = screen.getByRole('button', { name: /^der/i })
    await act(async () => { fireEvent.click(derBtn) })

    // "die" should be disabled after selection
    const dieBtn = screen.getByRole('button', { name: /^die/i })
    expect((dieBtn as HTMLButtonElement).disabled).toBe(true)

    // Card 0 still visible
    expect(screen.getByText('Nomen0')).toBeTruthy()
  })

  it('second tap on last card calls onSubmit', async () => {
    const onSubmit = vi.fn()
    render(
      <GenderPickActive widget={makeGpWidget(1)} onSubmit={onSubmit} />,
    )

    const derBtn = screen.getByRole('button', { name: /^der/i })
    await act(async () => { fireEvent.click(derBtn) })

    // Second tap: should call onSubmit immediately (advance is synchronous, no timer)
    await act(async () => { fireEvent.click(derBtn) })

    // onSubmit is called synchronously in the click handler, no waitFor needed
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})
