/* @scry.entry
id: code.iris-gemini-live-session~c59ad953
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:gemini-live", "gemini-live", "weblab:iris-gemini-live", "worker"]
summary: >
  Outbound WebSocket from the Worker to Google's Gemini Live API (BidiGenerateContent): opens it with the API key in the URL (never logged), sends the setup message, queues sends until setupComplete, and exposes sendPCM, sendText, sendContext, sendToolResponses and close. Also: openGeminiSession, outbound WebSocket Cloudflare, gemini api key never logged, setup timeout, GeminiSessionHandle
rationale: >
  Isolates the socket plumbing so the turn runner can be tested against a fake session.
applies: >
  debugging a Gemini Live connection, changing how the Gemini key is sent, adding a client message to Gemini
seeded_questions:
  - "How does the Worker connect to Gemini Live?"
  - "Where is the Gemini API key used?"
  - "openGeminiSession"
@scry.entry.end */

import {
  GEMINI_LIVE_WS_URL, GEMINI_IN_MIME, bytesToBase64, buildSetupMessage, parseServerMessage,
  type GeminiEvent, type GeminiSetupOptions, type GeminiTurn,
} from './gemini-live'

export interface GeminiSessionCloseInfo {
  code: number
  reason: string
}

export interface GeminiSessionOptions extends GeminiSetupOptions {
  apiKey: string
  /** Turns replayed (without asking for a reply) right after setup. */
  context?: GeminiTurn[]
  onEvent: (ev: GeminiEvent) => void
  onClose: (info: GeminiSessionCloseInfo) => void
}

export interface GeminiSessionHandle {
  sendPCM(pcm: ArrayBuffer): void
  /** Text the model should answer (a typed line, or an instruction from the app). */
  sendText(text: string): void
  /** Quiet context: added to the session without making the model speak. */
  sendContext(turns: GeminiTurn[]): void
  sendToolResponses(responses: { id: string; name: string; response: Record<string, unknown>; silent?: boolean }[]): void
  close(): void
  readonly closed: boolean
}

/** Outbound WebSocket to the Gemini Live API (BidiGenerateContent). The key never leaves this Worker. */
export async function openGeminiSession(opts: GeminiSessionOptions): Promise<GeminiSessionHandle> {
  // The URL carries the key, so no log line or error below ever prints it.
  const resp = await fetch(`${GEMINI_LIVE_WS_URL}?key=${encodeURIComponent(opts.apiKey)}`, {
    headers: { Upgrade: 'websocket' },
  })
  if (resp.status !== 101 || !resp.webSocket) {
    const body = await resp.text().catch(() => '')
    throw new Error(`gemini live upgrade failed: ${resp.status} ${body.slice(0, 200).replace(opts.apiKey, '[key]')}`)
  }
  const ws = resp.webSocket
  ws.accept()

  let closed = false
  let ready = false
  const queued: string[] = []

  const rawSend = (obj: unknown): void => {
    if (closed) return
    const s = JSON.stringify(obj)
    if (!ready) { queued.push(s); return }
    try { ws.send(s) } catch (err) { console.warn('[iris gemini] send failed:', err instanceof Error ? err.message : err) }
  }

  const setupDone = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('gemini live setup timed out')), 15_000)
    ws.addEventListener('message', (event: MessageEvent) => {
      void (async () => {
        let text: string
        if (typeof event.data === 'string') text = event.data
        else if (event.data instanceof ArrayBuffer) text = new TextDecoder().decode(event.data)
        else text = await (event.data as Blob).text()
        let msg: unknown
        try { msg = JSON.parse(text) } catch { console.warn('[iris gemini] non-JSON message'); return }
        const events = parseServerMessage(msg)
        for (const ev of events) {
          if (ev.kind === 'setupComplete') {
            clearTimeout(timer)
            ready = true
            for (const q of queued.splice(0)) { try { ws.send(q) } catch { /* closed */ } }
            resolve()
          }
          opts.onEvent(ev)
        }
      })()
    })
    ws.addEventListener('close', (event) => {
      clearTimeout(timer)
      const ev = event as unknown as { code?: number; reason?: string }
      const was = closed
      closed = true
      reject(new Error(`gemini live closed before setup: code=${ev.code ?? 1006} reason=${ev.reason ?? ''}`))
      if (!was) opts.onClose({ code: ev.code ?? 1006, reason: (ev.reason ?? '').replace(opts.apiKey, '[key]') })
    })
    ws.addEventListener('error', () => { console.error('[iris gemini] socket error') })
  })

  ws.send(JSON.stringify(buildSetupMessage(opts)))
  await setupDone

  if (opts.context && opts.context.length > 0) {
    rawSend({ clientContent: { turns: opts.context, turnComplete: false } })
  }

  return {
    get closed() { return closed },
    sendPCM(pcm: ArrayBuffer) {
      rawSend({ realtimeInput: { audio: { data: bytesToBase64(new Uint8Array(pcm)), mimeType: GEMINI_IN_MIME } } })
    },
    sendText(text: string) {
      rawSend({ realtimeInput: { text } })
    },
    sendContext(turns: GeminiTurn[]) {
      if (turns.length > 0) rawSend({ clientContent: { turns, turnComplete: false } })
    },
    sendToolResponses(responses) {
      rawSend({
        toolResponse: {
          functionResponses: responses.map((r) => ({
            id: r.id, name: r.name,
            // SILENT: the model takes no new turn after the answer (used for tools that mean "say nothing").
            response: r.silent ? { ...r.response, scheduling: 'SILENT' } : r.response,
          })),
        },
      })
    },
    close() {
      if (closed) return
      closed = true
      try { ws.close(1000, 'client done') } catch { /* already gone */ }
    },
  }
}
