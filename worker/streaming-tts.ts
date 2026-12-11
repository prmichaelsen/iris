/// <reference types="@cloudflare/workers-types" />
// HTTP-streaming TTS helper.
//
// Uses POST /v1/text-to-speech/{voice_id}/stream per sentence segment,
// allowing eleven_v4_turbo for natural voice quality.  The previous
// WebSocket stream-input approach required eleven_turbo_v2_5 (v4 returns
// 400 unsupported_model on the WS endpoint); the originator prefers the
// natural v4 sound over the lower latency of the WS path.
//
// Per-originator decision 2026-12-06:
//   "the v2 voices sound a little too robotic / unnatural.
//    a small delay is better than unnatural voice."
//
// Latency profile (measured 2026-12-06 against ElevenLabs HTTP /stream):
//   eleven_v4_turbo  — first byte: ~160ms, full response: ~770ms
//   eleven_turbo_v2_5 — first byte: ~183ms, full response: ~240ms
// First-byte latency is virtually identical; the difference is in total
// audio generation time.  For typical 1-3 sentence Karl/Iris responses,
// user-perceived first-audio comes at ~160ms after the HTTP call fires —
// which fires when the first sentence boundary is detected in Claude's
// output.
//
// Segments flush in strict order (serialized promise chain) so multi-
// sentence responses arrive at the client in the correct sequence.

import type { Env } from './tools'
import { IrisProviderError, classifyElevenLabsStatus } from './provider-errors'

const TTS_INPUT_URL = 'https://api.elevenlabs.io/v1/text-to-speech'

// Minimum chars before flushing on a sentence boundary.
// Prevents very short fragments getting their own HTTP round-trip.
const MIN_SEGMENT_CHARS = 25

// Sentence boundary: ends with . ! ? — (optionally followed by " or ')
// then one or more whitespace chars.
const SENTENCE_BOUNDARY_RE = /[.!?—]["']?\s+/g

export interface StreamingTTSHandle {
  /** Send a text chunk. Fire-and-forget; safe after EOS. */
  sendText(text: string): void
  /**
   * Send EOS and wait for all audio to arrive.
   * Safe to call multiple times — subsequent calls are no-ops.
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
  model = 'eleven_v4_turbo',
  /** ElevenLabs voice_settings.speed (0.7–1.2). Default 1.0 = normal. */
  speed = 1.0,
  /**
   * ISO 639-1 language code passed to ElevenLabs to enforce correct phonology
   * for mixed-language text. Without this, eleven_v4_turbo tends to default to
   * English pronunciation for German words when the input is mixed. 'de' makes
   * German words sound German even when the reply mixes German and English.
   * Set to '' or undefined to omit (falls back to model auto-detection).
   */
  languageCode: string | undefined = 'de',
): Promise<StreamingTTSHandle> {
  let _done = false
  let _aborted = false
  let _buffer = ''

  // All segment HTTP calls are chained sequentially — each segment's audio
  // must finish before the next starts so the client receives audio in order.
  let _flushChain: Promise<void> = Promise.resolve()

  /**
   * POST one text segment to ElevenLabs HTTP /stream and pipe audio
   * chunks to the client WebSocket as binary frames.
   */
  const sendSegment = async (text: string): Promise<void> => {
    if (_aborted || !text.trim()) return
    const url = `${TTS_INPUT_URL}/${voiceId}/stream?output_format=mp3_44100_128`
    let res: Response
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': env.ELEVENLABS_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: model,
          voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
          ...(languageCode ? { language_code: languageCode } : {}),
        }),
      })
    } catch (err) {
      console.warn('[iris:tts] HTTP request failed:', err)
      throw err
    }
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => '')
      const rawMsg = `TTS ${res.status}: ${body.slice(0, 200)}`
      console.error('[iris:tts] upstream error:', rawMsg)
      throw new IrisProviderError(
        classifyElevenLabsStatus(res.status, body),
        'tts',
        rawMsg,
      )
    }
    const reader = res.body.getReader()
    let chunkSeq = 0
    for (;;) {
      if (_aborted) {
        reader.cancel().catch(() => {})
        return
      }
      const { done, value } = await reader.read()
      if (done) break
      console.log(
        `[iris:tts] send chunk seq=${chunkSeq++} voice=${voiceId} bytes=${value.byteLength}`,
      )
      try {
        clientWs.send(value)
      } catch {
        // Client WebSocket closed; abort silently.
        _aborted = true
        reader.cancel().catch(() => {})
        return
      }
    }
  }

  /**
   * Enqueue a segment onto the serial flush chain.
   * Segments run strictly in order; a failed segment cancels the chain.
   */
  const enqueueSegment = (text: string): void => {
    if (!text.trim()) return
    _flushChain = _flushChain.then(() => sendSegment(text))
  }

  /**
   * Scan the buffer for sentence boundaries; extract and enqueue
   * any segments that exceed MIN_SEGMENT_CHARS.
   * Returns the remaining partial segment.
   */
  const extractSegments = (buf: string): string => {
    if (buf.length < MIN_SEGMENT_CHARS) return buf
    const re = new RegExp(SENTENCE_BOUNDARY_RE.source, 'g')
    let pos = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(buf)) !== null) {
      const end = m.index + m[0].length
      const segment = buf.slice(pos, end).trim()
      if (segment.length >= MIN_SEGMENT_CHARS) {
        enqueueSegment(segment)
        pos = end
      }
    }
    return buf.slice(pos)
  }

  return {
    get done() {
      return _done
    },

    sendText(text: string) {
      if (_done || _aborted) return
      _buffer += text
      _buffer = extractSegments(_buffer)
    },

    async finish() {
      if (_done) return
      _done = true
      // Flush any remaining text in the buffer.
      const remaining = _buffer.trim()
      _buffer = ''
      if (remaining) enqueueSegment(remaining)
      // Wait for all queued segments to complete.
      await _flushChain
    },

    abort() {
      _aborted = true
      _done = true
      _buffer = ''
    },
  }
}
