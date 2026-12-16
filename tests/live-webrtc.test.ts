/**
 * Tests for worker/live-webrtc.ts (iris-live-webrtc spike,
 * design.iris-live-webrtc~dd89c0cf).
 *
 * Coverage:
 *  - session token round-trips; forged, tampered and expired tokens fail
 *  - Bearer compare is exact
 *  - last user utterance is taken from OpenAI messages (string + parts)
 *  - SSE stream emits chat.completion.chunk deltas, stop and [DONE]
 *  - custom-LLM endpoint rejects a missing/wrong Bearer and a bad session
 *  - custom-LLM path is CSRF-exempt (server-to-server, no Origin)
 */

import { describe, it, expect } from 'vitest'
import {
  signSessionToken, verifySessionToken, safeEqual, lastUserText,
  openAiSseStream, handleLiveWebrtcLLM, LIVE_WEBRTC_LLM_PATH,
} from '../worker/live-webrtc'
import { checkCsrfOrigin } from '../worker/csrf'
import type { Env } from '../worker/tools/shared'

const SECRET = 'test-secret-0123456789'

describe('session token', () => {
  it('round-trips the user id', async () => {
    const t = await signSessionToken(SECRET, 'user-1')
    expect(await verifySessionToken(SECRET, t)).toBe('user-1')
  })
  it('rejects a token signed with another secret', async () => {
    const t = await signSessionToken('other-secret', 'user-1')
    expect(await verifySessionToken(SECRET, t)).toBeNull()
  })
  it('rejects a tampered payload', async () => {
    const t = await signSessionToken(SECRET, 'user-1')
    const [, sig] = t.split('.')
    const forged = btoa(JSON.stringify({ u: 'user-2', e: 9_999_999_999 }))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    expect(await verifySessionToken(SECRET, `${forged}.${sig}`)).toBeNull()
  })
  it('rejects an expired token', async () => {
    const t = await signSessionToken(SECRET, 'user-1', 1_000)
    expect(await verifySessionToken(SECRET, t, 1_000 + 3 * 60 * 60)).toBeNull()
  })
  it('rejects junk', async () => {
    expect(await verifySessionToken(SECRET, undefined)).toBeNull()
    expect(await verifySessionToken(SECRET, 'abc')).toBeNull()
    expect(await verifySessionToken(SECRET, 'a.b.c')).toBeNull()
  })
})

describe('safeEqual', () => {
  it('compares exactly', () => {
    expect(safeEqual('Bearer x', 'Bearer x')).toBe(true)
    expect(safeEqual('Bearer x', 'Bearer y')).toBe(false)
    expect(safeEqual('Bearer x', 'Bearer xx')).toBe(false)
  })
})

describe('lastUserText', () => {
  it('takes the last user message', () => {
    expect(lastUserText([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'Hallo' },
      { role: 'assistant', content: 'Hi' },
      { role: 'user', content: '  Wie geht es dir?  ' },
    ])).toBe('Wie geht es dir?')
  })
  it('joins content parts', () => {
    expect(lastUserText([{ role: 'user', content: [{ type: 'text', text: 'Guten ' }, { type: 'text', text: 'Tag' }] }]))
      .toBe('Guten Tag')
  })
  it('returns empty for no user message', () => {
    expect(lastUserText([{ role: 'system', content: 'x' }])).toBe('')
    expect(lastUserText(null)).toBe('')
  })
})

describe('openAiSseStream', () => {
  it('emits deltas, stop and [DONE]', async () => {
    const sse = openAiSseStream('iris')
    const read = new Response(sse.readable).text()
    sse.write('Hallo ')
    sse.write('Welt')
    sse.close()
    sse.write('ignored')
    const text = await read
    const events = text.split('\n\n').filter(Boolean).map((e) => e.replace(/^data: /, ''))
    expect(events[events.length - 1]).toBe('[DONE]')
    const chunks = events.slice(0, -1).map((e) => JSON.parse(e))
    expect(chunks[0].object).toBe('chat.completion.chunk')
    expect(chunks[0].choices[0].delta).toEqual({ role: 'assistant', content: 'Hallo ' })
    expect(chunks[1].choices[0].delta).toEqual({ content: 'Welt' })
    expect(chunks[2].choices[0].finish_reason).toBe('stop')
    expect(chunks).toHaveLength(3)
  })
})

describe('handleLiveWebrtcLLM auth', () => {
  const env = { IRIS_LIVE_LLM_SECRET: SECRET } as unknown as Env
  const post = (auth: string | null, body: unknown): Request => new Request(
    `https://askiris.chat${LIVE_WEBRTC_LLM_PATH}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify(body),
    },
  )
  it('401 without the Bearer secret', async () => {
    expect((await handleLiveWebrtcLLM(post(null, {}), env, 'b')).status).toBe(401)
    expect((await handleLiveWebrtcLLM(post('Bearer nope', {}), env, 'b')).status).toBe(401)
  })
  it('401 with a bad session token', async () => {
    const r = await handleLiveWebrtcLLM(post(`Bearer ${SECRET}`, {
      messages: [{ role: 'user', content: 'hi' }],
      elevenlabs_extra_body: { iris_session: 'forged.token' },
    }), env, 'b')
    expect(r.status).toBe(401)
  })
  it('empty user text ends the stream without a turn', async () => {
    const tok = await signSessionToken(SECRET, 'user-1')
    const r = await handleLiveWebrtcLLM(post(`Bearer ${SECRET}`, {
      messages: [{ role: 'system', content: 'x' }],
      elevenlabs_extra_body: { iris_session: tok },
    }), env, 'b')
    expect(r.status).toBe(200)
    expect(await r.text()).toContain('data: [DONE]')
  })
  it('503 when not configured', async () => {
    const r = await handleLiveWebrtcLLM(post(`Bearer ${SECRET}`, {}), {} as Env, 'b')
    expect(r.status).toBe(503)
  })
})

describe('CSRF exemption', () => {
  it('exempts the custom-LLM POST (no Origin)', () => {
    const req = new Request(`https://askiris.chat${LIVE_WEBRTC_LLM_PATH}`, { method: 'POST' })
    expect(checkCsrfOrigin(req, LIVE_WEBRTC_LLM_PATH)).toBeNull()
  })
  it('still checks the session GET path normally', () => {
    const req = new Request('https://askiris.chat/api/live-webrtc/session', { method: 'GET' })
    expect(checkCsrfOrigin(req, '/api/live-webrtc/session')).toBeNull()
  })
})
