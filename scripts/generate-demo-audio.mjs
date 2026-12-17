/**
 * Generate public/iris-demo.mp3 through the same ElevenLabs path the live
 * iris app uses: sentence-boundary splitting → one HTTP call per segment →
 * concatenated MP3 chunks written to disk.
 *
 * Usage:
 *   ELEVENLABS_API_KEY=sk_... node scripts/generate-demo-audio.mjs
 *   # or, if you have a .env.local:
 *   node --env-file=.env.local scripts/generate-demo-audio.mjs
 *
 * Re-run this whenever the homepage sample text (client/HomePage.tsx) or the
 * voice settings in worker/streaming-tts.ts change.
 *
 * Spends ElevenLabs credits, so it passes the reflect spend guard first
 * (scripts/spend-guard.mjs): one `reflect spend check` for the batch, and
 * no request if it refuses or `reflect` is not on PATH.
 */

import { writeFileSync } from 'fs'
import { spendCheck, settleElevenLabsBatch } from './spend-guard.mjs'
import { fileURLToPath } from 'url'
import { join, dirname } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')

// ── voice config — mirrors worker/characters/iris.ts + worker/streaming-tts.ts ──

const VOICE_ID       = 'XB0fDUnXU5powFXDhCwa'
const MODEL_ID       = 'eleven_v4_turbo'
const OUTPUT_FORMAT  = 'mp3_44100_128'
const VOICE_SETTINGS = { stability: 0.5, similarity_boost: 0.75, speed: 1.0 }
// Language code tells ElevenLabs to apply German phonology for German words in
// mixed-language text. Without it, the model often defaults to English
// pronunciation for the German segments.
const LANGUAGE_CODE  = 'de'

// ── sample text — read from client/HomePage.tsx (IrisMessageText raw const) ──
// Keep in sync with that file. The raw string is:
// 'Almost! With gehen we use bin: Ich bin gestern ins Kino gegangen. And "it
// was great" is "Es war großartig!" Try saying it, and keep the o in groß long.'
const SAMPLE_TEXT = 'Almost! With gehen we use bin: Ich bin gestern ins Kino gegangen. And "it was great" is "Es war großartig!" Try saying it, and keep the o in groß long.'

// ── sentence splitting — mirrors worker/streaming-tts.ts ──

const MIN_SEGMENT_CHARS = 25
const SENTENCE_BOUNDARY_RE = /[.!?—]["']?\s+/g

function extractSegments(buf) {
  const segments = []
  if (buf.length < MIN_SEGMENT_CHARS) return { segments, remaining: buf }

  const re = new RegExp(SENTENCE_BOUNDARY_RE.source, 'g')
  let pos = 0
  let m
  while ((m = re.exec(buf)) !== null) {
    const end = m.index + m[0].length
    const segment = buf.slice(pos, end).trim()
    if (segment.length >= MIN_SEGMENT_CHARS) {
      segments.push(segment)
      pos = end
    }
  }
  return { segments, remaining: buf.slice(pos).trim() }
}

function getSegments(text) {
  const { segments, remaining } = extractSegments(text)
  if (remaining) segments.push(remaining)
  return segments
}

// ── ElevenLabs HTTP /stream — one call per segment ──

async function fetchSegmentAudio(text, apiKey) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}/stream?output_format=${OUTPUT_FORMAT}`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      model_id: MODEL_ID,
      voice_settings: VOICE_SETTINGS,
      language_code: LANGUAGE_CODE,
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`ElevenLabs ${res.status}: ${body.slice(0, 300)}`)
  }
  const arrayBuf = await res.arrayBuffer()
  return Buffer.from(arrayBuf)
}

// ── main ──

async function main() {
  const apiKey = process.env.ELEVENLABS_API_KEY
  if (!apiKey) {
    console.error('ELEVENLABS_API_KEY env var is required')
    process.exit(1)
  }

  const segments = getSegments(SAMPLE_TEXT)
  console.log(`Segments (${segments.length}):`)
  segments.forEach((s, i) => console.log(`  [${i + 1}] ${JSON.stringify(s)}`))

  // Pass the reflect spend guard once for the whole batch before any
  // request. Estimate: 1 credit per character sent, a ceiling (the price of
  // eleven_v4_turbo has not been measured). Exits on refusal.
  const estimate = segments.reduce((n, s) => n + s.length, 0)
  const sinceUnix = Math.floor(Date.now() / 1000) - 5
  const callId = spendCheck({
    provider: 'elevenlabs',
    estimate,
    what: `iris homepage demo audio: ${segments.length} segments`,
  })

  const chunks = []
  const sent = []
  try {
    for (const [i, segment] of segments.entries()) {
      console.log(`Generating segment ${i + 1}/${segments.length} …`)
      sent.push(segment)
      const audio = await fetchSegmentAudio(segment, apiKey)
      console.log(`  → ${audio.byteLength} bytes`)
      chunks.push(audio)
    }
  } finally {
    await settleElevenLabsBatch({ callId, apiKey, voiceId: VOICE_ID, texts: sent, sinceUnix })
  }

  const combined = Buffer.concat(chunks)
  const outPath = join(ROOT, 'public', 'iris-demo.mp3')
  writeFileSync(outPath, combined)
  console.log(`\nWrote ${combined.byteLength} bytes to ${outPath}`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
