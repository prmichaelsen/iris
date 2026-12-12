// @vitest-environment jsdom
/**
 * Unit tests for the stale-chunk preload reload guard.
 *
 * Tests:
 *   T1  reloads on first preload error (no prior sessionStorage entry)
 *   T2  does NOT reload when a reload happened within the last 10 s
 *   T3  reloads again after the 10 s window has elapsed
 *   T4  records crash via fetch before deciding to reload
 *   T5  records crash even when NOT reloading (window already fired)
 *   T6  returns true when reload was scheduled, false when suppressed
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { handlePreloadError } from './preloadReloadGuard'

// ---- Helpers ----

function makeStorage(initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const store: Record<string, string> = { ...initial }
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v },
  }
}

// ---- Setup ----

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }))
  vi.stubGlobal('navigator', { userAgent: 'test-agent' })
})

afterEach(() => {
  vi.restoreAllMocks()
})

// ---- Tests ----

describe('handlePreloadError — reload-once guard', () => {
  it('T1: reloads on first preload error (no prior entry)', () => {
    const storage = makeStorage()
    const reloader = vi.fn()
    const now = () => 1_000_000

    const result = handlePreloadError('Failed to fetch', storage, reloader, now)

    expect(result).toBe(true)
    expect(reloader).toHaveBeenCalledOnce()
  })

  it('T2: does NOT reload within 10 s of a prior reload', () => {
    const BASE = 1_000_000
    const storage = makeStorage({ iris_preload_reload_at: String(BASE) })
    const reloader = vi.fn()
    // 5 s later — still inside the 10 s window
    const now = () => BASE + 5_000

    const result = handlePreloadError('Failed to fetch', storage, reloader, now)

    expect(result).toBe(false)
    expect(reloader).not.toHaveBeenCalled()
  })

  it('T3: reloads again after 10 s window has elapsed', () => {
    const BASE = 1_000_000
    const storage = makeStorage({ iris_preload_reload_at: String(BASE) })
    const reloader = vi.fn()
    // 11 s later — outside the window
    const now = () => BASE + 11_000

    const result = handlePreloadError('Failed to fetch', storage, reloader, now)

    expect(result).toBe(true)
    expect(reloader).toHaveBeenCalledOnce()
  })

  it('T4: records crash via fetch before reloading', () => {
    const storage = makeStorage()
    const reloader = vi.fn()
    const now = () => 1_000_000

    handlePreloadError('chunk load failed', storage, reloader, now)

    expect(fetch).toHaveBeenCalledOnce()
    const [url, opts] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('/api/menu-feedback')
    expect(opts.method).toBe('POST')
    const body = JSON.parse(opts.body)
    expect(body.kind).toBe('crash')
    expect(body.crash_error).toBe('chunk load failed')
    expect(body.text).toContain('stale chunk')
    expect(body.crash_data).toContain('vite:preloadError')
  })

  it('T5: records crash even when reload is suppressed', () => {
    const BASE = 1_000_000
    const storage = makeStorage({ iris_preload_reload_at: String(BASE) })
    const reloader = vi.fn()
    const now = () => BASE + 1_000  // inside window

    handlePreloadError('chunk load failed', storage, reloader, now)

    expect(fetch).toHaveBeenCalledOnce()
    expect(reloader).not.toHaveBeenCalled()
  })

  it('T6: return value distinguishes reload vs suppressed', () => {
    const BASE = 1_000_000
    const storage = makeStorage()
    const reloader = vi.fn()

    const first = handlePreloadError('err', storage, reloader, () => BASE)
    const second = handlePreloadError('err', storage, reloader, () => BASE + 1_000)

    expect(first).toBe(true)   // reloaded
    expect(second).toBe(false) // suppressed
  })
})
