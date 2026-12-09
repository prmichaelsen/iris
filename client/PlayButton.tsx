/**
 * PlayButton — shared play/pause button for every audio control in iris T1.
 *
 * One component, one look, one size (1.4rem bubble circle).
 * Keeps its own CSS; imports InlineSpinner for the loading state.
 *
 * Usage:
 *   <PlayButton
 *     playing={isPlaying}
 *     onClick={handleClick}
 *     label="Play audio"
 *   />
 *
 * Touch target: 44px minimum enforced by a ::before pseudo-element;
 * does not inflate the button's layout box.
 * Icons are inline SVG (Lucide geometry). No emoji, no unicode symbols.
 */

import './PlayButton.css'
import { InlineSpinner } from './InlineSpinner'

export interface PlayButtonProps {
  /** Whether audio is currently playing — controls icon shown. */
  playing: boolean
  /** If true, shows the loading spinner instead of the play/pause icon. */
  loading?: boolean
  /** Click handler. Receives the native MouseEvent. */
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void
  /** Accessible label, e.g. "Play audio" or "Play erinnern". */
  label: string
  /** Extra CSS class applied to the outer button element. */
  className?: string
}

/** Icon size matches the 1.4rem visual circle. */
const ICON_SIZE = 10

/** Play triangle (filled). */
function PlayIcon() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="5,3 19,12 5,21" />
    </svg>
  )
}

/** Pause bars (filled). */
function PauseIcon() {
  return (
    <svg
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="6" y="4" width="4" height="16" />
      <rect x="14" y="4" width="4" height="16" />
    </svg>
  )
}

export function PlayButton({
  playing,
  loading = false,
  onClick,
  label,
  className,
}: PlayButtonProps) {
  const outerClass = ['iris-play-btn', className].filter(Boolean).join(' ')

  return (
    <button
      type="button"
      className={outerClass}
      aria-label={label}
      onClick={onClick}
    >
      <span className="iris-play-btn__circle">
        {loading ? (
          <InlineSpinner size={ICON_SIZE} />
        ) : playing ? (
          <PauseIcon />
        ) : (
          <PlayIcon />
        )}
      </span>
    </button>
  )
}
