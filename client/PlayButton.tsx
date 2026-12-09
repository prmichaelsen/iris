/**
 * PlayButton — shared play/pause button for every audio control in iris T1.
 *
 * One component, one look, three sizes.
 * Keeps its own CSS; imports InlineSpinner for the loading state.
 *
 * Usage:
 *   <PlayButton
 *     playing={isPlaying}
 *     onClick={handleClick}
 *     label="Play audio"
 *     size="sm"            // 'sm' | 'md' | 'lg', default 'md'
 *   />
 *
 * Sizes:
 *   sm  — 1.4rem visual circle; chat bubble, home preview
 *   md  — 2.75rem visual circle; word popover, word study
 *   lg  — 3.5rem visual circle; future use
 *
 * Every size keeps a 44px minimum touch target around the visual circle.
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
  /** Visual size of the circle. Default: 'md'. */
  size?: 'sm' | 'md' | 'lg'
  /** Extra CSS class applied to the outer button element. */
  className?: string
}

/** SVG icon sizes per visual size. */
const ICON_SIZE: Record<'sm' | 'md' | 'lg', number> = {
  sm: 10,
  md: 14,
  lg: 18,
}

/** Play triangle (filled). */
function PlayIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="5,3 19,12 5,21" />
    </svg>
  )
}

/** Pause bars (filled). */
function PauseIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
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
  size = 'md',
  className,
}: PlayButtonProps) {
  const iconSize = ICON_SIZE[size]
  const outerClass = [
    'iris-play-btn',
    `iris-play-btn--${size}`,
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type="button"
      className={outerClass}
      aria-label={label}
      onClick={onClick}
    >
      <span className="iris-play-btn__circle">
        {loading ? (
          <InlineSpinner size={iconSize} />
        ) : playing ? (
          <PauseIcon size={iconSize} />
        ) : (
          <PlayIcon size={iconSize} />
        )}
      </span>
    </button>
  )
}
