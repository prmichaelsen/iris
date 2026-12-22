// @vitest-environment jsdom
/** The call screen shows a running timer that counts up during the call. */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { LiveCallTimer } from './LiveCallTimer'
import { createCallTracker } from './live-call-estimate'

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('LiveCallTimer', () => {
  it('counts up once a second while the call is on', async () => {
    vi.useFakeTimers()
    const tracker = createCallTracker()
    render(<LiveCallTimer tracker={tracker} />)
    expect(screen.getByTestId('live-call-timer').textContent).toBe('0:00')
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(screen.getByTestId('live-call-timer').textContent).toBe('0:05')
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    expect(screen.getByTestId('live-call-timer').textContent).toBe('1:06')
  })
})
