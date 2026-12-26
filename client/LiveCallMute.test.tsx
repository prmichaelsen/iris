// @vitest-environment jsdom
/**
 * Live-call mutes: what "mute mic" and "mute sound" do underneath, on both
 * live transports (PCM over the Iris WebSocket, which also feeds Gemini Live,
 * and ElevenLabs WebRTC).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

const conv = {
  getId: () => 'conv_1',
  endSession: vi.fn(async () => {}),
  setMicMuted: vi.fn(),
  setVolume: vi.fn(),
}
let sessionOptions: { onModeChange(m: { mode: string }): void }
vi.mock('@elevenlabs/client', () => ({
  Conversation: { startSession: vi.fn(async (o) => { sessionOptions = o; return conv }) },
}))

class FakeNode { connect = vi.fn(); disconnect = vi.fn() }
const gains: Array<FakeNode & { gain: { value: number } }> = []
const sources: FakeNode[] = []
let worklet: { port: { onmessage: ((e: { data: ArrayBuffer }) => void) | null } }
const destination = {}
class FakeAudioContext {
  state = 'running'
  currentTime = 0
  destination = destination
  audioWorklet = { addModule: async () => {} }
  resume = async () => {}
  createGain() { const g = Object.assign(new FakeNode(), { gain: { value: 1 } }); gains.push(g); return g }
  createBufferSource() { const s = Object.assign(new FakeNode(), { start: vi.fn(), stop: vi.fn() }); sources.push(s); return s }
  createMediaStreamSource() { return new FakeNode() }
  decodeAudioData = async () => ({ duration: 1 })
}
vi.stubGlobal('AudioContext', FakeAudioContext)
vi.stubGlobal('AudioWorkletNode', class extends FakeNode {
  port = { onmessage: null }
  constructor() { super(); worklet = this as never }
})

import { LiveRecorder, StreamingPlayer } from './audio'
import { setVoiceMuted, voiceElement } from './voice-output'
import { startLiveWebrtc } from './live-webrtc'

afterEach(() => { setVoiceMuted(false); document.body.innerHTML = '' })

describe('mute mic on the PCM live path', () => {
  it('sends no learner audio while muted and resumes on unmute', async () => {
    const track = { enabled: true, addEventListener: vi.fn(), stop: vi.fn() }
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] }
    const sent: number[][] = []
    const lr = new LiveRecorder()
    await lr.start((c) => sent.push([...new Int16Array(c)]), stream as never)
    const speak = () => worklet.port.onmessage!({ data: new Int16Array([5, -7]).buffer })
    speak()
    lr.setMuted(true)
    expect(track.enabled).toBe(false)
    speak()
    lr.setMuted(false)
    expect(track.enabled).toBe(true)
    speak()
    expect(sent).toEqual([[5, -7], [0, 0], [5, -7]])
  })
})

describe('mute sound on the PCM live path', () => {
  it('turns Iris down to zero while her audio keeps playing through', async () => {
    const player = new StreamingPlayer()
    await player.pushAsync(new ArrayBuffer(4))
    const out = gains.at(-1)!
    expect(sources.at(-1)!.connect).toHaveBeenCalledWith(out)
    expect(out.connect).toHaveBeenCalledWith(destination)
    setVoiceMuted(true)
    expect(out.gain.value).toBe(0)
    setVoiceMuted(false)
    expect(out.gain.value).toBe(1)
  })

  it('also mutes voice clips played through audio elements', () => {
    const before = voiceElement('data:audio/mp3;base64,AA==')
    setVoiceMuted(true)
    const during = voiceElement('data:audio/mp3;base64,AA==')
    expect([before.muted, during.muted]).toEqual([true, true])
    setVoiceMuted(false)
    expect([before.muted, during.muted]).toEqual([false, false])
  })
})

describe('mutes on the WebRTC path', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ conversation_token: 't', session_token: 's' }) })))
  })
  const start = () => startLiveWebrtc({ onConnect: () => {}, onEnd: () => {} })

  it('mutes the published mic track through the SDK', async () => {
    const h = await start()
    h.setMicMuted(true)
    expect(conv.setMicMuted).toHaveBeenLastCalledWith(true)
    h.setMicMuted(false)
    expect(conv.setMicMuted).toHaveBeenLastCalledWith(false)
  })

  it("silences the SDK's audio elements, including ones added later (iOS ignores volume)", async () => {
    const first = document.body.appendChild(document.createElement('audio'))
    const h = await start()
    h.setOutputMuted(true)
    expect(conv.setVolume).toHaveBeenLastCalledWith({ volume: 0 })
    expect(first.muted).toBe(true)
    const later = document.body.appendChild(document.createElement('audio'))
    await Promise.resolve()
    expect(later.muted).toBe(true)
    later.muted = false // LiveKit re-attaching a restarted track
    sessionOptions.onModeChange({ mode: 'speaking' })
    expect(later.muted).toBe(true)
    h.setOutputMuted(false)
    expect(conv.setVolume).toHaveBeenLastCalledWith({ volume: 1 })
    expect([first.muted, later.muted]).toEqual([false, false])
  })
})
