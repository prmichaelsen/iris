/**
 * LiveCallControls — the footer during a live call: mute mic, mute sound,
 * end call. Each mute says its state with its icon, word and fill, not by
 * colour alone. The call timer (when there is one) rides on end call.
 */
import type { ReactNode } from 'react'
import { LiveCallTimer } from './LiveCallTimer'
import type { CallTracker } from './live-call-estimate'

interface Props {
  micMuted: boolean
  soundMuted: boolean
  onToggleMic: () => void
  onToggleSound: () => void
  onEnd: () => void
  tracker: CallTracker | null
}

export function LiveCallControls({ micMuted, soundMuted, onToggleMic, onToggleSound, onEnd, tracker }: Props) {
  return (
    <div className="call-controls" role="group" aria-label="Call controls">
      <button
        type="button"
        className="btn btn-ghost call-btn call-mute-mic"
        onClick={onToggleMic}
        aria-label="Mute microphone"
        aria-pressed={micMuted}
      >
        <Icon>{micMuted ? MIC_OFF : MIC}</Icon>
        {micMuted ? 'mic off' : 'mic on'}
      </button>
      <button
        type="button"
        className="btn btn-ghost call-btn call-mute-sound"
        onClick={onToggleSound}
        aria-label="Mute sound"
        aria-pressed={soundMuted}
      >
        <Icon>{soundMuted ? VOLUME_X : VOLUME_2}</Icon>
        {soundMuted ? 'sound off' : 'sound on'}
      </button>
      <button type="button" className="btn btn-primary call-btn call-end" onClick={onEnd} aria-label="End call">
        <Icon>{PHONE_OFF}</Icon>
        {tracker ? <>end <LiveCallTimer tracker={tracker} /></> : 'end call'}
      </button>
    </div>
  )
}

// Lucide paths (inline, as elsewhere in client/).
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {children}
    </svg>
  )
}

const MIC = (
  <>
    <path d="M12 19v3" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <rect x="9" y="2" width="6" height="13" rx="3" />
  </>
)
const MIC_OFF = (
  <>
    <path d="M12 19v3" />
    <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
    <path d="M16.95 16.95A7 7 0 0 1 5 12v-2" />
    <path d="M18.89 13.23A7 7 0 0 0 19 12v-2" />
    <path d="m2 2 20 20" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
  </>
)
const SPEAKER = 'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z'
const VOLUME_2 = (
  <>
    <path d={SPEAKER} />
    <path d="M16 9a5 5 0 0 1 0 6" />
    <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
  </>
)
const VOLUME_X = (
  <>
    <path d={SPEAKER} />
    <path d="m16.5 14.5 5-5" />
    <path d="m16.5 9.5 5 5" />
  </>
)
const PHONE_OFF = (
  <>
    <path d="M10.1 13.9a14 14 0 0 0 3.732 2.668 1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2 18 18 0 0 1-12.728-5.272" />
    <path d="M22 2 2 22" />
    <path d="M4.76 13.582A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 .244.473" />
  </>
)
