import { useEffect, useRef, useState } from 'react'

// Public site key of the Turnstile widget for askiris.chat and askiris.site.
// The secret is the Worker's TURNSTILE_SECRET.
export const TURNSTILE_SITE_KEY = '0x4AAAAAAHFaOTxIAHh0kJQ_'
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
const LOAD_TIMEOUT_MS = 15_000

interface Turnstile {
  render(el: HTMLElement, opts: Record<string, unknown>): string
  reset(id: string): void
  remove(id: string): void
}
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile

/**
 * Cloudflare's bot check. Invisible unless it needs the visitor to click.
 * `onToken` gets the token, or '' when there is none. Change `attempt` after a
 * submit to get a fresh token (each one works once).
 */
export function TurnstileBox({ onToken, attempt }: { onToken: (token: string) => void; attempt: number }) {
  const box = useRef<HTMLDivElement>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let id: string | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    const started = Date.now()
    setFailed(false)
    onTokenRef.current('')

    if (!document.querySelector(`script[src="${SCRIPT_SRC}"]`)) {
      const script = document.createElement('script')
      script.src = SCRIPT_SRC
      script.async = true
      script.onerror = () => script.remove()
      document.head.appendChild(script)
    }
    const render = () => {
      const api = turnstile()
      if (!api || !box.current) {
        if (Date.now() - started > LOAD_TIMEOUT_MS) {
          if (poll) clearInterval(poll)
          setFailed(true)
        }
        return
      }
      if (poll) clearInterval(poll)
      id = api.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only',
        size: 'flexible',
        callback: (token: string) => { setFailed(false); onTokenRef.current(token) },
        'expired-callback': () => onTokenRef.current(''),
        'error-callback': () => { setFailed(true); onTokenRef.current('') },
      })
    }
    poll = setInterval(render, 200)
    render()

    return () => {
      if (poll) clearInterval(poll)
      if (id) turnstile()?.remove(id)
    }
  }, [attempt])

  return (
    <>
      {/* Turnstile is at least 300px wide; centre it where the form is narrower. */}
      <div ref={box} style={{ width: '100%', minWidth: 300, alignSelf: 'center' }} />
      {failed && (
        <div className="authpage-error" role="alert">
          The bot check could not run. Check your connection or content blocker and reload the page.
        </div>
      )}
    </>
  )
}
