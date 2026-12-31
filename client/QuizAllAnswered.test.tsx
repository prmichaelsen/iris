// @vitest-environment jsdom
/* @scry.entry
id: code.iris-quiz-all-answered-test~c5e98a47
kind: code
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:quiz", "quiz", "topic:testing", "testing"]
summary: >
  Test for a generated quiz whose every question was answered but whose finish never reached the server: the card must not read "6/5 questions", and the app finishes the quiz quietly so it shows the score. Renders IrisAppV2 with a fake WebSocket. Also: 6/5 questions, question count above total, lost widget_finish, resume, current_item, quiet finish.
rationale: >
  The server resumes such a quiz with current_item equal to the item count, and the card added one to it.
applies: >
  changing how iris resumes a quiz after a reload, changing the quiz card's meta line
seeded_questions:
  - "Why did the quiz card read 6/5 questions?"
  - "quiz resume all answered widget_finish quiet"
@scry.entry.end */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import type React from 'react'
import { readFileSync } from 'fs'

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

import IrisAppV2 from './IrisAppV2'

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

const WIDGET_ID = 'quiz_all_answered'
const quiz = {
  type: 'generated-quiz',
  widget_id: WIDGET_ID,
  title: 'Arizona and Home',
  cefr_level: 'A2',
  items: [1, 2, 3, 4, 5].map((n) => ({
    item_id: `i${n}`, kind: 'gender-pick', noun: `Haus${n}`, correct_article: 'das',
  })),
}

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const user = { id: 'u1', email: 'a@b.c', features: {}, targetLang: { code: 'deu' } } as unknown as
  React.ComponentProps<typeof IrisAppV2>['user']

/** A fresh page load: history, then the server's in-progress quiz with `answered` items. */
async function loadWithAnswered(answered: number) {
  render(<IrisAppV2 user={user} signOut={async () => {}} />)
  await act(async () => {
    socket.onopen?.()
    socket.emit({ type: 'server_connected' })
    socket.emit({
      type: 'history',
      turns: [{
        role: 'assistant',
        messageId: 'm1',
        content_blocks: [{ type: 'widget', widget_id: WIDGET_ID, status: 'active', payload: quiz }],
      }],
    })
    socket.emit({
      type: 'widget_sessions',
      sessions: [{
        widget_id: WIDGET_ID,
        session_type: 'generated-quiz',
        current_item: answered,
        message_id: 'm1',
        widget_payload: quiz,
        answers: Array.from({ length: answered }, (_, i) => ({
          item_index: i, answer: { selected_article: 'das' }, is_correct: i < 3,
        })),
      }],
    })
  })
}

function sentFinishes(): Array<Record<string, unknown>> {
  return socket.send.mock.calls
    .filter(([d]) => typeof d === 'string')
    .map(([d]) => JSON.parse(d as string) as Record<string, unknown>)
    .filter((m) => m.type === 'widget_finish')
}

describe('a resumed quiz with every question answered', () => {
  it('never counts past the total, and is finished quietly so it shows the score', async () => {
    await loadWithAnswered(5)

    expect(screen.queryByText(/6\/5/)).toBeNull()
    expect(screen.getByText(/5\/5 questions · A2/)).toBeTruthy()
    expect(sentFinishes()).toEqual([{ type: 'widget_finish', widget_id: WIDGET_ID, quiet: true }])

    await act(async () => {
      socket.emit({ type: 'widget_result', widget_id: WIDGET_ID, score: 3, total: 5, items: [] })
    })
    expect(screen.getByText(/3\/5 correct · A2/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Review quiz: Arizona and Home' })).toBeTruthy()
  })

  it('leaves a partly answered quiz open', async () => {
    await loadWithAnswered(2)

    expect(screen.getByText(/3\/5 questions · A2/)).toBeTruthy()
    expect(sentFinishes()).toEqual([])
  })
})

describe('the quiet finish on the server', () => {
  it('stores and sends the result, then returns before Iris speaks', () => {
    const src = readFileSync('worker/durable-objects/IrisConversationDO.ts', 'utf8')
    const body = src.slice(src.indexOf('private async handleWidgetFinish('), src.indexOf('private async handleRaceFinish('))
    const quiet = body.indexOf('if (msg.quiet === true) return')
    expect(quiet).toBeGreaterThan(body.indexOf('this.broadcastRaw(widgetResult)'))
    expect(quiet).toBeGreaterThan(body.indexOf('storeQuizAttempt('))
    expect(quiet).toBeLessThan(body.indexOf('await this.runTurn('))
  })
})
