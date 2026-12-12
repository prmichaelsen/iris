// @vitest-environment jsdom
/**
 * Regression tests for the HomePage chat-preview word popover.
 *
 * Test plan
 * ---------
 * 1. Tapping one instance of a repeated German word ("bin" appears twice
 *    in the Iris message) opens exactly one popover — on the tapped token.
 * 2. The other token with the same word text does NOT show a popover.
 * 3. Tapping the same token again closes the popover.
 * 4. Tapping a different word moves the popover there (old one closes).
 *
 * Notes
 * -----
 * - jsdom window.innerWidth defaults to 0, so the viewport-clamp effect
 *   will run but won't throw.  We just verify popover counts, not position.
 * - The Iris message text is:
 *     "Almost! With gehen we use bin: Ich bin gestern ins Kino gegangen.
 *      And "it was great" is "Es war großartig!" Try saying it, and keep
 *      the o in groß long."
 *   "bin" appears at positions ~5 (after "use") and ~8 (after "Ich").
 *   Both are in DEMO_DEFS so both render as tappable demo-word-token spans.
 */

import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import HomePage from './HomePage'

afterEach(() => cleanup())

function getAllBinTokens() {
  // All spans with role="button" whose text content is exactly "bin"
  return screen
    .getAllByRole('button')
    .filter((el) => el.textContent?.trim() === 'bin' || el.textContent === 'bin')
}

function getOpenPopovers(container: HTMLElement) {
  // The popover element carries class word-popover (from the shared popover style)
  return container.querySelectorAll('.word-popover')
}

describe('DemoWord popover — single-instance open (regression: string-keyed multi-open)', () => {
  it('tapping one "bin" token opens exactly one popover', () => {
    const { container } = render(<HomePage />)
    const binTokens = getAllBinTokens()
    // The word "bin" appears twice in the demo Iris message
    expect(binTokens.length).toBeGreaterThanOrEqual(2)

    // Click the first "bin"
    fireEvent.click(binTokens[0])
    const popovers = getOpenPopovers(container)
    expect(popovers.length).toBe(1)
  })

  it('the second "bin" token does NOT show a popover when the first is tapped', () => {
    const { container } = render(<HomePage />)
    const binTokens = getAllBinTokens()
    expect(binTokens.length).toBeGreaterThanOrEqual(2)

    // Click the first "bin"
    fireEvent.click(binTokens[0])

    // Count popover ancestors that are descendants of binTokens[1]
    const secondTokenPopovers = binTokens[1].querySelectorAll('.word-popover')
    expect(secondTokenPopovers.length).toBe(0)
  })

  it('tapping the same token again closes the popover', () => {
    const { container } = render(<HomePage />)
    const binTokens = getAllBinTokens()

    fireEvent.click(binTokens[0])
    expect(getOpenPopovers(container).length).toBe(1)

    fireEvent.click(binTokens[0])
    expect(getOpenPopovers(container).length).toBe(0)
  })

  it('tapping a different word moves the popover (closes old, opens new)', () => {
    const { container } = render(<HomePage />)
    const binTokens = getAllBinTokens()
    expect(binTokens.length).toBeGreaterThanOrEqual(2)

    // Open first "bin"
    fireEvent.click(binTokens[0])
    expect(getOpenPopovers(container).length).toBe(1)

    // Tap the second "bin"
    fireEvent.click(binTokens[1])
    // Still exactly one popover — moved to second token
    expect(getOpenPopovers(container).length).toBe(1)
    // The second token now has the popover
    expect(binTokens[1].querySelectorAll('.word-popover').length).toBe(1)
    // The first token does NOT have a popover
    expect(binTokens[0].querySelectorAll('.word-popover').length).toBe(0)
  })
})

describe('YouMessageText — German words in YOU bubble are tappable', () => {
  function getYouSection(container: HTMLElement) {
    return container.querySelector('.home-preview-user') as HTMLElement
  }
  function getIrisSection(container: HTMLElement) {
    return container.querySelector('.home-preview-iris') as HTMLElement
  }

  it('tapping "Ich" in the YOU bubble opens its popover', () => {
    const { container } = render(<HomePage />)
    const youSection = getYouSection(container)
    const ichButton = Array.from(youSection.querySelectorAll('[role="button"]'))
      .find((el) => el.textContent?.trim() === 'Ich')
    expect(ichButton).toBeDefined()
    fireEvent.click(ichButton!)
    expect(getOpenPopovers(container).length).toBe(1)
    expect(ichButton!.querySelectorAll('.word-popover').length).toBe(1)
  })

  it('English word "How" in the YOU bubble is NOT a tappable token', () => {
    const { container } = render(<HomePage />)
    const youSection = getYouSection(container)
    const howButton = Array.from(youSection.querySelectorAll('[role="button"]'))
      .find((el) => el.textContent?.trim() === 'How')
    expect(howButton).toBeUndefined()
  })

  it('tapping a YOU bubble word closes any open IRIS popover (single open across both)', () => {
    const { container } = render(<HomePage />)
    // Open "gehen" in the IRIS bubble first
    const irisSection = getIrisSection(container)
    const gehenButton = Array.from(irisSection.querySelectorAll('[role="button"]'))
      .find((el) => el.textContent?.trim() === 'gehen')
    expect(gehenButton).toBeDefined()
    fireEvent.click(gehenButton!)
    expect(getOpenPopovers(container).length).toBe(1)

    // Tap "Kino" in the YOU bubble
    const youSection = getYouSection(container)
    const kinoButton = Array.from(youSection.querySelectorAll('[role="button"]'))
      .find((el) => el.textContent?.trim() === 'Kino')
    expect(kinoButton).toBeDefined()
    fireEvent.click(kinoButton!)

    // Only one popover — the IRIS one is gone, the YOU one is open
    expect(getOpenPopovers(container).length).toBe(1)
    expect(kinoButton!.querySelectorAll('.word-popover').length).toBe(1)
  })
})
