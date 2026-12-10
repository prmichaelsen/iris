/**
 * Shared hand-drawn SVG icons used by quiz-overlay activities.
 * Extract here rather than copying across widgets.
 */

/** Hand-drawn organic check mark (tapered, slight slant). */
export function IconCheck({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M3.4 12.6c1.9 1.4 3.6 3.2 5.1 5.1C12 12 15.7 7.3 20.6 3.6c.6 0 1 .5.8 1.1C16.6 8.9 12.6 14 9.6 20.2c-.4.6-1.3.6-1.6 0-1.3-2.2-2.9-4.2-4.9-5.9-.6-.5-.4-1.6.3-1.7z"
        fill="#7fa86a" stroke="#7fa86a" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-6) translate(1.5 0)"
      />
    </svg>
  )
}

/** Hand-drawn organic cross (tapered, slight slant). */
export function IconX({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5.2 5.8c4.6 3.4 8.9 7.6 13.4 13.1-.2.6-.7.9-1.3.8C13.1 14.9 9.3 11 4.6 7c-.2-.6.1-1.1.6-1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
      <path
        d="M18.6 4.6c-4.1 4.6-8.4 9.4-12.6 14.6-.6 0-1-.4-1-1 3.9-5.4 8-10.4 12.3-14.8.6-.2 1.2.4 1.3 1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)"
      />
    </svg>
  )
}

/** Right-pointing arrow used in the "your answer → correct answer" correction line. */
export function IconArrowRight({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6"/>
    </svg>
  )
}
