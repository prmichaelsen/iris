// @vitest-environment jsdom
/**
 * Live-call footer: mute mic, mute sound and end call replace the single
 * "end call" button, only while a call is live, and both mutes start off on
 * every new call. Renders the real app with the transports faked.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'

const handle = { end: vi.fn(async () => {}), setMicMuted: vi.fn(), setOutputMuted: vi.fn() }
vi.mock('./live-webrtc', () => ({
  isLiveWebrtcEnabled: () => true,
  startLiveWebrtc: vi.fn(async (cb: { onConnect(): void }) => { cb.onConnect(); return handle }),
}))
vi.mock('./hooks/useWebSocket', () => ({
  useWebSocket: () => ({ send: vi.fn(), sendBinary: vi.fn(), wsRef: { current: null } }),
}))

import IrisAppV2 from './IrisAppV2'
import { AI_CONSENT_VERSION } from '../shared/ai-consent'
import { useConversationStore } from './store/conversation'

const user = {
  id: 'u1', email: 'a@b.test', features: {},
  targetLang: { code: 'de', name: 'Deutsch', english: 'German' },
} as never

const button = (name: string) => screen.queryByRole('button', { name })
const pressed = (name: string) => button(name)!.getAttribute('aria-pressed')

async function goLive() {
  await act(async () => { fireEvent.click(document.querySelector('footer .live-toggle')!) })
}

beforeEach(() => {
  // A3: the consent gate reads /api/settings; this suite tests the call
  // controls, so the account starts with a current acceptance. Every
  // other fetch keeps the old 404 behaviour the suite was written with.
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
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

async function renderIdle() {
  render(<IrisAppV2 user={user} signOut={async () => {}} />)
  await act(async () => { useConversationStore.getState().send({ type: 'connected' } as never) })
}

describe('live-call footer', () => {
  it('shows mute mic, mute sound and end call only during a live call', async () => {
    await renderIdle()
    expect(button('Mute microphone')).toBeNull()
    expect(button('Mute sound')).toBeNull()
    expect(button('End call')).toBeNull()
    await goLive()
    expect(pressed('Mute microphone')).toBe('false')
    expect(pressed('Mute sound')).toBe('false')
    expect(button('End call')).toBeTruthy()
    expect(document.querySelector('footer .live-toggle')).toBeNull()
  })

  it('toggles each mute, saying its state in text and icon', async () => {
    await renderIdle()
    await goLive()
    fireEvent.click(button('Mute microphone')!)
    expect(handle.setMicMuted).toHaveBeenLastCalledWith(true)
    expect(pressed('Mute microphone')).toBe('true')
    expect(button('Mute microphone')!.textContent).toContain('mic off')
    fireEvent.click(button('Mute sound')!)
    expect(handle.setOutputMuted).toHaveBeenLastCalledWith(true)
    expect(pressed('Mute sound')).toBe('true')
    expect(button('Mute sound')!.textContent).toContain('sound off')
    expect(handle.end).not.toHaveBeenCalled()
    fireEvent.click(button('Mute microphone')!)
    expect(handle.setMicMuted).toHaveBeenLastCalledWith(false)
    expect(pressed('Mute sound')).toBe('true')
  })

  it('ends the call, and the next call starts unmuted', async () => {
    await renderIdle()
    await goLive()
    fireEvent.click(button('Mute microphone')!)
    fireEvent.click(button('Mute sound')!)
    await act(async () => { fireEvent.click(button('End call')!) })
    expect(handle.end).toHaveBeenCalledTimes(1)
    expect(button('End call')).toBeNull()
    await goLive()
    expect(pressed('Mute microphone')).toBe('false')
    expect(pressed('Mute sound')).toBe('false')
  })
})
