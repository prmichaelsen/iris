/**
 * Tests for the global word-popover singleton: at most one word popover
 * open at a time, app-wide. Covers both WordToken (German words) and
 * EnglishWordToken (TranslateSwap) since both call claimPopover.
 *
 * Tests run in Node (no DOM / jsdom) — only the pure-JS singleton logic
 * is exercised here. Visual popover rendering is covered by manual
 * verification on desktop and 390px.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { claimPopover, resetPopoverSingleton } from '../client/WordHoverText'

beforeEach(() => {
  // Reset module-level singleton between tests for isolation.
  resetPopoverSingleton()
})

describe('claimPopover singleton', () => {
  it('calls the previous closer when a new popover claims the singleton', () => {
    let aClosed = false
    let bClosed = false

    claimPopover(() => { aClosed = true })
    // Hover over a second word: A must close, B becomes active.
    claimPopover(() => { bClosed = true })

    expect(aClosed).toBe(true)
    expect(bClosed).toBe(false)
  })

  it('hovering across five words leaves at most one close callback active', () => {
    const closed: boolean[] = Array(5).fill(false)
    const releases: Array<() => void> = []

    for (let i = 0; i < 5; i++) {
      const idx = i
      releases.push(claimPopover(() => { closed[idx] = true }))
    }

    // Words 0–3 were displaced when the next one claimed.
    expect(closed.slice(0, 4).every(Boolean)).toBe(true)
    // Word 4 (last) is still the active one.
    expect(closed[4]).toBe(false)
  })

  it('release clears the singleton so subsequent claims do not close anything', () => {
    let aClosed = false
    const release = claimPopover(() => { aClosed = true })

    // Simulate popover closing itself (e.g. user clicks away).
    release()

    // A new claim should not trigger the already-released closer.
    let bClosed = false
    claimPopover(() => { bClosed = true })

    expect(aClosed).toBe(false) // was already released cleanly, not force-closed
    expect(bClosed).toBe(false) // b is now the active one
  })

  it('claiming the same closer again is idempotent', () => {
    let closedCount = 0
    const closer = () => { closedCount++ }

    claimPopover(closer)
    // Re-register with the same function (e.g. re-render path).
    claimPopover(closer)

    // The same function is now active; it should not have been called by itself.
    expect(closedCount).toBe(0)
  })

  it('resetPopoverSingleton clears state so the next claim starts fresh', () => {
    let aClosed = false
    claimPopover(() => { aClosed = true })
    resetPopoverSingleton()

    // After reset, claiming a new one must not close the previously registered one.
    let bClosed = false
    claimPopover(() => { bClosed = true })

    expect(aClosed).toBe(false)
    expect(bClosed).toBe(false)
  })
})
