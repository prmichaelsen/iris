/**
 * RaceMode — full-screen timed race widget.
 *
 * Gate: iris-race-mode weblab (migration 0056).
 * Phase 1 scope: solo play vs ghost opponents, 25 static MC questions, A1→B2.
 *
 * Clock starts at START_SECS. Every correct answer adds BONUS_SECS.
 * Options are shuffled per question per run; question order is fixed.
 * Three ghost runs (Lena, Jonas, Mia) show lane progress in real-time.
 *
 * On completion, calls `onFinish` with score / finished / time_ms so the
 * parent can send a `race_finish` server message.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type { RaceWidget, RaceQuestion, GhostRun, RaceRunResult } from '../../shared/types/widgets'
import { FullScreenTopBar } from '../FullScreenTopBar'

// ---- Constants ----

export const START_SECS = 45
export const BONUS_SECS = 3
const ADVANCE_CORRECT_MS = 350
const ADVANCE_WRONG_MS = 900
const COUNTDOWN_STEP_MS = 700

// ---- Types ----

export interface RaceFinishResult {
  score: number
  finished: boolean // answered all questions before time ran out
  time_ms: number | null // null if timed out
}

type Screen = 'ready' | 'countdown' | 'racing' | 'done'

interface PickLog {
  questionIndex: number
  optionIndex: number // into original (unshuffled) options array
  correct: boolean
}

// ---- Helpers ----

/** Shuffle `[0, 1, 2, 3]` into a random order. */
function shuffleOrder(len: number): number[] {
  const a = Array.from({ length: len }, (_, i) => i)
  for (let j = a.length - 1; j > 0; j--) {
    const r = Math.floor(Math.random() * (j + 1))
    ;[a[j], a[r]] = [a[r], a[j]]
  }
  return a
}

/** Build shuffled option orders for all questions in a race. */
export function buildShuffledOrders(questions: RaceQuestion[]): number[][] {
  return questions.map((q) => shuffleOrder(q.options.length))
}

/** Format seconds as "m:ss". */
export function formatTime(totalSecs: number): string {
  const m = Math.floor(totalSecs / 60)
  const s = Math.floor(totalSecs % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

/** Rank label: 1 → "1st", 2 → "2nd", etc. */
export function rankLabel(place: number): string {
  if (place === 1) return '1st'
  if (place === 2) return '2nd'
  if (place === 3) return '3rd'
  return `${place}th`
}

/** Compute ghost position at real-time `t` seconds from race start. */
export function ghostAt(ghost: GhostRun, t: number): { score: number; out: boolean; time?: number } {
  let clock = START_SECS
  let used = 0
  let score = 0
  for (let i = 0; i < ghost.timeline.length; i++) {
    const [secs, correct] = ghost.timeline[i]
    const end = used + secs
    if (end > clock) return { score, out: t >= clock }
    if (end > t) return { score, out: false }
    used = end
    if (correct) { score++; clock += BONUS_SECS }
  }
  return { score, out: true, time: used }
}

/** Compute ghost final state (all questions done or clock expired). */
export function ghostFinal(ghost: GhostRun): { score: number; out: boolean; time?: number } {
  return ghostAt(ghost, 1e9)
}

/** Sort order: more correct answers first; among equal scores, finishers beat non-finishers;
 *  among two finishers, faster time ranks higher. */
export function sortStandings(entries: Array<{ name: string; score: number; time: number | null; you?: boolean }>) {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    // Finisher (non-null time) beats non-finisher
    const aT = a.time ?? Infinity
    const bT = b.time ?? Infinity
    return aT - bT
  })
}

// ---- Sub-components ----

function IconCross() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.2 5.8c4.6 3.4 8.9 7.6 13.4 13.1-.2.6-.7.9-1.3.8C13.1 14.9 9.3 11 4.6 7c-.2-.6.1-1.1.6-1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)" />
      <path d="M18.6 4.6c-4.1 4.6-8.4 9.4-12.6 14.6-.6 0-1-.4-1-1 3.9-5.4 8-10.4 12.3-14.8.6-.2 1.2.4 1.3 1.2z"
        fill="#d07a55" stroke="#d07a55" strokeWidth="1.3" strokeLinejoin="round"
        transform="skewX(-8) translate(1.5 0)" />
    </svg>
  )
}

function IconArrow() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6"/>
    </svg>
  )
}

// ---- Lane row (ready + racing) ----

function LaneRow({ name, score, total, out, you }: { name: string; score: number; total: number; out: boolean; you?: boolean }) {
  const pct = total > 0 ? (score / total) * 100 : 0
  const cls = `race-lane${you ? ' race-lane-you' : ''}${out ? ' race-lane-out' : ''}`
  return (
    <div className={cls}>
      <span className="race-lane-name">{name}</span>
      <span className="race-lane-track">
        <span className="race-lane-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="race-lane-score">{score > 0 ? score : ''}</span>
    </div>
  )
}

// ---- Race timer ring ----

function RaceTimerRing({ secsLeft, maxSecs, bonusRef }: { secsLeft: number; maxSecs: number; bonusRef: React.RefObject<HTMLSpanElement> }) {
  const C = 2 * Math.PI * 45
  const fraction = Math.min(1, secsLeft / maxSecs)
  const urgent = secsLeft <= 5
  return (
    <div className="race-timer">
      <span ref={bonusRef} className="race-bonus">+3 s</span>
      <div className={`timer-countdown ${urgent ? 'timer-urgent' : 'timer-normal'}`}>
        <svg className="timer-svg" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="6"/>
          <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" strokeWidth="6"
            strokeDasharray={C} strokeDashoffset={C * (1 - fraction)}
            strokeLinecap="round" style={{ transform: 'rotate(-90deg)', transformOrigin: '50% 50%' }}/>
        </svg>
        <div className="timer-text">{Math.ceil(secsLeft)}</div>
      </div>
    </div>
  )
}

// ---- Main component ----

export function RaceModeActive({
  widget,
  onFinish,
  onClose,
}: {
  widget: RaceWidget
  onFinish: (result: RaceFinishResult) => void
  onClose: () => void
}) {
  const { questions, ghost_runs: ghosts, personal_best: personalBest } = widget
  const total = questions.length

  const [screen, setScreen] = useState<Screen>('ready')
  const [countNum, setCountNum] = useState(3)

  // Racing state
  const startTimeRef = useRef<number>(0)
  const clockRef = useRef<number>(START_SECS) // remaining seconds (dynamic)
  const rafRef = useRef<number>(0)
  const [displaySecs, setDisplaySecs] = useState(START_SECS)
  const [qIdx, setQIdx] = useState(0)
  const [score, setScore] = useState(0)
  const [picked, setPicked] = useState<number | null>(null) // index into original options
  const [orders, setOrders] = useState<number[][]>([])
  const [log, setLog] = useState<PickLog[]>([])
  const [elapsed, setElapsed] = useState(0)

  // Results state
  const [finalScore, setFinalScore] = useState(0)
  const [finalFinished, setFinalFinished] = useState(false)
  const [finalElapsed, setFinalElapsed] = useState(0)

  // Bonus pop ref
  const bonusRef = useRef<HTMLSpanElement>(null)

  const scoreRef = useRef(0)
  const qIdxRef = useRef(0)
  const pickedRef = useRef<number | null>(null)

  // Tick — drives timer display and ghost lanes
  const tick = useCallback(() => {
    const now = performance.now()
    const e = (now - startTimeRef.current) / 1000
    const left = Math.max(0, clockRef.current - e)
    setElapsed(e)
    setDisplaySecs(left)
    if (left <= 0) {
      // Time's up
      cancelAnimationFrame(rafRef.current)
      const s = scoreRef.current
      const qi = qIdxRef.current
      setFinalScore(s)
      setFinalFinished(qi >= total)
      setFinalElapsed(e)
      setScreen('done')
      onFinish({ score: s, finished: qi >= total, time_ms: qi >= total ? Math.round(e * 1000) : null })
    } else {
      rafRef.current = requestAnimationFrame(tick)
    }
  }, [total, onFinish])

  const startRace = useCallback(() => {
    const freshOrders = buildShuffledOrders(questions)
    setOrders(freshOrders)
    scoreRef.current = 0
    qIdxRef.current = 0
    pickedRef.current = null
    clockRef.current = START_SECS
    setScore(0)
    setQIdx(0)
    setPicked(null)
    setLog([])
    setDisplaySecs(START_SECS)
    startTimeRef.current = performance.now()
    setScreen('racing')
    rafRef.current = requestAnimationFrame(tick)
  }, [questions, tick])

  const doCountdown = useCallback(() => {
    setScreen('countdown')
    setCountNum(3)
    let n = 3
    const step = () => {
      setCountNum(n)
      n--
      if (n < 0) { startRace(); return }
      setTimeout(step, COUNTDOWN_STEP_MS)
    }
    step()
  }, [startRace])

  useEffect(() => {
    return () => { cancelAnimationFrame(rafRef.current) }
  }, [])

  // Blur focus on question change to avoid sticky hover on touch
  const questionRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (screen === 'racing') {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      questionRef.current?.focus()
    }
  }, [screen, qIdx])

  const pickOption = useCallback((origIdx: number) => {
    if (pickedRef.current !== null) return
    const q = questions[qIdxRef.current]
    if (!q) return
    const correct = origIdx === q.correct_index
    pickedRef.current = origIdx
    setPicked(origIdx)
    if (correct) {
      scoreRef.current++
      setScore(s => s + 1)
      // Extend clock
      clockRef.current += BONUS_SECS
      // Trigger bonus pop animation
      const el = bonusRef.current
      if (el) {
        el.classList.remove('show')
        void el.offsetWidth // reflow to restart animation
        el.classList.add('show')
      }
    }
    const delay = correct ? ADVANCE_CORRECT_MS : ADVANCE_WRONG_MS
    const qi = qIdxRef.current
    setLog(prev => [...prev, { questionIndex: qi, optionIndex: origIdx, correct }])
    setTimeout(() => {
      const nextQi = qi + 1
      if (nextQi >= total) {
        // All answered
        cancelAnimationFrame(rafRef.current)
        const e = (performance.now() - startTimeRef.current) / 1000
        const s = scoreRef.current
        setFinalScore(s)
        setFinalFinished(true)
        setFinalElapsed(e)
        setScreen('done')
        onFinish({ score: s, finished: true, time_ms: Math.round(e * 1000) })
      } else {
        qIdxRef.current = nextQi
        pickedRef.current = null
        setQIdx(nextQi)
        setPicked(null)
      }
    }, delay)
  }, [questions, total, onFinish])

  const handleClose = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    onClose()
  }, [onClose])

  const handleRaceAgain = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    doCountdown()
  }, [doCountdown])

  // ---- Render ----

  const q: RaceQuestion | undefined = questions[qIdx]
  const curOrder: number[] = orders[qIdx] ?? []

  // Ghost lane states at current elapsed time
  const laneElapsed = screen === 'racing' ? elapsed : (screen === 'done' ? finalElapsed : 0)
  const ghostStates = ghosts.map(g => ghostAt(g, laneElapsed))

  let content: React.ReactNode = null

  if (screen === 'ready') {
    const ghostFinals = ghosts.map(g => ghostFinal(g))
    content = (
      <div className="quiz-body">
        <div className="race-ready">
          <p className="race-ready-title">25 questions, getting harder</p>
          <p className="race-ready-rules">
            You start with 45 seconds. Every right answer adds 3 seconds to your clock.
            Wrong answers cost nothing but time.
          </p>
          <div className="race-lanes">
            {ghosts.map((g, i) => (
              <LaneRow key={g.name} name={g.name} score={ghostFinals[i].score} total={total} out={false} />
            ))}
            <LaneRow name="You" score={0} total={total} out={false} you />
          </div>
          {personalBest !== null && (
            <p className="race-pb">Your best: {personalBest} correct</p>
          )}
          <button className="btn btn-md btn-primary" style={{ alignSelf: 'flex-end' }} onClick={doCountdown}>
            Start race
          </button>
        </div>
      </div>
    )
  } else if (screen === 'countdown') {
    content = (
      <div className="quiz-body" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div className="race-count" aria-live="assertive">{countNum}</div>
      </div>
    )
  } else if (screen === 'racing' && q) {
    // Guard: options array may be absent or malformed on a bad question row.
    const opts: string[] = Array.isArray(q.options) ? q.options : []
    const grid = curOrder.length > 0 && opts.length > 0 && opts.every(o => typeof o === 'string' && o.length <= 22)
    content = (
      <div className="quiz-body">
        <div className="race-head">
          <div className="race-lanes">
            {ghosts.map((g, i) => (
              <LaneRow key={g.name} name={g.name} score={ghostStates[i].score} total={total} out={ghostStates[i].out} />
            ))}
            <LaneRow name="You" score={score} total={total} out={false} you />
          </div>
          <RaceTimerRing secsLeft={displaySecs} maxSecs={START_SECS} bonusRef={bonusRef} />
        </div>
        <div className="quiz-mc">
          <p className="quiz-question" ref={questionRef} tabIndex={-1}>{q.prompt}</p>
          <div className={`quiz-options ${grid ? 'quiz-options-grid' : 'quiz-options-rows'}`}>
            {curOrder.map(origIdx => {
              let cls = 'quiz-opt'
              if (picked !== null) {
                if (origIdx === q.correct_index) cls += ' quiz-opt-correct'
                else if (origIdx === picked) cls += ' quiz-opt-wrong'
                else cls += ' quiz-opt-dim'
              }
              return (
                <button
                  key={`${qIdx}-${origIdx}`}
                  className={cls}
                  onClick={() => pickOption(origIdx)}
                  disabled={picked !== null && origIdx !== q.correct_index && origIdx !== picked}
                  style={{ touchAction: 'manipulation' }}
                >
                  {opts[origIdx] ?? ''}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  } else if (screen === 'done') {
    const myTimeMs = finalFinished ? finalElapsed * 1000 : null
    const myTimeSec = finalFinished ? finalElapsed : null
    const ghostFinals = ghosts.map(g => ghostFinal(g))
    const standings = sortStandings([
      ...ghosts.map((g, i) => ({ name: g.name, score: ghostFinals[i].score, time: ghostFinals[i].time ?? null })),
      { name: 'You', score: finalScore, time: myTimeSec ?? null, you: true },
    ])
    const place = standings.findIndex(r => (r as { you?: boolean }).you) + 1
    const isNewBest = personalBest === null || finalScore > personalBest

    const misses = log.filter(e => !e.correct)

    content = (
      <div className="quiz-body quiz-body-results">
        <div className="quiz-score-wrap">
          <div className="quiz-score-big">{finalScore}</div>
          <div className="quiz-score-sub">
            {finalFinished && myTimeSec !== null
              ? `All ${total} answered in ${formatTime(myTimeSec)}`
              : "Time's up"
            }
            {' · '}{rankLabel(place)} of {standings.length}
          </div>
          <p className={`race-pb${isNewBest ? ' race-pb-new' : ''}`}>
            {isNewBest
              ? personalBest === null
                ? `First race · ${finalScore} correct`
                : `New best, up from ${personalBest}`
              : `Your best: ${personalBest}`
            }
          </p>
        </div>
        <div className="race-standings">
          {standings.map((r, j) => {
            const isYou = (r as { you?: boolean }).you
            return (
              <div key={r.name} className={`race-standing${isYou ? ' race-standing-you' : ''}`}>
                <span className="race-standing-place">{j + 1}</span>
                <span>{r.name}</span>
                <span className="race-standing-score">
                  {r.score}{r.time != null ? ` · ${formatTime(r.time)}` : ''}
                </span>
              </div>
            )
          })}
        </div>
        {misses.length > 0 && (
          <>
            <p className="race-label" style={{ margin: '.75rem 0 0' }}>Missed</p>
            <div className="quiz-result-rows" aria-label="Missed questions" style={{ display: 'flex', flexDirection: 'column', gap: '.5rem' }}>
              {misses.map((e) => {
                const mq = questions[e.questionIndex]
                if (!mq) return null
                return (
                  <div key={`${e.questionIndex}-${e.optionIndex}`} className="quiz-result-row quiz-result-incorrect">
                    <span className="quiz-result-icon"><IconCross /></span>
                    <div className="quiz-result-content">
                      <div className="quiz-result-prompt">{mq.prompt}</div>
                      <div className="quiz-result-correction">
                        <div className="quiz-result-correction-row">
                          <span className="quiz-result-wrong">{mq.options[e.optionIndex]}</span>
                          <span className="quiz-result-arrow"><IconArrow /></span>
                          <span className="quiz-result-right">{mq.options[mq.correct_index]}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
        <div className="quiz-result-actions">
          <button className="btn btn-md btn-ghost" onClick={handleRaceAgain}>Race again</button>
          <button className="btn btn-md btn-primary" onClick={handleClose}>Done</button>
        </div>
      </div>
    )
  }

  const overlay = (
    <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Race">
      <FullScreenTopBar
        title="German Sprint"
        counter={screen === 'racing' ? <>{qIdx + 1}&thinsp;/&thinsp;{total}</> : undefined}
        onClose={handleClose}
        closeLabel="Close race"
      />
      {screen === 'racing' && (
        <div className="quiz-progress-bar" role="progressbar" aria-valuenow={qIdx + 1} aria-valuemax={total}>
          <div className="quiz-progress-bar-inner">
            <div className="quiz-progress-fill" style={{ width: `${((qIdx) / total) * 100}%` }} />
          </div>
        </div>
      )}
      {content}
    </div>
  )

  return createPortal(overlay, document.body)
}

// ---- Race chat card (shown inline in conversation, tap to open modal) ----

/** Timer icon — matches the 'timer' tool badge icon key. */
function IconTimer() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="13" r="8"/>
      <path d="M12 9v4l2.5 2.5"/>
      <path d="M9.5 2.5h5"/>
      <path d="M12 2.5v2"/>
    </svg>
  )
}

/**
 * Inline card rendered in the chat turn when a race widget is started.
 * Reuses quiz-entry CSS classes for consistent width, placement, and
 * styling. Tapping opens the full-screen race modal.
 *
 * Not-started state: "25 questions · A1–B2 · vs Lena, Jonas, Mia"
 * Done state: "{score}/25 · 2nd of 4" + "View results" action
 */
export function RaceChatEntry({
  widget,
  result,
  onOpen,
}: {
  widget: RaceWidget
  result: RaceRunResult | null
  onOpen: () => void
}) {
  // Guard: pre-fix widget_sessions reconstruct omits questions/ghost_runs for
  // in-progress race sessions. Show a static fallback rather than crashing.
  // Fixed going forward by storing the full widget in start_race content column.
  if (!widget.questions || !widget.ghost_runs) {
    return (
      <div className="quiz-entry quiz-entry-done" aria-label="German Sprint">
        <span className="quiz-entry-top">
          <span className="quiz-entry-icon" aria-hidden="true">
            <IconTimer />
          </span>
          <span className="quiz-entry-body">
            <span className="quiz-entry-title">German Sprint</span>
            <span className="quiz-entry-meta">Race data unavailable — start a new race to try again</span>
          </span>
        </span>
      </div>
    )
  }

  const total = widget.questions.length
  const ghosts = widget.ghost_runs

  let metaLine: string
  let actionLabel: string
  let ariaLabel: string

  if (result) {
    const myTimeSec =
      result.finished && result.time_ms != null ? result.time_ms / 1000 : null
    const ghostFinals = ghosts.map((g) => ghostFinal(g))
    const standings = sortStandings([
      ...ghosts.map((g, i) => ({
        name: g.name,
        score: ghostFinals[i].score,
        time: ghostFinals[i].time ?? null,
      })),
      { name: 'You', score: result.score, time: myTimeSec, you: true },
    ])
    const place =
      standings.findIndex((r) => (r as { you?: boolean }).you) + 1
    metaLine = `${result.score}/${total} · ${rankLabel(place)} of ${standings.length}`
    actionLabel = 'View results'
    ariaLabel = 'View race results: German Sprint'
  } else {
    const ghostNames = ghosts.map((g) => g.name).join(', ')
    metaLine = `${total} questions · A1–B2 · vs ${ghostNames}`
    actionLabel = 'Start race'
    ariaLabel = 'Start German Sprint race'
  }

  // After the race is done, show a non-interactive result summary.
  // The user can see score and place directly on the card; no need to
  // re-enter the modal.
  if (result) {
    return (
      <div className="quiz-entry quiz-entry-done" aria-label={ariaLabel}>
        <span className="quiz-entry-top">
          <span className="quiz-entry-icon" aria-hidden="true">
            <IconTimer />
          </span>
          <span className="quiz-entry-body">
            <span className="quiz-entry-title">German Sprint</span>
            <span className="quiz-entry-meta">{metaLine}</span>
          </span>
        </span>
      </div>
    )
  }

  return (
    <button className="quiz-entry" onClick={onOpen} aria-label={ariaLabel}>
      <span className="quiz-entry-top">
        <span className="quiz-entry-icon" aria-hidden="true">
          <IconTimer />
        </span>
        <span className="quiz-entry-body">
          <span className="quiz-entry-title">German Sprint</span>
          <span className="quiz-entry-meta">{metaLine}</span>
        </span>
      </span>
      <span className="quiz-entry-action">
        <span className="quiz-entry-start-btn">{actionLabel}</span>
      </span>
    </button>
  )
}
