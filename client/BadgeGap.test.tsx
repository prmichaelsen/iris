// @vitest-environment jsdom
/* @scry.entry
id: code.iris-badge-gap-test~b2382bd9
kind: code
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:chat", "chat", "topic:testing", "testing"]
summary: >
  Test that a message with a tool badge draws no blank lines and no second translate button when only the server separator follows the badge. Also: empty space under tool badge, unusual padding, double refresh icon.
rationale: >
  The server sends a paragraph separator after every tool call, so this returns easily.
applies: >
  changing TurnSegments, debugging empty space or a second translate icon in an iris bubble
seeded_questions:
  - "Why was there a second regenerate icon under a tool badge?"
  - "iris tool badge padding test"
@scry.entry.end */
/**
 * A message whose tool badge is followed only by whitespace (the server sends
 * "\n\n" after a tool call, and Iris may add nothing) ends at its badge: no
 * blank lines and no second translate button.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, screen } from '@testing-library/react'
import { TurnSegments } from './IrisAppV2'
import { useConversationStore } from './store/conversation'
import type { TurnSegment } from '../shared/iris-types'

afterEach(cleanup)

const text = (t: string): TurnSegment => ({ type: 'text', text: t })
const badge: TurnSegment = { type: 'badge', label: 'Quiz started', status: 'success', icon: 'list-checks' }
const draw = (segments: TurnSegment[]) =>
  render(<TurnSegments segments={segments} role="assistant" lang="deu" messageId="m1" />)
const buttons = () => screen.queryAllByRole('button', { name: 'Translate to English' })

describe('a message with a tool badge', () => {
  it('draws nothing after the badge when only the separator follows it', () => {
    const { container } = draw([text('Klar, machen wir!'), badge, text('\n\n')])
    expect(buttons()).toHaveLength(1)
    expect(container.lastElementChild?.textContent).toBe('Quiz started')
  })

  it('starts the text after a badge without blank lines, and keeps one button per text', () => {
    const { container } = draw([text('Klar!\n\n'), badge, text('\n\nViel Spaß!')])
    expect(buttons()).toHaveLength(2)
    expect(container.textContent).toBe('Klar!Quiz startedViel Spaß!')
  })

  it('keeps the paragraph break inside a reply', () => {
    const { container } = render(<TurnSegments segments={[text('Eins.\n\nZwei.')]} role="user" />)
    expect(container.textContent).toBe('Eins.\n\nZwei.')
  })

  it('holds for the segments the live stream builds', () => {
    const s = () => useConversationStore.getState()
    s().appendDelta('Klar, machen wir!')
    s().addBadgeLoading('Starting quiz', 'list-checks')
    s().resolveBadge('Quiz started', 'success', 'list-checks')
    s().appendDelta('\n\n') // the server's separator between tool rounds
    const { container } = draw(s().liveTurn!.segments)
    expect(buttons()).toHaveLength(1)
    expect(container.lastElementChild?.textContent).toBe('Quiz started')
  })
})
