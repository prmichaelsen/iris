/**
 * Generate ElevenLabs TTS clips for voice E2E tests.
 *
 * Usage:
 *   ELEVENLABS_API_KEY=sk_... tsx tests/e2e/clips/generate.ts
 *
 * Writes WAV files to tests/e2e/clips/ and creates manifest.json.
 * Uses pcm_16000 output + WAV header so Chromium's fake audio device
 * can inject the files directly as microphone input.
 *
 * Keep clips swappable by manifest — the test harness reads the manifest
 * to find the right clip path for each user turn.
 *
 * Spends ElevenLabs credits, so it passes the reflect spend guard first
 * (scripts/spend-guard.mjs): one `reflect spend check` for the batch, and
 * no request if it refuses or `reflect` is not on PATH.
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { spendCheck, settleElevenLabsBatch } from '../../../scripts/spend-guard.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const API_KEY = process.env.ELEVENLABS_API_KEY
if (!API_KEY) {
  console.error('ELEVENLABS_API_KEY env var is required')
  process.exit(1)
}

// Multilingual voice that handles German well.
// Adam (pNInz6obpgDQGcFmaJgB) has good German pronunciation.
const VOICE_ID = 'pNInz6obpgDQGcFmaJgB'

const CLIPS: Array<{ id: string; text: string; language: string; description: string }> = [
  {
    id: 'flashcard-start',
    text: 'Lass uns eine Karteikartenrunde machen.',
    language: 'de',
    description: 'Ask Iris to start a flashcard round',
  },
  {
    id: 'karl-visit',
    text: 'Lass uns Karl besuchen.',
    language: 'de',
    description: 'Ask Iris to visit Karl the baker',
  },
  {
    id: 'bakery-items',
    text: 'Ich möchte drei Berliner und fünf Apfeltaschen.',
    language: 'de',
    description: 'Order items at the bakery (Karl quest dialog)',
  },
  {
    id: 'enough',
    text: 'Es reicht.',
    language: 'de',
    description: 'Signal that the current activity is enough',
  },
  {
    id: 'again',
    text: 'Noch einmal, bitte.',
    language: 'de',
    description: 'Ask to repeat / do another round',
  },
]

/** Build a standard RIFF/WAVE header for 16-bit LE mono PCM. */
function buildWavHeader(sampleRate: number, numSamples: number): Buffer {
  const dataBytes = numSamples * 2 // 16-bit = 2 bytes per sample
  const buf = Buffer.alloc(44)
  // RIFF
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  // fmt chunk
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16) // chunk size
  buf.writeUInt16LE(1, 20)  // PCM
  buf.writeUInt16LE(1, 22)  // mono
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28) // byte rate
  buf.writeUInt16LE(2, 32)  // block align
  buf.writeUInt16LE(16, 34) // bits per sample
  // data chunk
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  return buf
}

/** Returns true when it requested audio, false when the clip already existed. */
async function generateClip(clip: (typeof CLIPS)[number]): Promise<boolean> {
  const outputPath = path.join(__dirname, `${clip.id}.wav`)
  if (fs.existsSync(outputPath)) {
    console.log(`[skip] ${clip.id}.wav already exists`)
    return false
  }

  console.log(`[gen] ${clip.id}: "${clip.text}"`)

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=pcm_16000`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': API_KEY!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: clip.text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.8,
          speed: 0.9, // slightly slower for learner clarity
        },
      }),
    },
  )

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`ElevenLabs error ${res.status}: ${body}`)
  }

  const pcmBuf = Buffer.from(await res.arrayBuffer())
  const numSamples = pcmBuf.length / 2 // 16-bit samples
  const header = buildWavHeader(16000, numSamples)
  const wavBuf = Buffer.concat([header, pcmBuf])
  fs.writeFileSync(outputPath, wavBuf)
  console.log(`[gen] wrote ${outputPath} (${wavBuf.length} bytes, ${(numSamples / 16000).toFixed(2)}s)`)
  return true
}

async function main() {
  // Pass the reflect spend guard once for the whole batch before any
  // request. Estimate: 1 credit per character sent, a ceiling (measured
  // 0.485/char for eleven_multilingual_v2, 2026-12-17). Exits on refusal.
  const toGenerate = CLIPS.filter((c) => !fs.existsSync(path.join(__dirname, `${c.id}.wav`)))
  const estimate = toGenerate.reduce((n, c) => n + c.text.length, 0)
  const sent: string[] = []
  let callId: string | null = null
  const sinceUnix = Math.floor(Date.now() / 1000) - 5
  if (toGenerate.length > 0) {
    callId = spendCheck({
      provider: 'elevenlabs',
      estimate,
      what: `iris e2e voice clips: ${toGenerate.length} clips`,
    })
  }

  try {
    for (const clip of CLIPS) {
      if (await generateClip(clip)) sent.push(clip.text)
    }
  } finally {
    if (callId) {
      await settleElevenLabsBatch({ callId, apiKey: API_KEY!, voiceId: VOICE_ID, texts: sent, sinceUnix })
    }
  }

  // Write manifest
  const manifest = CLIPS.map((c) => ({
    id: c.id,
    file: `${c.id}.wav`,
    text: c.text,
    language: c.language,
    description: c.description,
  }))
  const manifestPath = path.join(__dirname, 'manifest.json')
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
  console.log(`[gen] manifest written to ${manifestPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
