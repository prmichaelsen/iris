// @vitest-environment jsdom
/**
 * Text-only mode (text input mock option C, picked 2026-12-16).
 *
 * Covers the client pieces that can be tested without a server:
 *  - TextComposer: labeled input, Send gating, submit clears the draft,
 *    busy / out-of-credits block sending.
 *  - SettingsPage: the text-only switch is a real switch (role, name,
 *    aria-checked), reports changes, and shows without the speed section.
 *  - The machine: sendText takes Idle to Thinking and nothing else.
 *  - 16px: every new form control's CSS font-size is >= 16px (iOS
 *    autozoom guard, lesson.ios-input-font-size-16px-autozoom~80cc8b19).
 *
 * Persistence, the typed round trip, and the mic gate skip are covered
 * live in tests/e2e/text-only-mode-live.spec.ts.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup, screen, fireEvent } from '@testing-library/react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { TextComposer } from './TextComposer'
import SettingsPage from './SettingsPage'
import { transitionMachine } from './store/machine'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('TextComposer', () => {
  it('has a labeled input and a named Send button', () => {
    render(<TextComposer onSend={() => true} busy={false} />)
    expect(screen.getByLabelText('Message Iris').tagName).toBe('INPUT')
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
  })

  it('disables Send until there is text', () => {
    render(<TextComposer onSend={() => true} busy={false} />)
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Message Iris'), { target: { value: '   ' } })
    expect(send.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Message Iris'), { target: { value: 'Hallo' } })
    expect(send.disabled).toBe(false)
  })

  it('sends the trimmed text on submit and clears the draft', () => {
    const onSend = vi.fn(() => true)
    render(<TextComposer onSend={onSend} busy={false} />)
    const input = screen.getByLabelText('Message Iris') as HTMLInputElement
    fireEvent.change(input, { target: { value: '  Wie geht es dir?  ' } })
    fireEvent.submit(input.closest('form')!)
    expect(onSend).toHaveBeenCalledWith('Wie geht es dir?')
    expect(input.value).toBe('')
  })

  it('keeps the draft when onSend refuses', () => {
    render(<TextComposer onSend={() => false} busy={false} />)
    const input = screen.getByLabelText('Message Iris') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Hallo' } })
    fireEvent.submit(input.closest('form')!)
    expect(input.value).toBe('Hallo')
  })

  it('does not send while busy', () => {
    const onSend = vi.fn(() => true)
    render(<TextComposer onSend={onSend} busy={true} />)
    const input = screen.getByLabelText('Message Iris')
    fireEvent.change(input, { target: { value: 'Hallo' } })
    fireEvent.submit(input.closest('form')!)
    expect(onSend).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not send when out of credits', () => {
    const onSend = vi.fn(() => true)
    render(<TextComposer onSend={onSend} busy={false} creditBlocked />)
    const input = screen.getByLabelText('Message Iris')
    fireEvent.change(input, { target: { value: 'Hallo' } })
    fireEvent.submit(input.closest('form')!)
    expect(onSend).not.toHaveBeenCalled()
  })

  it('uses an SVG icon, not an emoji or unicode symbol', () => {
    render(<TextComposer onSend={() => true} busy={false} />)
    const send = screen.getByRole('button', { name: 'Send' })
    expect(send.querySelector('svg')).toBeTruthy()
    expect(send.textContent?.trim()).toBe('')
  })
})

describe('SettingsPage text-only switch', () => {
  // SettingsPage fetches /api/settings for the speed; stub it.
  const stubFetch = () =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }))

  it('is a switch with an accessible name and state', () => {
    stubFetch()
    render(<SettingsPage onClose={() => {}} textOnlyMode={false} onTextOnlyChange={() => {}} />)
    const sw = screen.getByRole('switch', { name: 'Text-only mode' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
  })

  it('reports the flipped value', () => {
    stubFetch()
    const onChange = vi.fn()
    const { rerender } = render(
      <SettingsPage onClose={() => {}} textOnlyMode={false} onTextOnlyChange={onChange} />,
    )
    fireEvent.click(screen.getByRole('switch', { name: 'Text-only mode' }))
    expect(onChange).toHaveBeenLastCalledWith(true)
    rerender(<SettingsPage onClose={() => {}} textOnlyMode={true} onTextOnlyChange={onChange} />)
    const sw = screen.getByRole('switch', { name: 'Text-only mode' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(sw)
    expect(onChange).toHaveBeenLastCalledWith(false)
  })

  it('is disabled while the setting is still loading', () => {
    stubFetch()
    render(<SettingsPage onClose={() => {}} textOnlyMode={null} onTextOnlyChange={() => {}} />)
    expect((screen.getByRole('switch', { name: 'Text-only mode' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows without the speed section for users outside iris-settings', () => {
    stubFetch()
    render(
      <SettingsPage onClose={() => {}} speedEnabled={false} textOnlyMode={false} onTextOnlyChange={() => {}} />,
    )
    expect(screen.getByRole('switch', { name: 'Text-only mode' })).toBeTruthy()
    expect(screen.queryByText('SPEAKING SPEED')).toBeNull()
  })

  it('keeps the speed section for iris-settings users', () => {
    stubFetch()
    render(<SettingsPage onClose={() => {}} speedEnabled textOnlyMode={false} onTextOnlyChange={() => {}} />)
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
  })
})

describe('machine: sendText', () => {
  it('Idle + sendText -> Thinking', () => {
    expect(transitionMachine({ status: 'Idle' }, { type: 'sendText' })).toEqual({ status: 'Thinking' })
  })

  it('is ignored outside Idle', () => {
    for (const status of ['Connecting', 'Reconnecting', 'Listening', 'Thinking', 'Speaking', 'ActivityPreparing'] as const) {
      const s = { status }
      expect(transitionMachine(s, { type: 'sendText' })).toBe(s)
    }
  })

  it('a typed turn with no audio returns to Idle on turn_done', () => {
    const thinking = transitionMachine({ status: 'Idle' }, { type: 'sendText' })
    expect(transitionMachine(thinking, { type: 'turn_done' })).toEqual({ status: 'Idle' })
  })
})

describe('16px form controls (iOS autozoom guard)', () => {
  const css = readFileSync(join(__dirname, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  function fontSizePx(selector: string): number {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = css.match(new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, 'm'))
    expect(m, `${selector} rule not found`).toBeTruthy()
    const fs = m![1].match(/font-size:\s*([\d.]+)(px|rem)/)
    expect(fs, `${selector} has no font-size`).toBeTruthy()
    const n = parseFloat(fs![1])
    return fs![2] === 'rem' ? n * 16 : n
  }

  it('.text-composer-field is at least 16px', () => {
    expect(fontSizePx('.text-composer-field')).toBeGreaterThanOrEqual(16)
  })
})
