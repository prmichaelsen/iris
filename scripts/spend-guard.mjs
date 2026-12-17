/* @scry.entry
id: code.iris-script-spend-guard~3d55c69c
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:elevenlabs", "elevenlabs", "topic:spend-guard", "spend-guard", "topic:paid-api", "paid-api", "script"]
summary: >
  The reflect spend guard for iris scripts that a wake runs by hand and
  that spend ElevenLabs credits (tests/e2e/clips/generate.ts,
  scripts/generate-demo-audio.mjs). spendCheck() runs `reflect spend
  check` once per batch before the first request and exits the script on
  refusal or when reflect is missing; settleElevenLabsBatch() measures the
  real charge from GET /v1/history and runs `reflect spend settle`.
  Also: reflect spend check from node, spend cap, ElevenLabs credits,
  over_cap, SPEND_DIRECTIVE, --directive, history character_count_change,
  e2e voice clips, demo audio, paid API guard in iris.
rationale: >
  On 2026-12-17 one wake spent about 244,000 ElevenLabs credits with
  nothing stopping it; every code path that spends credits now passes the
  shared guard. One helper keeps both iris scripts on the same rules.
applies: >
  adding a script that calls ElevenLabs or another paid API in iris,
  regenerating e2e voice clips, regenerating the homepage demo audio,
  debugging a spend guard refusal in an iris script
seeded_questions:
  - "How do iris scripts check the spend guard before ElevenLabs calls?"
  - "iris spend guard script helper"
  - "Why did generate-demo-audio stop with over_cap?"
  - "How do I raise the ElevenLabs cap for an iris clip batch?"
@scry.entry.end */
/* @scry.bind iris-spend-guard~10cc2e15 lesson.paid-api-spend-guard-244k-elevenlabs-credits~d500384c pass the guard before paid calls */
/* @scry.bind iris-spend-guard-metering~0a6bd83f lesson.elevenlabs-usage-count-lags-per-request-metering~3c935c35 settle from /v1/history */

/**
 * The reflect spend guard, for iris scripts that a wake runs by hand and
 * that call a paid API (ElevenLabs text-to-speech today).
 *
 * spendCheck() runs `reflect spend check` once for a whole batch before the
 * first paid request and returns the call id. When the guard refuses (exit
 * 3), when `reflect` is not on PATH, or when it fails in any other way, the
 * script exits with the guard's message and makes no request.
 *
 * spendSettle() logs what the batch really cost. elevenLabsCreditsCharged()
 * measures that cost from GET /v1/history: the sum of
 * character_count_change_to minus character_count_change_from over the
 * history items whose text is one this script sent, dated at or after the
 * batch start. The plan balance is not used, because it trails requests and
 * moves with other tracks' use of the same workspace.
 *
 * Set SPEND_DIRECTIVE to a followup or message file to pass it to the guard
 * as --directive, when a wake continues work whose directive names its own
 * "Spend cap: elevenlabs <amount>" line.
 */

import { spawnSync } from 'child_process'

/**
 * @param {{ provider: string, estimate: number, what: string }} args
 * @returns {string} the call id `reflect spend check` printed
 */
export function spendCheck({ provider, estimate, what }) {
  const argv = ['spend', 'check', '-p', provider, '-e', String(estimate), '-w', what]
  const directive = process.env.SPEND_DIRECTIVE?.trim()
  if (directive) argv.push('--directive', directive)

  const r = spawnSync('reflect', argv, { encoding: 'utf8' })
  if (r.error) {
    console.error(
      `spend guard: cannot run \`reflect spend check\` (${r.error.message}). ` +
        'Requesting no audio: this script does not run without the guard.',
    )
    process.exit(1)
  }
  if (r.status !== 0) {
    const reason = (r.stderr || r.stdout || '').trim()
    console.error(reason || `spend guard: \`reflect spend check\` exited ${r.status}`)
    console.error('Requesting no audio.')
    process.exit(r.status || 1)
  }
  const callId = r.stdout.trim().split(/\s+/).pop()
  if (!callId) {
    console.error('spend guard: `reflect spend check` printed no call id. Requesting no audio.')
    process.exit(1)
  }
  console.log(`spend guard: allowed ${provider} ${estimate} (${what}), call ${callId}`)
  return callId
}

/**
 * @param {string} callId
 * @param {number} actual
 * @param {string} note
 */
export function spendSettle(callId, actual, note) {
  const r = spawnSync('reflect', ['spend', 'settle', callId, '--actual', String(actual), '--note', note], {
    encoding: 'utf8',
  })
  if (r.error || r.status !== 0) {
    const reason = r.error ? r.error.message : (r.stderr || r.stdout || '').trim()
    console.error(`spend guard: settle failed for ${callId}; it counts at its estimate. ${reason}`)
    return
  }
  console.log(`spend guard: settled ${callId} at ${actual}`)
}

/**
 * Credits ElevenLabs charged for the given texts, from GET /v1/history.
 * History can trail requests by a few seconds, so it polls until every text
 * is matched. Returns null when it cannot match them all.
 *
 * @param {{ apiKey: string, voiceId: string, texts: string[], sinceUnix: number }} args
 * @returns {Promise<number | null>}
 */
export async function elevenLabsCreditsCharged({ apiKey, voiceId, texts, sinceUnix }) {
  const wanted = texts.slice()
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await new Promise((res) => setTimeout(res, 3000))
    const url = `https://api.elevenlabs.io/v1/history?page_size=100&voice_id=${encodeURIComponent(voiceId)}`
    let items
    try {
      const res = await fetch(url, { headers: { 'xi-api-key': apiKey } })
      if (!res.ok) continue
      items = (await res.json()).history ?? []
    } catch {
      continue
    }
    const left = wanted.slice()
    let credits = 0
    const used = new Set()
    for (const item of items) {
      if ((item.date_unix ?? 0) < sinceUnix || used.has(item.history_item_id)) continue
      const i = left.indexOf(item.text)
      if (i === -1) continue
      left.splice(i, 1)
      used.add(item.history_item_id)
      credits += (item.character_count_change_to ?? 0) - (item.character_count_change_from ?? 0)
    }
    if (left.length === 0) return credits
  }
  return null
}

/**
 * Settle a batch from history, or say plainly that it counts at its estimate.
 *
 * @param {{ callId: string, apiKey: string, voiceId: string, texts: string[], sinceUnix: number }} args
 */
export async function settleElevenLabsBatch({ callId, apiKey, voiceId, texts, sinceUnix }) {
  if (texts.length === 0) {
    spendSettle(callId, 0, 'no requests were made')
    return
  }
  const credits = await elevenLabsCreditsCharged({ apiKey, voiceId, texts, sinceUnix })
  if (credits === null) {
    console.error(
      `spend guard: could not match all ${texts.length} requests in /v1/history; ` +
        `call ${callId} counts at its estimate.`,
    )
    return
  }
  spendSettle(callId, credits, `GET /v1/history, ${texts.length} requests, change_to minus change_from`)
}
