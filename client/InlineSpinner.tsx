/**
 * InlineSpinner — quarter-arc spinner for inline loading states.
 *
 * Hand-rolled SVG + CSS animation. No emoji, no unicode.
 * Under prefers-reduced-motion the arc is shown static (no spin).
 *
 * Usage:
 *   <InlineSpinner />           — 17 px (translate-swap button size)
 *   <InlineSpinner size={12} /> — 12 px (word-popover inline)
 *
 * CSS classes referenced:
 *   .iris-spinner       — SVG wrapper
 *   .iris-spinner-arc   — orange quarter-arc (keyframe target)
 */

interface InlineSpinnerProps {
  /** Width and height in px. Default: 17 (matches translate-swap icon). */
  size?: number
}

export function InlineSpinner({ size = 17 }: InlineSpinnerProps) {
  // r=10 in a 24×24 viewBox.
  // circumference = 2π × 10 ≈ 62.83; quarter ≈ 15.71; gap ≈ 47.12.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="iris-spinner"
      aria-hidden="true"
    >
      {/* Dim full-circle track */}
      <circle cx="12" cy="12" r="10" stroke="#4a453e" strokeWidth="2" />
      {/* Accent orange quarter arc — rotated to start at 12 o'clock */}
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeDasharray="15.71 47.12"
        strokeLinecap="round"
        transform="rotate(-90 12 12)"
        className="iris-spinner-arc"
      />
    </svg>
  )
}
