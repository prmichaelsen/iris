/**
 * client-log.ts — lightweight diagnostic event logger for go-live debugging.
 *
 * Armed only for two specific user accounts. All other users are no-ops.
 * Remove (or disable via initClientLog) once the T1 go-live bug is fixed.
 *
 * Usage:
 *   import { initClientLog, logEvent } from './client-log'
 *   initClientLog(userId)         // in app init, after auth
 *   logEvent('ws_open')           // anywhere in the codebase
 *   logEvent('ws_close', { code, reason, wasClean })
 */

// The two user IDs to instrument.
// T1 user is the originator; C user is the control test account.
// No email addresses here — IDs only.
const INSTRUMENTED: Record<string, 'C' | 'T1'> = {
  'NSS9wakHfwMvHuFb': 'C',
  'Ke7R-xQM84171fT0': 'T1',
}

interface LogEntry {
  ts: number
  event: string
  data?: Record<string, unknown>
}

let _armed = false
let _initialized = false
let _arm: 'C' | 'T1' = 'C'
let _pageLoadId = ''
const _queue: LogEntry[] = []
let _flushTimer: ReturnType<typeof setTimeout> | null = null

/**
 * Arm the logger for a specific user. No-op for non-instrumented users.
 * Idempotent — safe to call on every render; arms only on the first call.
 */
export function initClientLog(userId: string): void {
  if (_initialized) return
  _initialized = true
  const arm = INSTRUMENTED[userId]
  if (!arm) return
  _armed = true
  _arm = arm
  _pageLoadId = Math.random().toString(36).slice(2, 10)
  _logDirect('page_load', { href: location.href, arm })
}

/**
 * Log an event with optional JSON data.
 * No-op when not armed (i.e. not an instrumented user).
 */
export function logEvent(
  event: string,
  data?: Record<string, unknown>,
): void {
  if (!_armed) return
  _logDirect(event, data)
}

function _logDirect(event: string, data?: Record<string, unknown>): void {
  _queue.push({ ts: Date.now(), event, data })
  _scheduleFlush()
}

function _scheduleFlush(): void {
  if (_flushTimer !== null) return
  // Batch events within a 400ms window.
  _flushTimer = setTimeout(_flush, 400)
}

function _flush(): void {
  _flushTimer = null
  if (_queue.length === 0) return
  const batch = _queue.splice(0, _queue.length)
  fetch('/api/client-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      arm: _arm,
      page_load_id: _pageLoadId,
      events: batch,
    }),
  }).catch(() => {
    // Best-effort; don't retry, don't surface errors.
  })
}

/**
 * Flush immediately (call before page unload or when you need fast delivery).
 */
export function flushClientLog(): void {
  if (!_armed) return
  if (_flushTimer !== null) {
    clearTimeout(_flushTimer)
    _flushTimer = null
  }
  _flush()
}
