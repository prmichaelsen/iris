/**
 * TextComposer — the chat footer in text-only mode (text input mock
 * option C, agent/design/mocks/iris-text-input/, picked 2026-12-16).
 *
 * Replaces hold-to-talk + go live when users.text_only_mode is on.
 * Typed turns go out as the `text_input` WS message.
 *
 * The input is 16px (iOS autozoom guard, see
 * lesson.ios-input-font-size-16px-autozoom~80cc8b19) and has a label.
 * The send icon is the mock's hand-rolled SVG (Lucide send, v0 shape).
 */

import { useState, type FormEvent } from 'react'

export interface TextComposerProps {
  /** Called with the trimmed text. Return false to keep the draft. */
  onSend: (text: string) => boolean
  /** True while a turn is in flight or the socket is not ready. */
  busy: boolean
  /** Out of credits: sending is blocked until a top-up. */
  creditBlocked?: boolean
}

export function TextComposer({ onSend, busy, creditBlocked = false }: TextComposerProps) {
  const [draft, setDraft] = useState('')
  const canSend = !busy && !creditBlocked && draft.trim() !== ''

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSend) return
    if (onSend(draft.trim())) setDraft('')
  }

  return (
    <form className="text-composer" onSubmit={submit} data-testid="text-composer">
      <label htmlFor="text-composer-input" className="sr-only">Message Iris</label>
      <input
        id="text-composer-input"
        className="text-composer-field"
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={creditBlocked ? 'Top up to keep chatting' : 'Type a message…'}
        autoComplete="off"
        autoCorrect="off"
        enterKeyHint="send"
        data-testid="text-composer-input"
      />
      <button
        type="submit"
        className="text-composer-send"
        disabled={!canSend}
        aria-label="Send"
        title={creditBlocked ? 'Top up to send' : undefined}
        data-testid="text-composer-send"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="22" y1="2" x2="11" y2="13" />
          <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </svg>
      </button>
    </form>
  )
}
