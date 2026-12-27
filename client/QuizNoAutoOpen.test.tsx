// @vitest-environment jsdom
/* @scry.entry
id: code.iris-quiz-no-auto-open-test~6f3026e1
kind: code
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:quiz", "quiz", "topic:testing", "testing"]
summary: >
  Test that a generated quiz and a conjugation drill from the server draw their cards and stay closed until Start quiz or Start drill is tapped; renders IrisAppV2 with a fake WebSocket. Also: conjugation drill opens by itself, drill card. Also: quiz opens by itself, auto-open, Start quiz, live call quiz.
rationale: >
  A quiz that opens itself also ends a live call.
applies: >
  changing how a quiz opens in iris, writing a test that renders IrisAppV2 with server messages
seeded_questions:
  - "Why must a quiz not open by itself?"
  - "render IrisAppV2 test fake websocket"
@scry.entry.end */
/**
 * A quiz or conjugation drill opens only when the learner taps Start on its
 * card. One arriving from the server (on a voice call or in typed chat, both send the
 * same `widget` message) draws the card and nothing else.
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

const quiz = {
  type: 'generated-quiz',
  widget_id: 'quiz_no_auto_open',
  title: 'Bakery',
  cefr_level: 'A2',
  items: [{ item_id: 'i1', kind: 'gender-pick', noun: 'Brezel', correct_article: 'die', target_lemma: 'Brezel' }],
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const user = { id: 'u1', email: 'a@b.c', features: {}, targetLang: { code: 'deu' } } as unknown as
  React.ComponentProps<typeof IrisAppV2>['user']

describe('a quiz from the server', () => {
  it('draws its card, stays closed, and opens on Start quiz', async () => {
    render(<IrisAppV2 user={user} signOut={async () => {}} />)
    await act(async () => {
      socket.onopen?.()
      socket.emit({ type: 'server_connected' })
      socket.emit({ type: 'widget', widget: quiz })
    })

    const start = screen.getByRole('button', { name: 'Start quiz: Bakery' })
    expect(document.querySelector('.quiz-overlay')).toBeNull()

    await act(async () => { fireEvent.click(start) })
    expect(document.querySelector('.quiz-overlay')).not.toBeNull()
  })
})

const drill = {
  type: 'conjugation',
  widget_id: 'drill_no_auto_open',
  verbs: [{
    verb_id: 'v1', infinitive: 'fahren', english: 'to drive', tense: 'Present tense',
    forms: { ich: 'fahre', du: 'fährst', 'er/sie/es': 'fährt', wir: 'fahren', ihr: 'fahrt', 'sie/Sie': 'fahren' },
  }],
}

describe('a conjugation drill from the server', () => {
  it('draws its card, stays closed, opens on Start drill and keeps the card after closing', async () => {
    render(<IrisAppV2 user={user} signOut={async () => {}} />)
    await act(async () => {
      socket.onopen?.()
      socket.emit({ type: 'server_connected' })
      socket.emit({ type: 'widget', widget: drill })
    })

    const start = screen.getByRole('button', { name: 'Start drill: fahren' })
    expect(document.querySelector('.quiz-overlay')).toBeNull()

    await act(async () => { fireEvent.click(start) })
    expect(document.querySelector('.quiz-overlay')).not.toBeNull()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close conjugation drill' })) })
    expect(document.querySelector('.quiz-overlay')).toBeNull()
    expect(screen.getByRole('button', { name: 'Start drill: fahren' })).toBeTruthy()
  })
})
