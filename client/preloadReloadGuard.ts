/**
 * Stale-chunk recovery: reload once when a lazy import fails after a deploy.
 *
 * Problem: a user opens the app, a deploy lands while the page is open, and
 * then a lazy chunk load triggers (e.g. navigating to /admin/). The hashed
 * chunk URL no longer exists in the new build; the Worker serves the SPA
 * HTML fallback instead, causing a MIME-type crash in the browser.
 *
 * Fix: listen for Vite's `vite:preloadError` event and reload once. Guard
 * against infinite reload loops by writing a timestamp to sessionStorage.
 * If a reload already happened within the last 10 s, let the error propagate
 * to the React AppErrorBoundary instead.
 *
 * The Worker also returns 404 (not the HTML fallback) for missing /assets/*
 * paths — that change ensures `vite:preloadError` fires rather than a silent
 * MIME crash. Both sides are needed.
 */

const RELOAD_KEY = 'iris_preload_reload_at'
const RELOAD_WINDOW_MS = 10_000

interface FeedbackBody {
  kind: string
  text: string
  crash_error: string
  crash_route: string
  crash_data: string
  user_agent: string
  client_ts: number
}

function recordStaleChunkCrash(errorMessage: string): void {
  const body: FeedbackBody = {
    kind: 'crash',
    text: 'stale chunk — reload attempted',
    crash_error: errorMessage,
    crash_route: window.location.pathname,
    crash_data: JSON.stringify({
      url: window.location.href,
      reloadReason: 'vite:preloadError',
    }),
    user_agent: navigator.userAgent,
    client_ts: Date.now(),
  }
  fetch('/api/menu-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {
    // intentionally silent — crash logging must not trigger more errors
  })
}

/**
 * Returns true when a reload was scheduled; false when the reload window
 * has already fired (caller should let the error reach the boundary).
 *
 * Separated from the event listener so it can be unit-tested without
 * firing an actual reload.
 */
export function handlePreloadError(
  errorMessage: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  reloader: () => void = () => window.location.reload(),
  now: () => number = () => Date.now(),
): boolean {
  recordStaleChunkCrash(errorMessage)

  const lastStr = storage.getItem(RELOAD_KEY)
  const last = lastStr ? parseInt(lastStr, 10) : 0
  const ts = now()

  if (ts - last > RELOAD_WINDOW_MS) {
    storage.setItem(RELOAD_KEY, String(ts))
    reloader()
    return true
  }
  return false
}

export function installPreloadReloadGuard(): void {
  window.addEventListener('vite:preloadError', (event) => {
    const err = (event as CustomEvent & { payload?: unknown }).payload
    const errorMessage =
      err instanceof Error ? err.message : String(err ?? 'preload failed')
    handlePreloadError(errorMessage)
  })
}
