/// <reference types="@cloudflare/workers-types" />
/**
 * transcribe.ts — ElevenLabs Scribe v3 STT + batch TTS fallback.
 *
 * Extracted from worker/index.ts so IrisConversationDO can import without
 * a circular dependency. Also exports fetchWithRetry / sleep for reuse.
 *
 * streamTTSBatch is the batch-fallback TTS path used when streaming TTS
 * is unavailable or failed mid-turn. It sends a single POST to ElevenLabs
 * and streams the binary audio response as frames to the client WebSocket.
 */

import type { Env } from './tools/shared'
import {
  IrisProviderError,
  classifyElevenLabsStatus,
} from './provider-errors'

const ELEVEN_API = 'https://api.elevenlabs.io/v1'
const ELEVENLABS_TTS_MODEL = 'eleven_v4_turbo'
const DEFAULT_VOICE_ID = 'XB0fDUnXU5powFXDhCwa'

// Keyterm biasing disabled: benchmark shows zero accuracy benefit on the
// homophone test set while adding a 20% ElevenLabs surcharge. Flip to true
// per-quest if a future phrase set shows a real benefit.
const STT_KEYTERM_BIASING = false

// Vocabulary to bias toward per active quest. Keep lists short (< 20 terms)
// to avoid the ElevenLabs 100-keyterm minimum-20s-billable-duration rule.
const QUEST_KEYTERMS: Record<string, string[]> = {
  erste_bestellung: [
    'Bäcker', 'Bäckerei', 'Brötchen', 'Brot', 'bestellen', 'Bestellung',
    'zahlen', 'Vollkornbrötchen', 'Mohnbrötchen', 'Sesambrot',
    'Roggenbrötchen', 'Karl', 'Aufschnitt', 'Käse', 'bitte', 'danke',
  ],
}

/**
 * Returns keyterms for the given quest ID if biasing is enabled.
 * Returns an empty array when disabled or the quest has no entry.
 */
export function getQuestKeyterms(questId: string | null | undefined): string[] {
  if (!STT_KEYTERM_BIASING || !questId) return []
  return QUEST_KEYTERMS[questId] ?? []
}

// ---- Shared utilities ----

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

export async function fetchWithRetry(
  url: string,
  buildInit: () => RequestInit,
  attempts = 4,
): Promise<Response> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, buildInit())
      if (res.status === 429 || res.status >= 500) {
        if (i < attempts - 1) {
          const backoffMs = 600 * Math.pow(2, i) + Math.random() * 300
          console.warn(
            `[iris] ${url.split('/').slice(-2).join('/')} ${res.status},` +
              ` retry in ${Math.round(backoffMs)}ms`,
          )
          await sleep(backoffMs)
          continue
        }
      }
      return res
    } catch (err) {
      lastErr = err
      if (i < attempts - 1) await sleep(600 * Math.pow(2, i))
    }
  }
  throw lastErr ?? new Error('fetchWithRetry exhausted')
}

// ---- Speech-to-text ----

/**
 * Transcribe an audio blob using ElevenLabs Scribe v3.
 * Returns the raw transcript string (empty string on silence).
 */
export async function transcribe(
  audio: Uint8Array,
  language: string | undefined,
  env: Env,
  keyterms: string[] = [],
): Promise<string> {
  const res = await fetchWithRetry(`${ELEVEN_API}/speech-to-text`, () => {
    const form = new FormData()
    form.append(
      'file',
      new Blob([audio.buffer as ArrayBuffer], { type: 'application/octet-stream' }),
      'audio',
    )
    // scribe_v3 supports secondary_language_codes for bilingual audio.
    form.append('model_id', 'scribe_v3')
    if (language) {
      // Normalize ISO-639-2 three-letter codes → ISO-639-1 two-letter codes.
      const ISO3_TO_ISO1: Record<string, string> = {
        deu: 'de', fra: 'fr', spa: 'es', ita: 'it', por: 'pt',
        nld: 'nl', pol: 'pl', rus: 'ru', jpn: 'ja', zho: 'zh',
        ara: 'ar', kor: 'ko', hin: 'hi', swe: 'sv', dan: 'da',
        nor: 'no', fin: 'fi', tur: 'tr', ell: 'el', ces: 'cs',
        ron: 'ro', hun: 'hu', ukr: 'uk', vie: 'vi', tha: 'th',
      }
      const langCode = ISO3_TO_ISO1[language] ?? language
      form.append('language_code', langCode)
      // Do NOT add secondary_language_codes=en: benchmark showed it causes
      // Scribe to conflate German surnames (Becker) with German nouns (Bäcker),
      // dropping P2 accuracy from 100% to 0%. Pure lang=de gets 95% overall.
    }
    // Keyterm biasing: bias the model toward quest vocabulary (20% surcharge).
    for (const term of keyterms) {
      form.append('keyterms', term)
    }
    return {
      method: 'POST',
      headers: { 'xi-api-key': env.ELEVENLABS_API_KEY },
      body: form,
    }
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    const rawMsg = `Scribe ${res.status}: ${body.slice(0, 200)}`
    console.error('[iris] STT upstream error:', rawMsg)
    throw new IrisProviderError(
      classifyElevenLabsStatus(res.status, body),
      'stt',
      rawMsg,
    )
  }

  const json = (await res.json()) as {
    text?: string
    language_code?: string
    language_probability?: number
  }
  console.log(
    `[iris] scribe: lang=${json.language_code}` +
      ` p=${json.language_probability?.toFixed(2)}` +
      ` text="${(json.text ?? '').slice(0, 60)}"`,
  )
  return (json.text ?? '').trim()
}

// ---- Batch TTS fallback ----

/**
 * Batch TTS fallback: POST to ElevenLabs /stream and pipe binary audio
 * frames to the client WebSocket. Used when streaming TTS is unavailable.
 *
 * The `ws` parameter is typed as WebSocket; for DurableObjects pass the
 * broadcast shim from makeBroadcastWS().
 */
export async function streamTTSBatch(
  text: string,
  ws: WebSocket,
  env: Env,
  voiceId: string = DEFAULT_VOICE_ID,
  /** ElevenLabs voice_settings.speed (0.7–1.2). Default 1.0 = normal. */
  speed = 1.0,
): Promise<void> {
  const url = `${ELEVEN_API}/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`
  const res = await fetchWithRetry(url, () => ({
    method: 'POST',
    headers: {
      'xi-api-key': env.ELEVENLABS_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      model_id: ELEVENLABS_TTS_MODEL,
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
    }),
  }))
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '')
    const rawMsg = `TTS ${res.status}: ${body.slice(0, 200)}`
    console.error('[iris] TTS upstream error:', rawMsg)
    throw new IrisProviderError(
      classifyElevenLabsStatus(res.status, body),
      'tts',
      rawMsg,
    )
  }
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    try {
      ws.send(value)
    } catch {
      return // client WebSocket closed
    }
  }
}
