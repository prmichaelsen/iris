// @vitest-environment jsdom
/* @scry.entry
id: code.iris-ai-consent-client-test~df3113c4
kind: code
status: active
weight: 0.7
tags: ["topic:iris", "iris", "topic:consent", "consent", "topic:testing", "testing", "topic:apple", "apple"]
summary: >
  The A3 done-when test: with no accepted AI data-sharing disclosure, go live, hold-to-talk and typed send open the consent screen and send no audio, no live_start and no text_input; Accept POSTs the decision and then starts the call; Decline keeps audio off and offers review; a current acceptance skips the screen. Also: Apple 5.1.2(i), no audio before consent, ai-consent-screen.
rationale: >
  Apple 5.1.2(i) requires explicit permission before voice or text reaches a third-party AI; this test proves the client sends nothing before acceptance.
applies: >
  changing the iris consent gate, changing enterLive or startTalk or sendTypedTurn, reviewing Apple 5.1.2(i) compliance
seeded_questions:
  - "Does iris send audio before AI consent?"
  - "test no audio before acceptance iris"
  - "ai consent screen test"
@scry.entry.end */
/**
 * A3 (Apple 5.1.2(i)): no voice or typed text leaves the page before the
 * learner accepts the AI data-sharing disclosure. Renders IrisAppV2 with
 * a fake WebSocket (pattern from QuizNoAutoOpen.test.tsx) and a mocked
 * recorder so the post-accept path runs without AudioWorklet in jsdom.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react'
import type React from 'react'

vi.mock('react-virtuoso', async () => {
  const React = await import('react')
  return {
    Virtuoso: React.forwardRef(function V(
      { data = [], itemContent }: { data?: unknown[]; itemContent: (i: number, d: unknown) => React.ReactNode },
      _ref: unknown,
    ) {
      return <div>{data.map((d, i) => <div key={i}>{itemContent(i, d)}</div>)}</div>
    }),
  }
})

// The real audio module needs AudioWorklet/AudioContext, absent in jsdom.
// Keep everything else real; replace the recorders and the unlock call.
vi.mock('./audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./audio')>()
  return {
    ...actual,
    unlockAudioPlayback: vi.fn(),
    Recorder: class {
      start = vi.fn(async () => {})
      stop = vi.fn(async () => null)
      getStream = () => null
    },
    LiveRecorder: class {
      start = vi.fn(async (cb?: (chunk: ArrayBuffer) => void) => {
        cb?.(new ArrayBuffer(1600))
      })
      stop = vi.fn()
    },
  }
})

import IrisAppV2 from './IrisAppV2'
import { AI_CONSENT_VERSION } from '../shared/ai-consent'

let socket: FakeSocket
class FakeSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = 1
  binaryType = 'blob'
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  send = vi.fn()
  close = vi.fn()
  addEventListener = vi.fn()
  removeEventListener = vi.fn()
  constructor() { socket = this }
  emit(msg: Record<string, unknown>) { this.onmessage?.({ data: JSON.stringify(msg) }) }
}

let settings: { text_only_mode: boolean; ai_consent_version: number }
let consentPosts: Array<{ decision: string; version: number }>
let gum: ReturnType<typeof vi.fn>

const sentTypes = (): string[] =>
  socket.send.mock.calls
    .map((call: unknown[]) => {
      const d = call[0]
      if (typeof d === 'string') {
        try { return (JSON.parse(d) as { type?: string }).type ?? '' } catch { return '' }
      }
      return 'binary'
    })
    .filter(Boolean)

beforeEach(() => {
  settings = { text_only_mode: false, ai_consent_version: 0 }
  consentPosts = []
  localStorage.clear()
  gum = vi.fn(async () => ({ getTracks: () => [{ stop: vi.fn() }] }))
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    if (url === '/api/settings') return Response.json(settings)
    if (url === '/api/consent/ai') {
      consentPosts.push(JSON.parse(init?.body ?? '{}') as { decision: string; version: number })
      return Response.json({ ok: true })
    }
    return Response.json({})
  }))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true })
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const user = { id: 'u1', email: 'a@b.c', features: {}, targetLang: { code: 'deu' } } as unknown as
  React.ComponentProps<typeof IrisAppV2>['user']

async function boot() {
  render(<IrisAppV2 user={user} signOut={async () => {}} />)
  await act(async () => {
    socket.onopen?.()
    socket.emit({ type: 'server_connected' })
  })
}

describe('A3: no audio or text before AI data-sharing consent', () => {
  it('go live and hold-to-talk open the disclosure and send nothing', async () => {
    await boot()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'go live' })) })
    expect(screen.getByTestId('ai-consent-screen')).toBeTruthy()
    expect(screen.getByText('Before you talk or type')).toBeTruthy()
    for (const name of ['ElevenLabs', 'Anthropic', 'Google', 'Microsoft Azure']) {
      expect(screen.getByText(name)).toBeTruthy()
    }
    await act(async () => { fireEvent.mouseDown(screen.getByTestId('v2-talk-button')) })
    expect(gum).not.toHaveBeenCalled()
    expect(sentTypes()).not.toContain('live_start')
    expect(sentTypes()).not.toContain('binary')
    expect(sentTypes()).not.toContain('ptt_caption_start')
  })

  it('a typed message is held before acceptance', async () => {
    settings.text_only_mode = true
    await boot()
    fireEvent.change(screen.getByTestId('text-composer-input'), { target: { value: 'Hallo' } })
    await act(async () => { fireEvent.click(screen.getByTestId('text-composer-send')) })
    expect(screen.getByTestId('ai-consent-screen')).toBeTruthy()
    expect(sentTypes()).not.toContain('text_input')
  })

  it('Accept stores the decision, then starts the call', async () => {
    await boot()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'go live' })) })
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-accept')) })
    expect(consentPosts).toContainEqual({ decision: 'accept', version: AI_CONSENT_VERSION })
    expect(screen.queryByTestId('ai-consent-screen')).toBeNull()
    expect(sentTypes()).toContain('live_start')
    expect(sentTypes()).toContain('ai_consent')
  })

  it('Decline keeps audio off and offers a way back', async () => {
    await boot()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'go live' })) })
    await act(async () => { fireEvent.click(screen.getByTestId('ai-consent-decline')) })
    expect(screen.queryByTestId('ai-consent-screen')).toBeNull()
    expect(gum).not.toHaveBeenCalled()
    expect(sentTypes()).not.toContain('live_start')
    expect(sentTypes()).not.toContain('binary')
    const review = screen.getByTestId('ai-consent-review')
    await act(async () => { fireEvent.click(review) })
    expect(screen.getByTestId('ai-consent-screen')).toBeTruthy()
  })

  it('a current acceptance skips the screen', async () => {
    settings.ai_consent_version = AI_CONSENT_VERSION
    await boot()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'go live' })) })
    expect(screen.queryByTestId('ai-consent-screen')).toBeNull()
    expect(sentTypes()).toContain('live_start')
  })
})
