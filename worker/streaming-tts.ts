/// <reference types="@cloudflare/workers-types" />
// ElevenLabs WebSocket input streaming (TTS) — outbound WebSocket client.
//
// Feeds text to ElevenLabs as it streams from Claude; audio arrives back
// as base64-encoded chunks in JSON messages and is forwarded binary to
// the client WebSocket.
//
// CF Workers outbound WebSocket: fetch() with 'Upgrade: websocket' header,
// then read .webSocket off the 101 response and call accept().
//
// Protocol:
//   1. BOS: { text: ' ', voice_settings: {...}, generation_config: {...} }
//   2. Text chunks: { text: 'word or phrase ' }
//   3. EOS: { text: '' }
//   Server responds: { audio: '<base64 mp3 chunk>', is_final: false | true }
//   On is_final = true the stream is complete.

import type { Env } from './tools'

const TTS_INPUT_URL = 'https://api.elevenlabs.io/v1/text-to-speech'
// First chunk fires after 50 chars (roughly one short sentence); subsequent
// chunks grow to let ElevenLabs generate more natural prosody on longer runs.
// Incremental client playback means the first 50-char chunk starts playing
// immediately while subsequent chunks are queued — so short replies are
// audible much sooner than the old 120-char threshold.
const DEFAULT_CHUNK_SCHEDULE = [50, 80, 120, 160]

export interface StreamingTTSHandle {
  /** Send a text chunk. Fire-and-forget; safe after EOS. */
  sendText(text: string): void
  /**
   * Send EOS and wait for all audio to arrive.
   * Safe to call multiple times — subsequent calls are no-ops that return
   * immediately once the stream has completed.
   */
  finish(): Promise<void>
  /** Cancel immediately without waiting for remaining audio. */
  abort(): void
  /** True once finish() or abort() has been called and resolved. */
  readonly done: boolean
}

export async function openStreamingTTS(
  clientWs: WebSocket,
  voiceId: string,
  env: Env,
  // eleven_v4_turbo is not supported on the WS stream-input endpoint;
  // eleven_turbo_v2_5 is the latest model supported for WS streaming.
  model = 'eleven_turbo_v2_5',
): Promise<StreamingTTSHandle> {
  const url =
    `${TTS_INPUT_URL}/${voiceId}/stream-input` +
    `?model_id=${model}&output_format=mp3_44100_128`

  const resp = await fetch(url, {
    headers: {
      Upgrade: 'websocket',
      'xi-api-key': env.ELEVENLABS_API_KEY,
    },
  })

  if (resp.status !== 101 || !resp.webSocket) {
    const body = await resp.text().catch(() => '')
    throw new Error(`TTS WS upgrade failed: ${resp.status} ${body.slice(0, 120)}`)
  }

  const ws = resp.webSocket
  ws.accept()

  let _done = false
  let resolveFinish: (() => void) | null = null
  const finishPromise = new Promise<void>((resolve) => {
    resolveFinish = resolve
  })
  let _chunkIdx = 0

  const complete = () => {
    if (_done) return
    _done = true
    resolveFinish?.()
  }

  ws.addEventListener('message', (event: MessageEvent) => {
    if (typeof event.data !== 'string') return
    try {
      const msg = JSON.parse(event.data) as {
        audio?: string
        is_final?: boolean
        message?: string
        error?: string
      }
      if (msg.error || msg.message) {
        // ElevenLabs warning or error (e.g. model not supported)
        console.warn('[iris] streaming TTS event:', msg.error ?? msg.message)
      }
      if (msg.audio) {
        // base64-encoded mp3 chunk — decode and forward to client
        const bytes = Buffer.from(msg.audio, 'base64')
        const chunkSeq = _chunkIdx++
        console.log(`[iris:tts] send chunk seq=${chunkSeq} voice=${voiceId} bytes=${bytes.length}`)
        try {
          clientWs.send(bytes)
        } catch {
          // Client WebSocket closed; abort silently
          complete()
        }
      }
      if (msg.is_final === true) {
        complete()
      }
    } catch {}
  })

  ws.addEventListener('close', complete)
  ws.addEventListener('error', (e) => {
    console.error('[iris] streaming TTS socket error:', e)
    complete()
  })

  // BOS: begin the stream with voice settings + chunk schedule
  ws.send(
    JSON.stringify({
      text: ' ',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      generation_config: { chunk_length_schedule: DEFAULT_CHUNK_SCHEDULE },
    }),
  )

  return {
    get done() {
      return _done
    },
    sendText(text: string) {
      if (_done) return
      try {
        ws.send(JSON.stringify({ text }))
      } catch (err) {
        console.warn('[iris] streaming TTS sendText error:', err)
        complete()
      }
    },
    async finish() {
      if (_done) return
      try {
        ws.send(JSON.stringify({ text: '' })) // EOS
      } catch {}
      await finishPromise
    },
    abort() {
      complete()
      try {
        ws.close(1000, 'aborted')
      } catch {}
    },
  }
}
