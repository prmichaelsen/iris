/**
 * Shared helpers for iris voice E2E tests.
 *
 * Key design decisions:
 * - Audio tap is injected via addInitScript (no client code changes) by
 *   patching AudioContext.prototype.createBufferSource to also connect
 *   every source node to a MediaStreamDestination that MediaRecorder captures.
 * - WS sniffing is injected via addInitScript (same pattern as other specs).
 * - Each voice turn uses a separate browser instance with the appropriate
 *   --use-file-for-fake-audio-capture clip, so the conversation state must
 *   be preserved via the session cookie across launches.
 */

import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'
import { SESSION_COOKIE } from '../test-credentials'

export const __dir = path.dirname(fileURLToPath(import.meta.url))
export const CLIPS_DIR = path.resolve(__dir, 'clips')
export const SITE = 'https://askiris.chat'

// Shared test account — same as other E2E specs.
// Use resetConversation() at start of each test to get a clean slate.
export { SESSION_COOKIE } from '../test-credentials'

/** Load clip manifest. Returns map from clip id → absolute path. */
export function loadClips(): Map<string, string> {
  const manifestPath = path.join(CLIPS_DIR, 'manifest.json')
  const manifest: Array<{ id: string; file: string }> = JSON.parse(
    fs.readFileSync(manifestPath, 'utf-8'),
  )
  const map = new Map<string, string>()
  for (const entry of manifest) {
    map.set(entry.id, path.join(CLIPS_DIR, entry.file))
  }
  return map
}

/**
 * Launch a Chromium browser instance with fake-mic args pointing to the given
 * WAV clip. The fake device injects the WAV as the microphone stream so the
 * app's getUserMedia() receives recorded audio without a physical mic.
 *
 * --use-fake-ui-for-media-stream: suppress the browser permission dialog
 * --use-fake-device-for-media-stream: use software audio device
 * --use-file-for-fake-audio-capture: inject WAV as mic input
 *
 * The %noloop suffix tells Chromium to play the WAV exactly once, then
 * silence. Without it, Chromium loops the file, causing the STT transcript
 * to contain repeated or truncated text.
 */
export async function launchWithClip(clipPath: string): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      // %noloop: play the clip once only, then silence (Chromium default loops)
      `--use-file-for-fake-audio-capture=${clipPath}%noloop`,
      // Autoplay policy: allow audio to play without user gesture in headless
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
}

/** Create a browser context with the test session cookie. */
export async function newIrisContext(
  browser: Browser,
  runDir: string,
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    recordVideo: { dir: runDir, size: { width: 390, height: 844 } },
  })
  await ctx.addCookies([
    {
      name: 'iris_session',
      value: SESSION_COOKIE,
      domain: 'askiris.chat',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ])
  return ctx
}

/**
 * Init script: patches AudioContext to also route all buffer sources to a
 * MediaStreamDestination so MediaRecorder can capture what Iris plays.
 * Also patches WebSocket to expose __sendToIris and capture WS messages.
 *
 * Usage: await page.addInitScript(wsAndAudioTapScript)
 *
 * After the test, call __stopAudioTap() (page.evaluate) to stop recording
 * and retrieve the base64 blob.
 */
export const wsAndAudioTapScript = (): void => {
  // ---- WS proxy (same pattern as other specs) ----
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  ;(window as any).__irisMessages = []
  ;(window as any).__irisBinaryFrames = 0

  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      if (String(url).includes('askiris.chat') || !String(url).startsWith('http')) {
        ;(window as any).__irisWS = this
        this.addEventListener('message', (event: MessageEvent) => {
          if (typeof event.data === 'string') {
            try {
              const msg = JSON.parse(event.data)
              ;(window as any).__irisMessages.push({ ...msg, _ts: Date.now() })
            } catch {}
          } else {
            ;(window as any).__irisBinaryFrames++
          }
        })
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS
  ;(window as any).__sendToIris = (msg: object) => {
    const ws = (window as any).__irisWS
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
      return true
    }
    return false
  }
  ;(window as any).__irisReceivedType = (type: string) =>
    ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === type)

  // ---- Audio tap ----
  // Patch AudioContext so createBufferSource also connects to a tap destination.
  // The tap is started lazily on first AudioContext creation.
  const tapState: {
    dest: MediaStreamDestinationNode | null
    recorder: MediaRecorder | null
    chunks: Blob[]
    segments: Array<{
      index: number
      speaker: string
      text: string
      enqueueMs: number
      startMs?: number
      endMs?: number
    }>
    segIndex: number
    ac: AudioContext | null
    /** Count of AudioBufferSourceNode.start() calls this session. */
    sourcesStarted: number
    /** AudioContext.state captured at first source.start() — 'running' means
     *  the streaming path worked; 'suspended' means only blob fallback works. */
    firstSourceCtxState: string
    /** Date.now() at first source.start() — compare with doneEventMs to
     *  determine streaming vs blob-fallback: if < doneEventMs → streaming
     *  (sources were scheduled DURING the reply); if >= → blob fallback
     *  (playBlob fired AFTER done arrived). */
    firstSourceStartMs: number | null
  } = {
    dest: null,
    recorder: null,
    chunks: [],
    segments: [],
    segIndex: 0,
    ac: null,
    sourcesStarted: 0,
    firstSourceCtxState: 'unknown',
    firstSourceStartMs: null,
  }
  ;(window as any).__irisTap = tapState

  const OrigAC = (window as any).AudioContext || (window as any).webkitAudioContext
  if (!OrigAC) return

  // Patch createBufferSource on the prototype so ALL AudioContext instances benefit.
  const origCBS = OrigAC.prototype.createBufferSource as (
    this: AudioContext,
  ) => AudioBufferSourceNode
  OrigAC.prototype.createBufferSource = function (this: AudioContext) {
    const src = origCBS.call(this)
    // Remember the tap dest when the source is started (lazily).
    const origStart = src.start.bind(src)
    ;(src as any).start = (...args: Parameters<AudioBufferSourceNode['start']>) => {
      origStart(...args)
      const tap = (window as any).__irisTap
      // Track source scheduling for audio-path assertions.
      if (tap.sourcesStarted === 0) {
        tap.firstSourceCtxState = tap.ac?.state ?? 'unknown'
        tap.firstSourceStartMs = Date.now()
      }
      tap.sourcesStarted = (tap.sourcesStarted ?? 0) + 1
      if (tap.dest) {
        try {
          src.connect(tap.dest)
        } catch {
          // already connected or already stopped — ignore
        }
      }
    }
    return src
  }

  // Subclass AudioContext to auto-create tap destination on construction.
  class PatchedAC extends OrigAC {
    constructor(opts?: AudioContextOptions) {
      super(opts)
      const tap = (window as any).__irisTap
      if (!tap.ac) {
        tap.ac = this
        tap.dest = this.createMediaStreamDestination()
        const mr = new MediaRecorder(tap.dest.stream, {
          mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : 'audio/webm',
        })
        mr.ondataavailable = (e: BlobEvent) => {
          if (e.data.size > 0) tap.chunks.push(e.data)
        }
        mr.start(200) // 200ms timeslices for low-latency capture
        tap.recorder = mr
      }
    }
  }
  ;(window as any).AudioContext = PatchedAC
  if ((window as any).webkitAudioContext) {
    ;(window as any).webkitAudioContext = PatchedAC
  }

  // Track WS segment events for the segment log.
  // The WS proxy above has already patched WebSocket; we hook into irisMessages
  // polling to track response_text and bubble_audio_flush events in real time.
  let _lastSpeaker = 'Iris'
  let _lastText = ''
  const _checkSegments = () => {
    const msgs = (window as any).__irisMessages as Array<{
      type?: string
      text?: string
      speaker_name?: string
      _ts?: number
    }>
    for (const m of msgs) {
      if (!m._processed) {
        ;(m as any)._processed = true
        if (m.type === 'response_text') {
          _lastSpeaker = m.speaker_name ?? 'Iris'
          _lastText = (_lastText + (m.text ?? '')).slice(-500) // keep last 500 chars
        } else if (m.type === 'bubble_audio_flush' || m.type === 'done') {
          if (_lastText) {
            tapState.segments.push({
              index: tapState.segIndex++,
              speaker: _lastSpeaker,
              text: _lastText,
              enqueueMs: m._ts ?? Date.now(),
            })
            _lastText = ''
          }
        }
      }
    }
    setTimeout(_checkSegments, 200)
  }
  setTimeout(_checkSegments, 200)

  // Expose stop helper — call from page.evaluate to get base64 blob.
  ;(window as any).__stopAudioTap = (): Promise<{ base64: string; mimeType: string; segments: typeof tapState.segments }> =>
    new Promise((resolve) => {
      const tap = (window as any).__irisTap
      if (!tap.recorder || tap.recorder.state === 'inactive') {
        resolve({ base64: '', mimeType: 'audio/webm', segments: tap.segments })
        return
      }
      const recorder = tap.recorder
      tap.recorder = null
      recorder.onstop = () => {
        const blob = new Blob(tap.chunks, { type: recorder.mimeType || 'audio/webm' })
        const reader = new FileReader()
        reader.onload = (e) => {
          const dataUrl = e.target?.result as string
          const base64 = dataUrl.split(',')[1] ?? ''
          resolve({ base64, mimeType: recorder.mimeType || 'audio/webm', segments: tap.segments })
        }
        reader.readAsDataURL(blob)
      }
      recorder.stop()
    })
}

/** Navigate to iris and wait for WS to open. */
export async function navigateAndConnect(
  page: Page,
  timeoutMs = 30_000,
): Promise<void> {
  await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const ready: number = await page.evaluate(
      () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('WS never reached OPEN state within timeout')
}

/** Send a text_input message (bypasses STT — used for non-voice turns). */
export async function sendText(page: Page, text: string): Promise<void> {
  const sent: boolean = await page.evaluate(
    (t) => (window as any).__sendToIris({ type: 'text_input', text: t }),
    text,
  )
  if (!sent) throw new Error('WS not open when sendText called')
}

/** Send a reset message to clear conversation state.
 * Waits for reset_ack from server (up to 10s) so the caller knows
 * the character state is fully cleared before proceeding. */
export async function resetConversation(page: Page): Promise<string> {
  // Clear prior reset_ack messages so we can detect the new one.
  await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'reset_ack') msgs.splice(i, 1)
    }
  })
  await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
  // Wait for server ack (confirms reset handler has completed)
  let activeChar = 'unknown'
  try {
    await page.waitForFunction(
      () => ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === 'reset_ack'),
      { timeout: 10_000 },
    )
    activeChar = await page.evaluate(() => {
      const msgs = (window as any).__irisMessages as Array<{ type?: string; active_character?: string }>
      const ack = msgs.find(m => m.type === 'reset_ack')
      return ack?.active_character ?? 'unknown'
    })
  } catch {
    // Fallback: server may not send ack (older deploy); use blind wait.
    await page.waitForTimeout(2_000)
  }
  return activeChar
}

/** Wait for a WS message of the given type. */
export async function waitForMessage(
  page: Page,
  type: string,
  timeoutMs = 90_000,
): Promise<void> {
  await page.waitForFunction(
    (t) =>
      ((window as any).__irisMessages as Array<{ type?: string }>).some((m) => m.type === t),
    type,
    { timeout: timeoutMs },
  )
}

/**
 * Perform one voice turn:
 *   1. Click the mic button via page.mouse (real input pipeline, user activation)
 *   2. Hold for holdMs (the fake mic WAV plays during this time)
 *   3. Release (mouseup) → app stops recording, sends blob to STT
 *   4. Wait for 'done' event (full turn complete)
 *
 * Uses page.mouse.down()/up() rather than dispatchEvent to create a real
 * user activation — getUserMedia requires this in Chrome even with
 * --use-fake-ui-for-media-stream.
 *
 * The browser must have been launched with --use-file-for-fake-audio-capture
 * pointing to the right clip. The clip should be short (< holdMs).
 */
export async function voiceTurn(
  page: Page,
  opts: { holdMs?: number; turnTimeoutMs?: number } = {},
): Promise<void> {
  const holdMs = opts.holdMs ?? 3_000
  const turnTimeoutMs = opts.turnTimeoutMs ?? 90_000

  // Wait for mic button to be enabled
  const micBtn = page.locator('button.mic:not([disabled])')
  await micBtn.waitFor({ timeout: 15_000 })

  // Get button center coordinates for page.mouse
  const box = await micBtn.boundingBox()
  if (!box) throw new Error('mic button has no bounding box')
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2

  // Clear any prior 'done' messages so we can wait for the new one
  await page.evaluate(() => {
    const msgs = (window as any).__irisMessages as Array<{ type?: string }>
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].type === 'done') msgs.splice(i, 1)
    }
  })

  // Move to button and press down — creates real user activation (isTrusted=true)
  // so getUserMedia works without a physical gesture
  await page.mouse.move(cx, cy)
  await page.mouse.down()

  // Hold for the duration of the clip + a small buffer
  await page.waitForTimeout(holdMs)

  // Release — app stops recording + sends blob to worker via WS
  await page.mouse.up()

  // Brief wait for status to settle after mouseup before checking 'done'
  await page.waitForTimeout(200)

  // Diagnostic: check status and whether audio was sent
  const diagInfo = await page.evaluate(() => {
    const ws = (window as any).__irisWS as WebSocket | null
    const msgs = (window as any).__irisMessages as Array<{ type?: string }> | undefined
    const btn = document.querySelector('button.mic')
    const cls = btn?.className ?? ''
    const statusMatch = cls.match(/mic-(\w+)/)
    return {
      wsReadyState: ws?.readyState ?? -1,
      msgCount: msgs?.length ?? 0,
      status: statusMatch?.[1] ?? 'unknown',
      hasDone: msgs?.some((m) => m.type === 'done') ?? false,
      errorText: (document.querySelector('.error-banner, [data-testid="error"]') as HTMLElement | null)?.textContent?.trim() ?? '',
    }
  })
  console.log('[voiceTurn] diag after mouseup:', JSON.stringify(diagInfo))

  // Wait for the full turn to complete (STT + Claude + TTS)
  await waitForMessage(page, 'done', turnTimeoutMs)
}

/**
 * Persist the audio tap output and segment log to the run directory.
 * Returns the paths written.
 */
export async function saveTapOutput(
  page: Page,
  runDir: string,
  baseName: string,
): Promise<{ audioPath: string; segmentsPath: string }> {
  const result = await page.evaluate(() => (window as any).__stopAudioTap())
  const audioExt = result.mimeType.includes('ogg') ? '.ogg' : '.webm'
  const audioPath = path.join(runDir, `${baseName}${audioExt}`)
  const segmentsPath = path.join(runDir, `${baseName}-segments.json`)

  if (result.base64) {
    const buf = Buffer.from(result.base64, 'base64')
    fs.writeFileSync(audioPath, buf)
  }
  fs.writeFileSync(segmentsPath, JSON.stringify(result.segments, null, 2))
  return { audioPath, segmentsPath }
}

/** Make a per-run output directory with a timestamp prefix. */
export function makeRunDir(label: string): string {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + 'Z'
  const dir = path.resolve(__dir, '../../test-results', 'voice-runs', `${ts}-${label}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Save a summary JSON for the run.
 */
export function saveRunSummary(
  runDir: string,
  data: Record<string, unknown>,
): void {
  fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(data, null, 2))
}
