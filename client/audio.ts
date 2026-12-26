import { ChunkReorderBuffer } from './chunk-reorder-buffer'
export { ChunkReorderBuffer } from './chunk-reorder-buffer'
import { appendEvent } from './client-event-log'
import { voiceOutput } from './voice-output'

// iOS 16.4+: set audio session category to play-and-record at module init.
// This keeps the page in the play-and-record category from the start so
// opening the microphone (getUserMedia) does not switch the iOS audio session
// mid-conversation — a switch silences any AudioContext sources that are
// currently playing. Without this, T1 streamed reply audio stops when the
// mic is captured for the next turn.
//
// Placed here (module init) so it runs before the first getUserMedia call
// and before the first AudioContext unlock, covering both C and T1 arms.
//
// navigator.audioSession is iOS/WKWebView-only (W3C Audio Session Level 1,
// Safari 16.4+). Desktop browsers (Chrome, Firefox, Safari macOS 14 and
// earlier) do not expose this API; the guard makes it a no-op there.
// Safari macOS 15+ ships the API experimentally but setting play-and-record
// on desktop is harmless — it's a hint the browser may ignore.
//
// Exported for unit testing.
export function setAudioSessionPlayAndRecord(): void {
  if ('audioSession' in navigator) {
    ;(navigator as Navigator & { audioSession: { type: string } })
      .audioSession.type = 'play-and-record'
  }
}
setAudioSessionPlayAndRecord()

// Single AudioContext for the whole page — used for response playback.
// HTMLAudioElement was unreliable on iOS (per-element unlock); routing
// playback through AudioContext + AudioBufferSourceNode unlocks globally
// once the context is resumed inside a user gesture.
let audioCtx: AudioContext | null = null
let audioUnlocked = false

function ctx(): AudioContext {
  if (!audioCtx) {
    audioCtx = new AudioContext()
    // actx_created/actx_state not in event enum — no-op
  }
  return audioCtx
}

// Call this from a user gesture handler (button mousedown/touchstart/touchend
// or click). Must run BEFORE any await — Safari forgets the activation if a
// promise resolves between the gesture and resume().
//
// Called on EVERY gesture, not just the first. iOS WebKit can re-suspend the
// AudioContext after mic capture or backgrounding; the audioUnlocked flag
// tracks whether we have ever unlocked, but resume() must fire on every
// gesture where the context is found suspended.
export function unlockAudioPlayback(): void {
  if (!audioUnlocked) audioUnlocked = true
  const c = ctx()
  if (c.state === 'suspended') {
    // Fire and forget — we cannot await here without losing the gesture.
    c.resume().catch(() => {})
  }
}

// ---- Microphone capture ----

export class Recorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: Blob[] = []

  // Keep the MediaStream alive for the page lifetime. iOS WebKit returns
  // muted/empty streams when re-acquiring the mic too soon after release.
  private async ensureStream(): Promise<MediaStream> {
    if (this.stream && this.stream.active) return this.stream
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    return this.stream
  }

  /** Return the active MediaStream so callers can share it (e.g. LiveRecorder
   *  for PTT captions) without opening a second getUserMedia on iOS. */
  getStream(): MediaStream | null {
    return this.stream && this.stream.active ? this.stream : null
  }

  async start(): Promise<void> {
    this.chunks = []
    const stream = await this.ensureStream()
    const mimeType = pickMimeType()
    this.recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data)
    }
    // No timeslice: iOS Safari produces fragmented mp4 with timeslice, which
    // Scribe can't decode ("file corrupted"). Without timeslice, stop() emits
    // a single complete, well-formed file — that's what Scribe needs.
    this.recorder.start()
  }

  async stop(): Promise<Blob> {
    return new Promise((resolve) => {
      if (!this.recorder) {
        resolve(new Blob())
        return
      }
      const recorder = this.recorder
      const type = recorder.mimeType || 'audio/webm'

      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        this.recorder = null
        resolve(new Blob(this.chunks, { type }))
      }

      recorder.onstop = finish
      recorder.stop()
      // Safety net for iOS where onstop sometimes fails to fire.
      setTimeout(finish, 1500)
    })
  }

  release(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.recorder = null
  }
}

// ---- Live mode capture (AudioWorklet → 16 kHz Int16 PCM chunks) ----

// Served from public/ as a plain HTTP URL — Safari iOS rejects data: URLs in
// AudioWorklet.addModule(). The file at public/pcm-capture-worklet.js is the
// same source as client/pcm-capture-worklet.js; Vite copies it verbatim.
const PCM_CAPTURE_WORKLET_URL = '/pcm-capture-worklet.js'

let workletLoaded: Promise<void> | null = null
async function ensurePCMCaptureWorklet(ac: AudioContext): Promise<void> {
  if (!workletLoaded) {
    workletLoaded = ac.audioWorklet.addModule(PCM_CAPTURE_WORKLET_URL).catch((err) => {
      workletLoaded = null  // allow retry on the next go-live tap
      throw err
    })
  }
  return workletLoaded
}

// Continuous mic capture for "voice call" mode. Streams 16 kHz Int16 LE PCM
// chunks (~100 ms each) via the onChunk callback. Caller forwards them to
// the worker over WS; ElevenLabs Scribe v2 Realtime endpoints utterances
// server-side and emits committed transcripts.
export class LiveRecorder {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private node: AudioWorkletNode | null = null
  // When start() receives an existing stream from a Recorder, we do NOT own
  // the stream tracks — the Recorder keeps them alive between PTT presses.
  private ownStream = true
  private muted = false

  /** Live call "mute mic": no learner audio leaves until unmuted. The call
   *  stays open, so frames of silence go out instead. */
  setMuted(muted: boolean): void {
    this.muted = muted
    this.stream?.getAudioTracks().forEach((t) => { t.enabled = !muted })
  }

  /** Start streaming PCM to `onChunk`.
   *
   * Pass `existingStream` to reuse a MediaStream already open by a Recorder.
   * This avoids a second getUserMedia call on iOS, which would trigger another
   * audio-session category change and briefly drop the WebSocket.
   */
  async start(onChunk: (pcm: ArrayBuffer) => void, existingStream?: MediaStream): Promise<void> {
    const ac = ctx()
    if (ac.state === 'suspended') {
      try { await ac.resume() } catch {}
    }
    await ensurePCMCaptureWorklet(ac)

    if (existingStream) {
      // Reuse caller's stream — no getUserMedia, no iOS audio-session change.
      this.stream = existingStream
      this.ownStream = false
      // shared stream — no gum events
    } else {
      // AEC/NS/AGC matter here: the mic stays open while Iris is speaking
      // through the same speakers. The browser's echo cancellation is what
      // keeps Iris's voice from feeding back into Scribe and false-triggering
      // VAD commits.
      this.ownStream = true
      appendEvent('gum_request')
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
      } catch (gumErr) {
        appendEvent('gum_denied', { error: (gumErr as Error)?.name ?? 'unknown' })
        throw gumErr
      }
      appendEvent('gum_granted')
    }
    // Wire track-ended event to detect mic being taken away (e.g. iOS phone call).
    for (const track of this.stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        appendEvent('gum_track_ended')
      })
    }
    this.source = ac.createMediaStreamSource(this.stream)
    this.node = new AudioWorkletNode(ac, 'pcm-capture')
    this.node.port.onmessage = (e: MessageEvent<ArrayBuffer>) =>
      // Chunks already queued in the worklet may still hold audio: blank them.
      onChunk(this.muted ? new ArrayBuffer(e.data.byteLength) : e.data)
    this.source.connect(this.node)
    // Intentionally NOT connecting node → destination. The processor emits
    // no audio (only postMessage); a destination connection would just route
    // silence and create a feedback path on some browsers.
    this.ctx = ac
  }

  stop(): void {
    try { this.source?.disconnect() } catch {}
    try { this.node?.disconnect() } catch {}
    if (this.node) this.node.port.onmessage = null
    this.node = null
    this.source = null
    // Only stop tracks if we own the stream. When started with an existing
    // stream (PTT captions), the Recorder keeps the tracks alive between presses.
    if (this.ownStream) {
      this.stream?.getTracks().forEach((t) => t.stop())
    }
    this.stream = null
    // Leave the shared AudioContext alive for playback.
  }
}

function pickMimeType(): string | null {
  // mp4/AAC works in both MediaRecorder AND decodeAudioData on iOS WebKit.
  // iOS lies about webm/opus support: encoder works but decoder rejects the
  // bytes (WebKit Bugzilla 226922 / 238546 / 245428). Firefox doesn't record
  // mp4, so it falls through to webm where its decoder works fine.
  const candidates = [
    'audio/mp4',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ]
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c
  }
  return null
}

// ---- Response audio playback (mp3 chunks → AudioContext) ----
//
// StreamingPlayer plays audio incrementally: each arriving chunk is decoded
// and scheduled on the AudioContext timeline so playback begins with the
// first chunk rather than waiting for the entire turn to arrive.
//
// Fallback: if decodeAudioData fails on individual chunks (iOS Safari < 17
// or any browser that cannot decode a bare mp3 fragment), push() silently
// accumulates the bytes and the done handler plays the whole blob via
// playBlob() as before.
//
// Barge-in: the streaming session registers a PlaybackHandle as
// activePlayback so stopActivePlayback() stops all queued sources.
//
// Multi-speaker: nextStart persists across bubble_audio_flush events —
// each new speaker's chunks are scheduled immediately after the previous
// speaker's last source ends (gapless).  markEOS() must be called by the
// done handler before waitForAllDone() can resolve.

export class StreamingPlayer {
  // Raw bytes for history/replay blob — cleared by takeBlob()
  private rawChunks: Uint8Array[] = []

  // Incremental playback state
  private nextStart = 0
  private started = false
  private activeSources: AudioBufferSourceNode[] = []
  private pendingDecodes = 0
  private flushWaiters: Array<() => void> = []
  private resolveAllDone?: () => void
  private allDonePromise?: Promise<void>
  private eosReceived = false

  // Reorder buffer: ensures _scheduleBuffer is called in arrival order
  // even when concurrent decodeAudioData calls resolve out of order.
  // Root cause of "audio drops or reorders at speaker switch" (2026-12-05).
  private reorderBuf = new ChunkReorderBuffer<AudioBuffer | null>()

  // Decode chunk and schedule it on the AudioContext timeline.
  // Returns true only on the very first successfully-scheduled chunk of a
  // streaming session (the signal to send playback_state:true).
  //
  // Fix (2026-12-05): all chunks are decoded concurrently, but
  // _scheduleBuffer is now called strictly in arrival order using the
  // reorderBuf.  Previously, _scheduleBuffer was called in
  // decode-completion order, causing out-of-sequence scheduling and
  // the gaps / overlaps observed at speaker switches.
  async pushAsync(chunk: ArrayBuffer): Promise<boolean> {
    this.rawChunks.push(new Uint8Array(chunk))
    this.pendingDecodes++
    // Assign seq BEFORE the concurrent await — this is what makes the fix work.
    const mySeq = this.reorderBuf.alloc()
    let isFirst = false
    let decoded: AudioBuffer | null = null
    const c = ctx()
    // If the AudioContext was re-suspended (e.g. after backgrounding or mic
    // capture on iOS), try to resume it here. This mirrors playBlob's approach
    // and handles the case where the user-gesture unlock already fired but iOS
    // suspended the context again before audio chunks arrived.
    if (c.state === 'suspended') {
      try { await c.resume() } catch {}
    }
    console.debug('[iris:tts] enqueue chunk', { seq: mySeq, pendingDecodes: this.pendingDecodes, ctxState: c.state })
    try {
      if (c.state === 'running') {
        decoded = await c.decodeAudioData(chunk.slice(0))
      }
    } catch {
      // Chunk not independently decodable — blob fallback path
      decoded = null
    } finally {
      // Deposit and drain in arrival order.
      const toSchedule = this.reorderBuf.deposit(mySeq, decoded)
      for (const { seq: drainSeq, item: buf } of toSchedule) {
        console.debug('[iris:tts] schedule chunk', { seq: drainSeq, nextStart: this.nextStart, ctxState: c.state, hasBuffer: buf !== null })
        if (buf !== null) {
          const first = this._scheduleBuffer(c, buf)
          if (first) isFirst = true
        }
      }
      this.pendingDecodes--
      if (this.pendingDecodes === 0) {
        const waiters = this.flushWaiters
        this.flushWaiters = []
        waiters.forEach((r) => r())
        this._checkAllDone()
      }
    }
    return isFirst
  }

  get isEOSReceived(): boolean { return this.eosReceived }

  private _scheduleBuffer(c: AudioContext, buf: AudioBuffer): boolean {
    const isFirst = !this.started
    if (!this.started) {
      this.nextStart = c.currentTime + 0.05 // 50 ms head-start
      this.started = true
      // Do NOT reset eosReceived here. In normal flow it is false by default;
      // in the race condition where markEOS() fires before the first audio chunk
      // arrives, it is already true and must stay true so _checkAllDone() can
      // resolve the allDonePromise once the sources finish playing.

      let resolveAllDone!: () => void
      this.allDonePromise = new Promise<void>((r) => { resolveAllDone = r })
      this.resolveAllDone = resolveAllDone

      // Register a PlaybackHandle so barge-in (stopActivePlayback) stops us
      const player = this
      const streamHandle: PlaybackHandle = {
        stop() {
          player.activeSources.forEach((s) => { try { s.stop() } catch {} })
          player.activeSources = []
          player.eosReceived = true
          resolveAllDone()
          if (activePlayback === streamHandle) activePlayback = null
        },
        pause() {},
        resume() {},
        get playing() { return activePlayback === streamHandle },
        done: this.allDonePromise,
      }
      stopActivePlayback()
      activePlayback = streamHandle
    }

    const src = c.createBufferSource()
    src.buffer = buf
    src.connect(voiceOutput(c))
    src.start(this.nextStart)
    this.nextStart += buf.duration
    this.activeSources.push(src)
    src.onended = () => {
      const idx = this.activeSources.indexOf(src)
      if (idx >= 0) this.activeSources.splice(idx, 1)
      this._checkAllDone()
    }
    return isFirst
  }

  private _checkAllDone(): void {
    if (
      this.activeSources.length === 0 &&
      this.pendingDecodes === 0 &&
      this.eosReceived
    ) {
      this.resolveAllDone?.()
    }
  }

  // Call when the server 'done' event arrives — no more chunks expected.
  // Needed to prevent early resolution in multi-speaker turns where the
  // previous speaker's sources may finish before the done event.
  markEOS(): void {
    this.eosReceived = true
    this._checkAllDone()
  }

  get hasStreamedAudio(): boolean { return this.started }

  // Waits for all in-flight decodes AND all scheduled sources to finish.
  async waitForAllDone(): Promise<void> {
    if (this.pendingDecodes > 0) {
      await new Promise<void>((r) => this.flushWaiters.push(r))
    }
    if (this.allDonePromise) {
      await this.allDonePromise
    }
  }

  // Capture blob of received chunks (for history/replay), clears rawChunks.
  // Does NOT reset playback state — sources may still be playing.
  takeBlob(): Blob | null {
    if (this.rawChunks.length === 0) return null
    const blob = new Blob(this.rawChunks as BlobPart[], { type: 'audio/mpeg' })
    this.rawChunks = []
    return blob
  }

  // Reset scheduling state for the next turn without stopping still-playing
  // sources.  Call only after waitForAllDone() has resolved (guarantees all
  // sources have already finished and been removed from activeSources).
  resetForNextTurn(): void {
    this.started = false
    this.nextStart = 0
    this.eosReceived = false
    this.allDonePromise = undefined
    this.resolveAllDone = undefined
    this.reorderBuf.reset()
    // activeSources is empty at this point (waitForAllDone resolved)
  }

  // Legacy synchronous push — only accumulates bytes; no playback.
  // Retained for call-sites that have not yet migrated to pushAsync().
  push(chunk: ArrayBuffer): void {
    this.rawChunks.push(new Uint8Array(chunk))
  }
}

export interface PlaybackHandle {
  stop: () => void
  pause: () => void
  resume: () => void
  readonly playing: boolean
  readonly done: Promise<void>
}

let activePlayback: PlaybackHandle | null = null

export function getActivePlayback(): PlaybackHandle | null {
  return activePlayback
}

export function stopActivePlayback(): void {
  if (activePlayback) {
    activePlayback.stop()
    activePlayback = null
  }
}

export function setActivePlayback(h: PlaybackHandle | null): void {
  activePlayback = h
}

export async function playBlob(blob: Blob): Promise<PlaybackHandle> {
  const c = ctx()
  if (c.state === 'suspended') {
    try { await c.resume() } catch {}
  }
  const arr = await blob.arrayBuffer()
  const buf = await c.decodeAudioData(arr.slice(0))

  let src: AudioBufferSourceNode | null = null
  let startedAt = 0
  let pausedAt = 0
  let _playing = false
  let _stopped = false
  let resolvePromise: () => void

  const done = new Promise<void>((resolve) => {
    resolvePromise = resolve
  })

  const finish = () => {
    _playing = false
    _stopped = true
    src = null
    if (activePlayback === handle) activePlayback = null
    resolvePromise()
  }

  const startFrom = (offset: number) => {
    src = c.createBufferSource()
    src.buffer = buf
    src.connect(voiceOutput(c))
    src.onended = () => {
      if (!_stopped) finish()
    }
    startedAt = c.currentTime - offset
    _playing = true
    src.start(0, offset)
  }

  const handle: PlaybackHandle = {
    stop: () => {
      if (_stopped) return
      _stopped = true
      try { src?.stop() } catch {}
      finish()
    },
    pause: () => {
      if (!_playing || _stopped) return
      pausedAt = c.currentTime - startedAt
      _playing = false
      try { src?.stop() } catch {}
      src = null
    },
    resume: () => {
      if (_playing || _stopped) return
      if (pausedAt >= buf.duration) { finish(); return }
      startFrom(pausedAt)
    },
    get playing() { return _playing },
    done,
  }

  stopActivePlayback()
  activePlayback = handle
  startFrom(0)
  return handle
}
