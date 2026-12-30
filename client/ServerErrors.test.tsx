// @vitest-environment jsdom
/*
 * @scry.entry
 * id: code.iris-server-errors-shown-test~55c6316d
 * kind: code
 * status: active
 * weight: 0.5
 * tags: ["scope:iris", "iris", "topic:errors", "errors", "topic:websocket",
 *        "websocket", "topic:live-webrtc", "live-webrtc"]
 * summary: >
 *   Tests that the Iris page shows the server's {type:'error'} WebSocket
 *   frames and live WebRTC start failures in the error banner, and clears
 *   the banner when the user starts a new turn, and that a mic failure on
 *   the PCM live path shows the mic gate or the banner. Also: No speech
 *   detected, Could not start live mode, silent failure, useWebSocket
 *   onError, go live microphone denied, gum_error, NotAllowedError.
 * rationale: >
 *   Both kinds of failure were dropped silently until 2026-12-30.
 * applies: >
 *   changing useWebSocket message dispatch, changing the iris error banner,
 *   changing enterLive or startTalk
 * seeded_questions:
 *   - "Why does the iris page not show a server error?"
 *   - "iris error banner test live mode start failure"
 *   - "What does iris show when go live cannot get the microphone?"
 * @scry.entry.end
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, renderHook, cleanup, act, fireEvent } from '@testing-library/react'

const startLive = vi.fn()
const webrtc = vi.hoisted(() => ({ on: true }))
const pcmStart = vi.hoisted(() => vi.fn())
vi.mock('./audio', async (original) => ({
  ...(await original<typeof import('./audio')>()),
  LiveRecorder: class { start = pcmStart; stop() {} setMuted() {} },
}))
vi.mock('./live-webrtc', () => ({
  isLiveWebrtcEnabled: () => webrtc.on,
  startLiveWebrtc: (cb: unknown) => startLive(cb),
}))

import IrisAppV2 from './IrisAppV2'
import { useWebSocket } from './hooks/useWebSocket'
import { AI_CONSENT_VERSION } from '../shared/ai-consent'
import { useConversationStore } from './store/conversation'

class FakeSocket {
  static OPEN = 1
  static CLOSING = 2
  static last: FakeSocket
  readyState = 1
  binaryType = ''
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  constructor() { FakeSocket.last = this }
  send() {}
  close() {}
}

const user = {
  id: 'u1', email: 'a@b.test', features: {},
  targetLang: { code: 'de', name: 'Deutsch', english: 'German' },
} as never

const banner = () => document.querySelector('.error')?.textContent ?? null
const serverSends = (msg: Record<string, unknown>) =>
  act(async () => { FakeSocket.last.onmessage!({ data: JSON.stringify(msg) }) })
const goLive = () =>
  act(async () => { fireEvent.click(document.querySelector('footer .live-toggle')!) })

beforeEach(() => {
  webrtc.on = true
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/settings') {
      return { ok: true, status: 200, json: async () => ({ ai_consent_version: AI_CONSENT_VERSION }) }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Element.prototype.scrollTo = () => {}
  vi.stubGlobal('AudioContext', class { state = 'running'; destination = {}; resume = async () => {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks() })

async function renderIdle() {
  render(<IrisAppV2 user={user} signOut={async () => {}} />)
  await act(async () => { useConversationStore.getState().send({ type: 'connected' } as never) })
}

describe('useWebSocket', () => {
  it('passes a server error frame to onError', async () => {
    const onError = vi.fn()
    const queue = { push: vi.fn(), markEOS: vi.fn(), resetForNextTurn: vi.fn() } as never
    renderHook(() => useWebSocket({ url: '/api/voice-v2', queue, activeSpeakerRef: { current: 'Iris' }, onError } as never))
    await serverSends({ type: 'error', message: 'No speech detected' })
    expect(onError).toHaveBeenCalledWith('No speech detected')
  })
})

describe('iris error banner', () => {
  it('shows a server error frame', async () => {
    await renderIdle()
    expect(banner()).toBeNull()
    await serverSends({ type: 'error', message: 'Could not start live mode' })
    expect(banner()).toBe('Could not start live mode')
  })

  it('says so when a live WebRTC call cannot start, and clears on the next try', async () => {
    startLive.mockRejectedValueOnce(new Error('token_failed'))
    await renderIdle()
    await goLive()
    expect(banner()).toBe('Could not start live mode')
    startLive.mockImplementationOnce(async (cb: { onConnect(): void }) => {
      cb.onConnect()
      return { end: async () => {}, setMicMuted() {}, setOutputMuted() {} }
    })
    await goLive()
    expect(banner()).toBeNull()
  })

  it('names credits when the server refuses the call for billing', async () => {
    startLive.mockRejectedValueOnce(new Error('billing_blocked'))
    await renderIdle()
    await goLive()
    expect(banner()).toBe("You've run out of credits. Visit Billing to top up.")
  })

  it('clears an old error when the user presses hold to talk', async () => {
    await renderIdle()
    await serverSends({ type: 'error', message: 'No speech detected' })
    expect(banner()).toBe('No speech detected')
    const talk = document.querySelector('footer .mic') as HTMLElement
    await act(async () => { fireEvent.mouseDown(talk) })
    expect(banner()).toBeNull()
  })
})

describe('go live on the PCM path when the mic fails', () => {
  const fails = (name: string) =>
    pcmStart.mockRejectedValueOnce(Object.assign(new Error('mic'), { name }))

  it('shows the mic gate, with a way out, when the mic is refused', async () => {
    webrtc.on = false
    fails('NotAllowedError')
    await renderIdle()
    await goLive()
    expect(document.querySelector('.mic-gate-error')).toBeTruthy()
    expect(document.querySelector('[data-testid="mic-gate-type-instead"]')).toBeTruthy()
  })

  it('says live mode could not start for any other failure', async () => {
    webrtc.on = false
    fails('NotReadableError')
    await renderIdle()
    await goLive()
    expect(banner()).toBe('Could not start live mode')
    expect(document.querySelector('.mic-gate-error')).toBeNull()
  })
})
