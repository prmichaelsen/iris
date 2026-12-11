/**
 * DevCrashTrigger — test component for verifying the error boundary + crash
 * sheet in production.
 *
 * Renders a hidden button (opacity 0, pointer-events none) unless the URL
 * contains ?crash-test=1. When the URL param is present a visible button
 * appears and throws a test error when clicked, landing in the nearest
 * SurfaceErrorBoundary. Use to verify the boundary → crash-sheet flow live.
 *
 * Usage: visit askiris.site?crash-test=1 to reveal the trigger button.
 * Remove the param to hide it.
 *
 * Not a secret — anyone can discover it. It is not dangerous: it only
 * crashes the local tab's React tree and submits a crash report.
 */

import { useState } from 'react'
import type { JSX } from 'react'

function CrashThrow(): JSX.Element {
  throw new Error('[crash-test] Intentional test crash from DevCrashTrigger')
}

export function DevCrashTrigger() {
  const [crash, setCrash] = useState(false)
  const visible = new URLSearchParams(window.location.search).has('crash-test')
  if (!visible) return null
  if (crash) return <CrashThrow />
  return (
    <button
      style={{
        position: 'fixed',
        bottom: '5rem',
        right: '1rem',
        zIndex: 9999,
        padding: '0.4rem 0.75rem',
        fontSize: '0.75rem',
        background: 'rgba(180,0,0,0.85)',
        color: '#fff',
        border: 'none',
        borderRadius: '4px',
        cursor: 'pointer',
      }}
      onClick={() => setCrash(true)}
      data-testid="dev-crash-trigger"
    >
      [DEV] Crash test
    </button>
  )
}
