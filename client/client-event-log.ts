/**
 * client-event-log.ts — in-page ring buffer for iris debugging.
 *
 * Records connection, mic, PTT/live, turn, and TTS events in
 * sessionStorage (key: iris_evt). Attached to Report a Problem
 * submissions so users can send structured debug context.
 *
 * Privacy contract: no audio, no transcript text, no message
 * content, no emails, no user-entered text. Only short opaque IDs
 * and string enums in event fields.
 *
 * Usage:
 *   const log = ClientEventLog.instance()
 *   log.append({ t: performance.now(), e: 'ws_open' })
 *   const events = log.export()      // last 10 min
 */

const STORAGE_KEY = 'iris_evt'
const RING_CAP = 200
const DEFAULT_WINDOW_MS = 10 * 60 * 1000 // 10 minutes

export type LogEvent = {
  t: number       // ms since page load (performance.now())
  e: string       // event name
  [key: string]: string | number | boolean
}

/** All valid event names. */
export type EventName =
  | 'page_load'
  | 'server_version'
  | 'ws_open'
  | 'ws_close'
  | 'ws_error'
  | 'ws_reconnect'
  | 'gum_request'
  | 'gum_granted'
  | 'gum_denied'
  | 'gum_track_ended'
  | 'ptt_start'
  | 'ptt_blob_sent'
  | 'ptt_cancel'
  | 'live_start'
  | 'live_active'
  | 'live_exit'
  | 'live_closed'
  | 'live_reply_cut'
  | 'live_mic_muted'
  | 'live_mic_unmuted'
  | 'live_sound_muted'
  | 'live_sound_unmuted'
  | 'turn_start'
  | 'turn_done'
  | 'turn_error'
  | 'tts_start'
  | 'tts_end'
  | 'visibility'

export class ClientEventLog {
  private static _instance: ClientEventLog | null = null

  /** Singleton — reuse across renders. */
  static instance(): ClientEventLog {
    if (!ClientEventLog._instance) {
      ClientEventLog._instance = new ClientEventLog()
    }
    return ClientEventLog._instance
  }

  /** The page_load_id minted on construction (fresh each page load). */
  readonly page_load_id: string

  /** conversation_id from the DO server_connected message; set via setConversationId(). */
  conversation_id = ''

  /** build_id from the DO server_connected message; set via setBuildId(). */
  build_id = ''

  constructor() {
    this.page_load_id = crypto.randomUUID()
    // Append the page_load event immediately (may be pre-pended to prior tab history)
    const existing = this._read()
    existing.push({ t: performance.now(), e: 'page_load', page_load_id: this.page_load_id })
    this._write(existing)
  }

  /** Append an event; drop oldest if the ring cap is exceeded. */
  append(event: LogEvent): void {
    const arr = this._read()
    arr.push(event)
    if (arr.length > RING_CAP) {
      arr.splice(0, arr.length - RING_CAP)
    }
    this._write(arr)
  }

  /**
   * Export events newer than maxAgeMs (default 10 min).
   * Returns a fresh array — safe to mutate or JSON-serialize.
   */
  export(maxAgeMs = DEFAULT_WINDOW_MS): LogEvent[] {
    const now = performance.now()
    return this._read().filter((ev) => now - ev.t <= maxAgeMs)
  }

  /** Clear the ring buffer and sessionStorage. */
  clear(): void {
    this._write([])
  }

  /** Record the conversation_id from the server_connected DO message. */
  setConversationId(id: string): void {
    this.conversation_id = id
  }

  /** Record the build_id from the server_connected DO message. */
  setBuildId(id: string): void {
    this.build_id = id
  }

  private _read(): LogEvent[] {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  private _write(arr: LogEvent[]): void {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(arr))
    } catch {
      // sessionStorage may be unavailable (private browsing edge cases).
      // Degrade silently — the buffer is best-effort.
    }
  }
}

/** Convenience wrapper — append to the singleton. */
export function appendEvent(e: EventName, extras?: Omit<LogEvent, 't' | 'e'>): void {
  ClientEventLog.instance().append({
    t: performance.now(),
    e,
    ...extras,
  })
}
