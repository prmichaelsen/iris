// @vitest-environment jsdom
/**
 * iris-live-webrtc Q5: the "Call ended" notice (Quest complete style) and
 * the Live call row in Billing show the same numbers from live_calls.
 *   - renders for a settled call, with the quest notice classes
 *   - polls while the call is still being settled
 *   - survives a reload (stored with the quest notices, anchored to a turn)
 *   - Billing > Recent activity shows the same call and billed times
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import { CallEndedNotice } from './CallEndedNotice'
import { buildEstimate, setCallEstimate } from './live-call-estimate'
import BillingPage from './BillingPage'
import { interleaveQuestNotices, loadQuestNotices, saveQuestNotices, type QuestNotice } from './quest-notices'

const SETTLED = {
  settled: true, call_seconds: 291, voice_min: 2.85, silence_min: 2, iris_speaking_s: 83,
  call_credits: 59, replies: 8, reply_credits: 84, total_credits: 143,
}
const NOTICE_TEXT = 'Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits'

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('CallEndedNotice', () => {
  it('renders a settled call in the Quest complete style', async () => {
    const fetchMock = vi.fn(() => jsonResponse(SETTLED))
    vi.stubGlobal('fetch', fetchMock)
    render(<CallEndedNotice callId="call1" />)
    const el = await screen.findByText(NOTICE_TEXT)
    expect(el.className).toBe('quest-notice-inline quest-notice-inline-complete')
    expect(el.querySelector('svg')).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith('/api/live-webrtc/call?id=call1', expect.anything())
  })

  it('shows estimates at hang-up with no "adding up" text, then the settled values in place', async () => {
    vi.useFakeTimers()
    let settled = false
    vi.stubGlobal('fetch', vi.fn(() => jsonResponse(settled ? SETTLED : { settled: false, wall_seconds: 291, replies: 8, reply_credits: 84 })))
    // 291 s call, 2.0 min of it quiet; replies cost 84 credits.
    setCallEstimate('call1', buildEstimate(291, 120, 84))
    render(<CallEndedNotice callId="call1" />)
    // First paint, before any fetch resolves: numbers already there.
    expect(screen.getByTestId('call-ended-notice').textContent).toBe(
      'Call ended · 4:51 call · 2:51 speaking and listening (billed) · 143 credits')
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByTestId('call-ended-notice').textContent).not.toMatch(/adding up|estimat/i)
    expect(screen.getByTestId('call-ended-notice').dataset.settled).toBe('false')
    // ElevenLabs settles with different numbers: they replace the estimate.
    settled = true
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })
    expect(screen.getByTestId('call-ended-notice').textContent).toBe(NOTICE_TEXT.replace('2:51', '2:51'))
    expect(screen.getByTestId('call-ended-notice').dataset.settled).toBe('true')
  })

  it('replaces an off estimate with the settled numbers', async () => {
    vi.useFakeTimers()
    let settled = false
    vi.stubGlobal('fetch', vi.fn(() => jsonResponse(settled ? SETTLED : { settled: false, wall_seconds: 291, replies: 8, reply_credits: 84 })))
    setCallEstimate('call2', buildEstimate(285, 0, 80)) // all talking: 4:45, 5:00+ credits
    render(<CallEndedNotice callId="call2" />)
    const before = screen.getByTestId('call-ended-notice').textContent
    expect(before).toMatch(/^Call ended · 4:45 call · 4:45 speaking and listening \(billed\) · /)
    settled = true
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })
    expect(screen.getByTestId('call-ended-notice').textContent).toBe(NOTICE_TEXT)
  })

  it('after a reload with no client estimate, builds one from the server wall time', async () => {
    vi.stubGlobal('fetch', vi.fn(() => jsonResponse({ settled: false, wall_seconds: 120, replies: 2, reply_credits: 30 })))
    render(<CallEndedNotice callId="reloaded" />)
    expect(await screen.findByText('Call ended · 2:00 call · 2:00 speaking and listening (billed) · 70 credits')).toBeTruthy()
  })

  it('keeps the estimate, with no error text, when the call never settles', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn(() => jsonResponse({ settled: false, wall_seconds: 60, replies: 0, reply_credits: 0 })))
    setCallEstimate('stuck', buildEstimate(60, 0, 0))
    render(<CallEndedNotice callId="stuck" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000) })
    expect(screen.getByTestId('call-ended-notice').textContent).toBe(
      'Call ended · 1:00 call · 1:00 speaking and listening (billed) · 20 credits')
    expect(warn).toHaveBeenCalled()
  })

  it('survives a reload: stored, restored and placed after its turn', () => {
    const notice: QuestNotice = {
      key: 'call-ended-call1', noticeType: 'call-ended', text: '', callId: 'call1', afterTurnId: 't2',
    }
    saveQuestNotices('u1', [notice])
    const restored = loadQuestNotices('u1')
    expect(restored).toEqual([{ ...notice, restored: true }])
    const turns = [{ id: 't1' }, { id: 't2' }, { id: 't3' }]
    const order = interleaveQuestNotices(turns, restored).map((e) =>
      e.kind === 'turn' ? e.turn.id : `${e.notice.noticeType}:${e.notice.callId}`)
    expect(order).toEqual(['t1', 't2', 'call-ended:call1', 't3'])
  })
})

describe('call-ended notice anchor across reload', () => {
  it('falls back to the server message id when the live turn id is gone', () => {
    // Live: anchored to the learner's turn (client id). Reload: history
    // has D1 ids, so the server's last_message_id places it.
    const notice: QuestNotice = {
      key: 'call-ended-call1', noticeType: 'call-ended', text: '', callId: 'call1',
      afterTurnId: 'client-rand-id', afterMessageId: 'm3',
    }
    saveQuestNotices('u1', [notice])
    const restored = loadQuestNotices('u1')
    const turns = [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }, { id: 'm4' }]
    const order = interleaveQuestNotices(turns, restored).map((e) =>
      e.kind === 'turn' ? e.turn.id : 'notice')
    expect(order).toEqual(['m1', 'm2', 'm3', 'notice', 'm4'])
  })

  it('is hidden when neither anchor is in the chat (cleared chat)', () => {
    saveQuestNotices('u1', [{
      key: 'k', noticeType: 'call-ended', text: '', callId: 'c', afterTurnId: 'gone', afterMessageId: 'gone2',
    }])
    expect(interleaveQuestNotices([{ id: 'n1' }], loadQuestNotices('u1')).map((e) => e.kind)).toEqual(['turn'])
  })

  it('reports the anchor from the summary', async () => {
    vi.stubGlobal('fetch', vi.fn(() => jsonResponse({ ...SETTLED, last_message_id: 'm3' })))
    const onAnchor = vi.fn()
    render(<CallEndedNotice callId="call1" onAnchor={onAnchor} />)
    await screen.findByText(NOTICE_TEXT)
    expect(onAnchor).toHaveBeenCalledWith('m3')
  })
})

describe('Billing live call row', () => {
  it('shows the same call and billed times as the notice', async () => {
    const now = Math.floor(Date.now() / 1000)
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.startsWith('/api/billing')) {
        return jsonResponse({
          balance: 9107, approx_label: '', pack_labels: {},
          stats: { credits_per_exchange: 10, seconds_per_exchange: 10, sample_size: 0, is_fallback: true,
            minutes_per_1000_credits: 30, session_sample_size: 0, real_conversation_ratio: 1 },
          month_usage: { tts_credits: 0, claude_credits: 0, stt_credits: 0, total_credits: 0 },
          activity_counts: { all: 2, use: 2, top: 0 },
          activity: [
            { id: 'livecall_conv_abc12345', type: 'debit', credits: -59, source: 'live_call',
              conversation_id: null, created_at: now,
              call: { call_seconds: 291, voice_min: 2.85, silence_min: 2, iris_speaking_s: 83, replies: 8, reply_credits: 84 } },
            { id: 'turn_1', type: 'debit', credits: -12, source: 'claude', conversation_id: null, created_at: now - 60 },
          ],
          next_cursor: null, has_more: false,
        })
      }
      return jsonResponse({})
    }))
    render(<BillingPage onClose={() => {}} liveCalls />)
    const dayRow = await waitFor(() => {
      const b = document.querySelector('.billing-day-row') as HTMLButtonElement | null
      if (!b) throw new Error('no day row yet')
      return b
    })
    fireEvent.click(dayRow)
    expect(screen.getByText('Live call')).toBeTruthy()
    const line = screen.getByTestId('live-call-breakdown').textContent ?? ''
    expect(line).toBe('4:51 call · 2:51 speaking and listening (billed) · 2:00 quiet at 1/20 rate')
    expect(NOTICE_TEXT).toContain('4:51 call · 2:51 speaking and listening (billed)')
    expect(line.startsWith('4:51 call · 2:51 speaking and listening (billed)')).toBe(true)
    // Only the live call row carries a breakdown.
    expect(screen.getAllByTestId('live-call-breakdown')).toHaveLength(1)
  })
})
