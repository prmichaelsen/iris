/// <reference types="@cloudflare/workers-types" />
/**
 * IrisConversationDO — Iris v2 conversation Durable Object.
 *
 * Phase 1 stub: class skeleton, wrangler.toml binding, and v2 route
 * in worker/index.ts are all in place. No conversation logic yet.
 *
 * Phase 2 will implement:
 *   - fetch(request) → WebSocket upgrade + auth
 *   - onConnect(socket, userId) → history_load from D1
 *   - onMessage(socket, userId, data) → runTurn, tools, STT, TTS
 *
 * Architecture (§2.6 of design.iris-chat-architecture):
 *   - One DO per USER, keyed by idFromName(userId)
 *   - Extends CoreChatDO (sessions map, broadcastMessage, sendTo,
 *     handleConnect, stream-after-close, generation_in_progress)
 *   - Iris-specific additions: activeTurnId, currentSpeakerVoiceId,
 *     sttSocket (Scribe), ttsSocket (ElevenLabs)
 *   - History loaded from D1 on every connect (no in-memory cache)
 */

import { CoreChatDO } from '@prmichaelsen/chat-core/server'

// Minimal Env shape for the DO (full Env from tools/shared.ts not
// imported here to avoid circular dependency; will be refined in Phase 2).
interface DOEnv {
  DB: D1Database
  ANTHROPIC_API_KEY: string
  ELEVENLABS_API_KEY: string
}

export class IrisConversationDO extends CoreChatDO {
  // ---- Iris-specific in-flight state ----

  /** D1 turn ID for the current in-flight LLM generation. Null between turns. */
  activeTurnId: string | null = null

  /** Voice ID for the current turn's speaker. Read from D1 sessions on each turn start. */
  currentSpeakerVoiceId: string | null = null

  /** Upstream WebSocket to ElevenLabs Scribe v3 STT. Null when no turn active. */
  sttSocket: WebSocket | null = null

  /** Upstream WebSocket to ElevenLabs TTS. Null when no turn active. */
  ttsSocket: WebSocket | null = null

  // ---- CoreChatDO abstract method stubs ----

  /**
   * Handle WebSocket upgrade or HTTP request.
   * Phase 2 will add auth cookie validation and session resolution.
   */
  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade')
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    // Phase 2: validate auth cookie, resolve userId from D1 sessions.
    // For now, extract userId from the query string (dev/test mode only).
    const url = new URL(request.url)
    const userId = url.searchParams.get('userId') ?? 'anonymous'

    const { 0: client, 1: server } = new WebSocketPair()
    server.accept()
    this.handleConnect(server, userId)

    return new Response(null, { status: 101, webSocket: client })
  }

  /**
   * Called after a socket is registered. Send history_load from D1.
   * Phase 2 implementation: query D1 messages for this userId, translate
   * to TurnRecord[], send history_load message.
   */
  protected onConnect(_socket: WebSocket, _userId: string): void {
    // Phase 2: load history from D1 and send history_load
  }

  /**
   * Handle client messages (start, stop, cancel, audio_chunk, etc.).
   * Phase 2 implementation: parse ClientMessage, dispatch to runTurn.
   */
  protected onMessage(
    _socket: WebSocket,
    _userId: string,
    _data: ArrayBuffer | string,
  ): void {
    // Phase 2: parse ClientMessage and handle
  }
}
