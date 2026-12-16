// @vitest-environment jsdom
/**
 * Cut-off dash (weblab iris-live-webrtc): a reply the learner cut off
 * shows a solid em dash right after the last spoken word. Mock:
 * agent/design/mocks/iris-cutoff-marker/em-dash.html.
 *
 * @scry.bind code.iris-cut-dash~d5e0d400 design.iris-cutoff-em-dash-mock~e3b6ff0d
 */
import { describe, it, expect, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { TurnSegments } from './IrisAppV2'
import { applyCutDash } from './CutDash'
import { cutDashParts } from '../shared/live-cutoff'
import { useConversationStore } from './store/conversation'
import type { TurnRecord, TurnSegment } from '../shared/iris-types'

afterEach(cleanup)

const DASH = '—'
const text = (t: string): TurnSegment => ({ type: 'text', text: t })

/** Visible text: what a sighted reader sees (screen-reader-only spans removed). */
function visible(el: HTMLElement): string {
  const c = el.cloneNode(true) as HTMLElement
  c.querySelectorAll('.sr-only, button').forEach((n) => n.remove())
  return (c.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('cutDashParts (the mock rules)', () => {
  it('cut between words: the dash follows the last word directly', () => {
    expect(cutDashParts('Berlin ist die Hauptstadt von Deutschland und hat eine sehr ')).toEqual({
      text: 'Berlin ist die Hauptstadt von Deutschland und hat eine sehr', gap: '',
    })
  })
  it('cut inside a word: the fragment stays', () => {
    expect(cutDashParts('Gerne! Berlin ist die Hauptst')).toEqual({ text: 'Gerne! Berlin ist die Hauptst', gap: '' })
  })
  it('cut after a comma, semicolon, colon or dash: trimmed, never ",—"', () => {
    expect(cutDashParts('von Deutschland, ').text).toBe('von Deutschland')
    expect(cutDashParts('erstens; ').text).toBe('erstens')
    expect(cutDashParts('Folgendes:').text).toBe('Folgendes')
    expect(cutDashParts('und - ').text).toBe('und')
    expect(cutDashParts('und –').text).toBe('und')
    expect(cutDashParts('und — ').text).toBe('und')
  })
  it('cut right after a full sentence: the mark stays and the dash follows a space', () => {
    expect(cutDashParts('Berlin ist die Hauptstadt von Deutschland.')).toEqual({
      text: 'Berlin ist die Hauptstadt von Deutschland.', gap: ' ',
    })
    expect(cutDashParts('Toll! ').gap).toBe(' ')
    expect(cutDashParts('Wirklich?').gap).toBe(' ')
    expect(cutDashParts('Sie sagte „Hallo“').gap).toBe(' ')
    expect(cutDashParts('Sie sagte “Hallo”').gap).toBe(' ')
    expect(cutDashParts('Sie sagte "Hallo"').gap).toBe(' ')
  })
})

describe('applyCutDash', () => {
  it('puts the dash after the last non-empty text segment, keeping badges', () => {
    const segs: TurnSegment[] = [
      text('Schau mal: '),
      { type: 'badge', label: 'Quiz', status: 'success', icon: 'quiz' },
      text('Gerne, '),
      text(' '),
    ]
    const r = applyCutDash(segs)
    expect(r.at).toBe(2)
    expect(r.segments).toEqual([segs[0], segs[1], text('Gerne')])
  })
  it('no spoken text: no dash', () => {
    expect(applyCutDash([text(', ')]).at).toBe(-1)
  })
})

describe('bubble rendering', () => {
  it('control arm: a reply without cutOff renders exactly as before', () => {
    const segs = [text('Gerne! Berlin ist die Hauptstadt von Deutschland.')]
    const a = render(<TurnSegments segments={segs} role="assistant" />)
    const b = render(<TurnSegments segments={segs} role="assistant" cutOff={false} />)
    expect(a.container.innerHTML).toBe(b.container.innerHTML)
    expect(a.container.innerHTML).not.toContain(DASH)
    expect(a.container.querySelector('.cut-dash')).toBeNull()
  })

  it('control arm: an em dash Iris wrote herself is left alone', () => {
    const segs = [text('Und noch etwas — welchen Film schaut ihr?')]
    const { container } = render(<TurnSegments segments={segs} role="assistant" />)
    expect(visible(container)).toBe('Und noch etwas — welchen Film schaut ihr?')
    expect(container.querySelector('.cut-dash')).toBeNull()
  })

  it('mid-word cut: fragment then the dash, no space', () => {
    const { container } = render(
      <TurnSegments segments={[text('Gerne! Berlin ist die Hauptst')]} role="assistant" cutOff />,
    )
    expect(visible(container)).toBe(`Gerne! Berlin ist die Hauptst${DASH}`)
    const dash = container.querySelector('.cut-dash')!
    expect(dash.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.sr-only')!.textContent).toBe(' (cut off)')
  })

  it('end-of-sentence cut: full stop, space, dash', () => {
    const { container } = render(
      <TurnSegments segments={[text('Berlin ist die Hauptstadt von Deutschland.')]} role="assistant" cutOff />,
    )
    expect(visible(container)).toBe(`Berlin ist die Hauptstadt von Deutschland. ${DASH}`)
  })

  it('comma cut: the comma goes', () => {
    const { container } = render(
      <TurnSegments segments={[text('Berlin ist die Hauptstadt von Deutschland, ')]} role="assistant" cutOff />,
    )
    expect(visible(container)).toBe(`Berlin ist die Hauptstadt von Deutschland${DASH}`)
  })

  it('German word-hover + translate-swap path: dash sits before the swap button', () => {
    const { container } = render(
      <TurnSegments
        segments={[text('Erster Absatz.\n\nZweiter Absatz und dann')]}
        lang="deu"
        messageId="m1"
        role="assistant"
        cutOff
      />,
    )
    expect(visible(container)).toMatch(new RegExp(`Zweiter Absatz und dann${DASH}$`))
    expect(container.querySelectorAll('.cut-dash')).toHaveLength(1)
    const block = container.querySelectorAll('.translate-swap-block')
    const last = block[block.length - 1]
    const kids = Array.from(last.querySelectorAll('.cut-dash, .translate-swap-btn-anchor'))
    expect(kids.map((k) => k.className)).toEqual(['cut-dash', 'translate-swap-btn-anchor'])
  })

  it('the dash is never written into the turn text', () => {
    const segs = [text('Gerne! Berlin ist die Hauptst')]
    render(<TurnSegments segments={segs} role="assistant" cutOff />)
    expect(segs[0]).toEqual(text('Gerne! Berlin ist die Hauptst'))
  })
})

describe('store', () => {
  const turn = (over: Partial<TurnRecord> = {}): TurnRecord => ({
    id: 'a1', role: 'assistant', speakerName: 'Iris', characterId: 'iris',
    segments: [text('Super, du warst im Kino! Welchen Film hast du gesehen?')],
    widgets: [], status: 'complete', createdAt: '2026-12-16T00:00:00Z', ...over,
  })

  it('live_reply_cut marks the turn cut off (live bubble)', () => {
    useConversationStore.getState().loadHistory([turn()])
    useConversationStore.getState().cutTurnText('a1', 'Super, du warst im Kino! Welchen Film', false)
    const t = useConversationStore.getState().turns[0]
    expect(t.cutOff).toBe(true)
    expect(t.segments).toEqual([text('Super, du warst im Kino! Welchen Film')])
  })

  it('after reload: a history turn with cutOff keeps it', () => {
    useConversationStore.getState().loadHistory([turn({ cutOff: true }), turn({ id: 'a2' })])
    const [a, b] = useConversationStore.getState().turns
    expect(a.cutOff).toBe(true)
    expect(b.cutOff).toBeUndefined()
  })
})
