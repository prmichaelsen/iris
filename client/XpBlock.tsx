/**
 * Shared XP components: XpBlock (award row + level bar) and
 * LevelUpOverlay (full-screen animated level-up announcement).
 *
 * Used by all activity results screens.
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import type { XpBreakdownLine } from '../shared/xp'

// ---- Types ----

/** Wire shape of xp_award in widget_result messages (snake_case from server). */
export interface XpAwardData {
  earned: number
  breakdown: XpBreakdownLine[]
  old_level: number
  new_level: number
  old_xp: number
  new_xp: number
  xp_to_next: number
  leveled_up: boolean
  levels_gained: number
  level_steps: Array<{ level: number; xpToNext: number }>
}

// ---- Icons ----

function IconChevronDown({ open }: { open: boolean }) {
  return (
    <svg
      width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true"
      style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

// ---- XpBlock ----

interface XpBlockProps {
  xpAward: XpAwardData
  /** Fired once ~600ms after mount when leveled_up is true. */
  onLevelUp?: (
    steps: Array<{ level: number; xpToNext: number }>,
    finalXp: number,
    finalLevel: number,
    finalXpToNext: number,
  ) => void
}

export function XpBlock({ xpAward, onLevelUp }: XpBlockProps) {
  const [expanded, setExpanded] = useState(false)
  const notifiedRef = useRef(false)

  useEffect(() => {
    if (notifiedRef.current) return
    notifiedRef.current = true
    if (xpAward.leveled_up && onLevelUp) {
      const id = setTimeout(() => {
        onLevelUp(
          xpAward.level_steps,
          xpAward.new_xp,
          xpAward.new_level,
          xpAward.xp_to_next,
        )
      }, 600)
      return () => clearTimeout(id)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Badges: show "Perfect" and "First try" when present in breakdown
  const badges: string[] = []
  if (xpAward.breakdown.some((l) => l.label.includes('perfect score'))) badges.push('Perfect')
  if (xpAward.breakdown.some((l) => l.label.includes('first try') || l.label.includes('first attempt'))) {
    badges.push('First try')
  }

  // Fill bar based on new_xp within new level
  const pct = xpAward.xp_to_next > 0
    ? Math.min(100, Math.round((xpAward.new_xp / xpAward.xp_to_next) * 100))
    : 0

  return (
    <div className="quiz-xp-block" aria-label={`XP earned: ${xpAward.earned}`}>
      <div className="quiz-xp-head">
        <span className="quiz-xp-gain">+{xpAward.earned} XP</span>
        <span className="quiz-xp-badges">
          {badges.map((b) => (
            <span key={b} className="quiz-xp-badge">{b}</span>
          ))}
        </span>
        {xpAward.breakdown.length > 0 && (
          <button
            className="quiz-xp-details-btn"
            aria-expanded={expanded}
            aria-label={expanded ? 'Hide XP details' : 'Show XP details'}
            onClick={() => setExpanded((v) => !v)}
          >
            Details <IconChevronDown open={expanded} />
          </button>
        )}
      </div>
      {expanded && (
        <div className="quiz-xp-breakdown" role="list">
          {xpAward.breakdown.map((line, i) => (
            <div key={i} className="quiz-xp-line" role="listitem">
              <span className="quiz-xp-line-amount">+{line.amount}</span>
              <span className="quiz-xp-line-label">{line.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className="quiz-xp-lvl-row">
        <span className="quiz-xp-lvl-label">Level {xpAward.new_level}</span>
        <span className="quiz-xp-lvl-xp">{xpAward.new_xp} / {xpAward.xp_to_next} XP</span>
      </div>
      <div
        className="quiz-xp-bar-track" role="progressbar"
        aria-valuenow={xpAward.new_xp} aria-valuemax={xpAward.xp_to_next}
        aria-label={`${xpAward.new_xp} of ${xpAward.xp_to_next} XP`}
      >
        <div className="quiz-xp-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// ---- LevelUpOverlay ----

interface LevelUpOverlayProps {
  newLevel: number
  /** True when this is the final level in a multi-level sequence. */
  isLast?: boolean
  onDismiss: () => void
}

export function LevelUpOverlay({ newLevel, isLast = true, onDismiss }: LevelUpOverlayProps) {
  const [visible, setVisible] = useState(true)
  const [phase, setPhase] = useState<'in' | 'hold' | 'out'>('in')
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const dismiss = useCallback(() => {
    setVisible(false)
    onDismiss()
  }, [onDismiss])

  useEffect(() => {
    if (reducedMotion) {
      // No animation: show briefly then dismiss
      const t = setTimeout(dismiss, isLast ? 2000 : 650)
      return () => clearTimeout(t)
    }
    if (isLast) {
      // Full animation: 0.5s in → 2s hold → 0.45s out
      const t1 = setTimeout(() => setPhase('hold'), 500)
      const t2 = setTimeout(() => setPhase('out'), 2500)
      const t3 = setTimeout(dismiss, 2950)
      return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3) }
    } else {
      // Quick pop: 0.3s in → 0.35s out = 0.65s total
      const t1 = setTimeout(() => setPhase('out'), 300)
      const t2 = setTimeout(dismiss, 650)
      return () => { clearTimeout(t1); clearTimeout(t2) }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape / tap dismisses early
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [dismiss])

  if (!visible) return null

  let overlayStyle: React.CSSProperties
  if (reducedMotion) {
    overlayStyle = { opacity: 1 }
  } else if (phase === 'in') {
    const dur = isLast ? '0.5s' : '0.3s'
    overlayStyle = { animation: `quiz-lu-in ${dur} cubic-bezier(.4,0,.2,1) forwards` }
  } else if (phase === 'hold') {
    overlayStyle = { opacity: 1, transform: 'scale(1)' }
  } else {
    overlayStyle = { animation: 'quiz-lu-out 0.35s ease-in forwards' }
  }

  return (
    <div
      className="quiz-level-up-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-label={`Level up! You reached level ${newLevel}`}
      aria-live="assertive"
      style={overlayStyle}
      onClick={dismiss}
    >
      <span className="quiz-lu-label">Level up</span>
      <span className="quiz-lu-number">{newLevel}</span>
      <span className="quiz-lu-sub">Weiter so!</span>
      <span className="quiz-lu-hint">Tap to continue</span>
    </div>
  )
}

// ---- useLevelUpSequence hook ----

/** Manages a sequential queue of level-up overlays. */
export function useLevelUpSequence() {
  const [queue, setQueue] = useState<number[]>([])
  const [idx, setIdx] = useState(0)

  const trigger = useCallback((steps: Array<{ level: number; xpToNext: number }>) => {
    setQueue(steps.map((s) => s.level))
    setIdx(0)
  }, [])

  const next = useCallback(() => {
    setIdx((i) => i + 1)
  }, [])

  const active = queue.length > 0 && idx < queue.length

  return { trigger, next, active, currentLevel: queue[idx] ?? 0, isLast: idx === queue.length - 1 }
}
