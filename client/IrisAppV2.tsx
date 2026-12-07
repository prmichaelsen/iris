/**
 * IrisAppV2 — iris v2 root component.
 *
 * Architecture (§4 Phase 2):
 *   - Zustand ConversationStore drives all state machine transitions.
 *   - useWebSocket connects to /api/voice-v2 (IrisConversationDO).
 *   - useAudioQueue wraps StreamingPlayer; fires tts_play_start / tts_drained.
 *   - Recorder (PTT) sends audio blobs to the DO via binary WebSocket frames.
 *
 * Visual shell: IrisAppShell provides the same header, overlays and footer
 * as IrisAppV1 so v2 looks and navigates identically to v1. Only the chat
 * backend differs (IrisConversationDO vs the old worker WS handler).
 *
 * Gate: mounted only when iris-architecture-v2 treatment === 'T1' or ?v2=1.
 * The gate is CLOSED in Phase 2 — everyone still on v1.
 *
 * Data-testid attributes are set for the voice e2e harness (§3.5):
 *   data-testid="v2-status"      — MachineStatus string (Idle/Listening/etc.)
 *   data-testid="v2-talk-button" — PTT button
 *   data-testid="app-shell-footer" — footer rendered by IrisAppShell (shell test)
 *   data-testid="more-btn"        — header ... menu button (shell test)
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { findLanguage } from './languages'
import { WordHoverText } from './WordHoverText'
import { TranslateSwapBlock } from './TranslateSwap'
import type { AuthUser } from './AuthGate'
import { useConversationStore } from './store/conversation'
import { useAudioQueue } from './hooks/useAudioQueue'
import { useWebSocket } from './hooks/useWebSocket'
import { Recorder, LiveRecorder, unlockAudioPlayback, playBlob, stopActivePlayback, type PlaybackHandle } from './audio'
import { FlashcardActive, FlashcardResult } from './FlashcardWidget'
import {
  FlashcardFreeformActive,
  FlashcardFreeformResult,
} from './widgets/FlashcardFreeform'
import { GenderPickActive, GenderPickResult } from './widgets/GenderPick'
import { FillBlankActive, FillBlankResult } from './widgets/FillBlank'
import { DefinitionActive, DefinitionResult } from './widgets/Definition'
import {
  GeneratedQuizActive, QuizChatEntry,
} from './widgets/GeneratedQuiz'
import IrisAppShell from './IrisAppShell'
import type { ExerciseState, TurnSegment, WidgetRecord } from '../shared/iris-types'
import type {
  FlashcardMatchingAnswer, GenderPickAnswer, FillBlankAnswer,
  DefinitionAnswer, GeneratedQuizItemAnswer,
  FlashcardMatchingWidget, GenderPickWidget, FillBlankWidget,
  DefinitionWidget, FlashcardFreeformWidget, GeneratedQuizWidget,
  FlashcardMatchingCardResult, GenderPickCardResult, FillBlankCardResult,
  DefinitionCardResult, FlashcardFreeformResult as FlashcardFreeformResultType,
} from '../shared/types/widgets'

function newClientAnswerId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function WidgetOverlay({
  exercise,
  send,
  onDismiss,
}: {
  exercise: ExerciseState
  send: (payload: Record<string, unknown>) => void
  onDismiss: () => void
}) {
  const { widget, session_id } = exercise
  if (!widget) return null

  const submitAnswers = (answers: unknown[]) => {
    answers.forEach((answer, i) => {
      send({
        type: 'widget_answer',
        widget_id: session_id,
        item_index: i,
        client_answer_id: newClientAnswerId(),
        answer,
      })
    })
    send({ type: 'widget_finish', widget_id: session_id })
  }

  const submitSingle = (answer: unknown) => {
    send({
      type: 'widget_answer',
      widget_id: session_id,
      item_index: 0,
      client_answer_id: newClientAnswerId(),
      answer: { typed_answer: answer },
    })
    send({ type: 'widget_finish', widget_id: session_id })
  }

  return (
    <div className="widget-overlay" role="region" aria-label="Exercise">
      <button className="widget-overlay-close" onClick={onDismiss} aria-label="Close exercise">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
      {widget.type === 'flashcard-matching' && (
        <FlashcardActive widget={widget} onSubmit={(a: FlashcardMatchingAnswer[]) => submitAnswers(a)} />
      )}
      {widget.type === 'gender-pick' && (
        <GenderPickActive widget={widget} onSubmit={(a: GenderPickAnswer[]) => submitAnswers(a)} />
      )}
      {widget.type === 'fill-blank' && (
        <FillBlankActive widget={widget} onSubmit={(a: FillBlankAnswer[]) => submitAnswers(a)} />
      )}
      {widget.type === 'definition' && (
        <DefinitionActive widget={widget} onSubmit={(a: DefinitionAnswer[]) => submitAnswers(a)} />
      )}
      {widget.type === 'flashcard-freeform' && (
        <FlashcardFreeformActive widget={widget} onSubmit={(a: string) => submitSingle(a)} />
      )}
      {widget.type === 'generated-quiz' && (
        <GeneratedQuizActive widget={widget} onSubmit={(a: GeneratedQuizItemAnswer[]) => submitAnswers(a)} />
      )}
    </div>
  )
}

/**
 * Render past widget results (from loaded history) for a single turn.
 * Mirrors the turn.widgets?.map(...) block in IrisAppV1.tsx.
 */
function WidgetHistoryItems({
  widgets,
  send,
}: {
  widgets: WidgetRecord[]
  send: (payload: Record<string, unknown>) => void
}) {
  if (!widgets.length) return null
  return (
    <>
      {widgets.map((wt) => {
        const w = wt.widget
        const result = wt.result as Record<string, unknown> | undefined
        if (!w) return null

        if (w.type === 'flashcard-matching') {
          if (result) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = result as any
            return (
              <FlashcardResult
                key={w.widget_id}
                widget={w as FlashcardMatchingWidget}
                cards={r.cards as FlashcardMatchingCardResult[]}
                score={r.score as number}
                total={r.total as number}
                onRetake={() => send({ type: 'widget_retake', widget_id: w.widget_id })}
              />
            )
          }
          if (wt.status === 'abandoned') return null
          return null
        }

        if (w.type === 'gender-pick') {
          if (result) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = result as any
            return (
              <GenderPickResult
                key={w.widget_id}
                widget={w as GenderPickWidget}
                cards={r.cards as GenderPickCardResult[]}
                score={r.score as number}
                total={r.total as number}
                xpAward={r.xp_award}
                onRetake={() => send({ type: 'widget_retake', widget_id: w.widget_id })}
              />
            )
          }
          return null
        }

        if (w.type === 'fill-blank') {
          if (result) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = result as any
            return (
              <FillBlankResult
                key={w.widget_id}
                widget={w as FillBlankWidget}
                cards={r.cards as FillBlankCardResult[]}
                score={r.score as number}
                total={r.total as number}
                xpAward={r.xp_award}
                onRetake={() => send({ type: 'widget_retake', widget_id: w.widget_id })}
              />
            )
          }
          return null
        }

        if (w.type === 'definition') {
          if (result) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = result as any
            return (
              <DefinitionResult
                key={w.widget_id}
                widget={w as DefinitionWidget}
                cards={r.cards as DefinitionCardResult[]}
                score={r.score as number}
                total={r.total as number}
                onRetake={() => send({ type: 'widget_retake', widget_id: w.widget_id })}
              />
            )
          }
          return null
        }

        if (w.type === 'flashcard-freeform') {
          if (result) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = result as any
            return (
              <FlashcardFreeformResult
                key={w.widget_id}
                result={r as FlashcardFreeformResultType}
                xpAward={r.xp_award}
                onRetake={() => send({ type: 'widget_retake', widget_id: w.widget_id })}
              />
            )
          }
          return null
        }

        if (w.type === 'generated-quiz') {
          return (
            <QuizChatEntry
              key={w.widget_id}
              widget={w as GeneratedQuizWidget}
              result={result ? { score: result.score as number, total: result.total as number } : null}
              currentIndex={0}
              onOpen={() => {
                /* quiz fullscreen not yet wired in v2 */
              }}
            />
          )
        }

        return null
      })}
    </>
  )
}

/** Inline badge chip — mirrors BadgeChip in IrisAppV1. */
function BadgeChip({ label, status, icon: _icon }: { label: string; status: 'success' | 'error'; icon: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        padding: '2px 8px', borderRadius: '10px', border: '1px solid #4a453e',
        fontSize: '11px', lineHeight: '1.4',
        color: status === 'error' ? '#c8784b' : '#a39b8e',
        fontFamily: 'Georgia, serif', userSelect: 'none', whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  )
}

/** Muted badge chip for cancelled badges. */
function CancelledBadgeChip({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        padding: '2px 8px', borderRadius: '10px', border: '1px solid #4a453e',
        fontSize: '11px', lineHeight: '1.4', color: '#a39b8e',
        fontFamily: 'Georgia, serif', userSelect: 'none', whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  )
}

/** Render TurnSegment[] as JSX (badges + text with word-hover / translate-swap). */
function TurnSegments({
  segments,
  lang,
  messageId,
  role,
}: {
  segments: TurnSegment[]
  lang?: string
  messageId?: string
  role?: 'user' | 'assistant'
}) {
  let textBlockIndex = 0
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.type === 'badge') {
          return (
            <div key={i} style={{ display: 'block', margin: '4px 0' }}>
              <BadgeChip label={seg.label} status={seg.status} icon={seg.icon} />
            </div>
          )
        }
        if (seg.type === 'badge-cancelled') {
          return (
            <div key={i} style={{ display: 'block', margin: '4px 0' }}>
              <CancelledBadgeChip label={seg.label} />
            </div>
          )
        }
        if (seg.type === 'badge-error') {
          return (
            <div key={i} style={{ display: 'block', margin: '4px 0' }}>
              <CancelledBadgeChip label={seg.label} />
            </div>
          )
        }
        if (seg.type === 'badge-loading') {
          return (
            <div key={i} style={{ display: 'block', margin: '4px 0' }}>
              <CancelledBadgeChip label={seg.label} />
            </div>
          )
        }
        // Text segment — wrap in word-hover or translate-swap if lang is set.
        const blockIndex = textBlockIndex++
        if (lang && lang !== 'auto') {
          if (role === 'assistant' && messageId) {
            return (
              <span key={i}>
                <TranslateSwapBlock
                  text={seg.text}
                  lang={lang}
                  messageId={messageId}
                  blockIndex={blockIndex}
                />
              </span>
            )
          }
          return <span key={i}><WordHoverText text={seg.text} lang={lang} /></span>
        }
        return <span key={i}>{seg.text}</span>
      })}
    </>
  )
}

/** Map v2 machine status to v1 mic CSS class suffix (lowercase). */
function micClass(status: string): string {
  switch (status) {
    case 'Idle':              return 'idle'
    case 'Listening':         return 'listening'
    case 'Thinking':          return 'thinking'
    case 'Speaking':          return 'speaking'
    case 'ActivityPreparing': return 'preparing'
    default:                  return 'idle'
  }
}

interface Props {
  user: AuthUser
  signOut: () => Promise<void>
}

export default function IrisAppV2({ user, signOut }: Props) {
  const store = useConversationStore()
  const activeSpeakerRef = useRef<string>('Iris')

  // Target language (mirrors v1's lang state).
  const [lang, setLang] = useState<string>(user.targetLang?.code ?? 'auto')

  // Error display (mirrors v1's error state).
  const [error, setError] = useState<string | null>(null)

  // Virtualized chat list (mirrors v1's Virtuoso setup).
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const atBottomRef = useRef(true)

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
    })
  }, [])

  // Scroll to bottom when streaming delta arrives.
  useEffect(() => {
    if (!store.liveTurn) return
    if (!atBottomRef.current) return
    const id = requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
    })
    return () => cancelAnimationFrame(id)
  }, [store.liveTurn])

  // Scroll to bottom when a completed turn is added.
  useEffect(() => {
    if (!atBottomRef.current) return
    scrollToBottom()
  }, [store.turns.length, scrollToBottom])

  // Audio replay state (mirrors v1 replay/playback).
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null)
  const playbackRef = useRef<PlaybackHandle | null>(null)
  const ttsAudioCacheRef = useRef<Map<string, Blob>>(new Map())

  // Live mode state.
  const [liveActive, setLiveActive] = useState(false)
  const [liveStarting, setLiveStarting] = useState(false)
  const [liveCaption, setLiveCaption] = useState('')
  const liveRecorderRef = useRef<LiveRecorder | null>(null)

  // Wire AudioQueue → state machine.
  const queue = useAudioQueue({
    onPlayStart: (name) => {
      useConversationStore.getState().send({ type: 'tts_play_start', speakerName: name })
    },
    onPlayEnd: () => {
      useConversationStore.getState().send({ type: 'tts_drained' })
      queue.resetForNextTurn()
    },
  })

  // Wire WebSocket → state machine + store.
  const { send, sendBinary } = useWebSocket({
    url: '/api/voice-v2',
    queue,
    activeSpeakerRef,
    onLiveStarted: () => {
      setLiveActive(true)
      setLiveStarting(false)
    },
    onLiveClosed: () => {
      setLiveActive(false)
      setLiveStarting(false)
      setLiveCaption('')
      liveRecorderRef.current?.stop()
      liveRecorderRef.current = null
    },
    onLiveCaption: (text) => {
      // Barge-in: stop active TTS playback when user is speaking in live mode.
      if (text.trim()) stopActivePlayback()
      setLiveCaption(text)
    },
    onError: (msg) => setError(msg),
  })

  // PTT recording state.
  const recorderRef = useRef<Recorder | null>(null)
  const [recording, setRecording] = useState(false)

  const startTalk = useCallback(async () => {
    await unlockAudioPlayback()
    store.send({ type: 'startTalk' })
    setRecording(true)
    recorderRef.current = new Recorder()
    await recorderRef.current.start()
  }, [store])

  const stopTalk = useCallback(async () => {
    store.send({ type: 'stopTalk' })
    setRecording(false)
    const rec = recorderRef.current
    if (!rec) return
    recorderRef.current = null
    const blob = await rec.stop()
    if (blob) {
      const buf = await blob.arrayBuffer()
      sendBinary(buf)
    }
  }, [store, sendBinary])

  const cancelTalk = useCallback(() => {
    store.send({ type: 'cancelTalk' })
    setRecording(false)
    recorderRef.current?.stop().catch(() => {/* ignore */})
    recorderRef.current = null
    send({ type: 'cancel' })
  }, [store, send])

  const enterLive = useCallback(async () => {
    if (liveActive || liveStarting) return
    await unlockAudioPlayback()
    setLiveStarting(true)
    setLiveCaption('')
    send({ type: 'live_start' })
    const lr = new LiveRecorder()
    liveRecorderRef.current = lr
    await lr.start((pcm: ArrayBuffer) => sendBinary(pcm))
  }, [liveActive, liveStarting, send, sendBinary])

  const exitLive = useCallback(() => {
    send({ type: 'live_stop' })
    liveRecorderRef.current?.stop()
    liveRecorderRef.current = null
    setLiveActive(false)
    setLiveStarting(false)
    setLiveCaption('')
  }, [send])

  // Spacebar PTT shortcut (desktop) — mirrors v1 keyboard handling.
  useEffect(() => {
    let spaceHeld = false
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      e.preventDefault()
      if (spaceHeld) return
      spaceHeld = true
      startTalk().catch(console.error)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (!spaceHeld) return
      spaceHeld = false
      const { status: s } = useConversationStore.getState().machineState
      if (s === 'Listening') stopTalk().catch(console.error)
      else cancelTalk()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [startTalk, stopTalk, cancelTalk])

  const { status } = store.machineState
  const { activeExercise } = store
  const disabled = status === 'Thinking' || status === 'Speaking' || status === 'ActivityPreparing'

  const talkButton = (
    <div className="mic-row" style={{ display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'center' }}>
      <button
        data-testid="v2-talk-button"
        className={`mic mic-${micClass(status)}`}
        onMouseDown={() => { startTalk().catch(console.error) }}
        onTouchStart={() => { startTalk().catch(console.error) }}
        onMouseUp={() => { if (recording) stopTalk().catch(console.error) }}
        onTouchEnd={() => { if (recording) stopTalk().catch(console.error) }}
        onMouseLeave={() => { if (recording) cancelTalk() }}
        disabled={disabled || liveActive || liveStarting}
        aria-label={recording ? 'Release to send' : 'Hold to talk'}
      >
        {status === 'Idle' && 'hold to talk'}
        {status === 'Listening' && 'listening…'}
        {status === 'Thinking' && 'thinking…'}
        {status === 'Speaking' && 'speaking…'}
        {status === 'ActivityPreparing' && 'preparing activity…'}
        {status !== 'Idle' && status !== 'Listening' && status !== 'Thinking'
          && status !== 'Speaking' && status !== 'ActivityPreparing' && 'connecting…'}
      </button>
      {liveActive ? (
        <button
          className="mic mic-live mic-live-active"
          onClick={exitLive}
          aria-label="End live call"
        >
          end call
        </button>
      ) : (
        <button
          className="mic mic-live"
          onClick={() => { enterLive().catch(console.error) }}
          disabled={disabled || liveStarting}
          aria-label="Go live"
        >
          {liveStarting ? 'starting…' : 'go live'}
        </button>
      )}
    </div>
  )

  return (
    <IrisAppShell
      user={user}
      signOut={signOut}
      lang={lang}
      onLangChange={(code) => {
        setLang(code)
        setError(null)
        store.loadHistory([])
        const meta = findLanguage(code)
        if (code === 'auto') {
          send({ type: 'language', code: 'auto' })
        } else if (meta) {
          send({ type: 'language', code: meta.code, name: meta.name, english: meta.english })
        }
      }}
      onReset={() => {
        setError(null)
        store.loadHistory([])
        send({ type: 'reset' })
      }}
      footer={talkButton}
    >
      {/* Status indicator — read by voice e2e harness */}
      <span
        data-testid="v2-status"
        style={{ display: 'none' }}
        aria-hidden="true"
      >
        {status}
      </span>

      {/* Widget overlay — shown when server pushes a widget exercise */}
      {activeExercise?.widget && (
        <WidgetOverlay
          exercise={activeExercise}
          send={send}
          onDismiss={() => {
            store.setActiveExercise(null)
            send({ type: 'widget_cancel', widget_id: activeExercise.session_id })
          }}
        />
      )}

      {/* Error display (mirrors v1 .error class) */}
      {error && (
        <div className="error">
          {error.includes('\n\n')
            ? error.split('\n\n').map((para, i) => (
                <p key={i} style={{ margin: i === 0 ? '0' : '0.5em 0 0' }}>{para}</p>
              ))
            : error}
        </div>
      )}

      {/* Conversation history — Virtuoso virtualized list */}
      {(() => {
        // Build display items: completed turns + optional partial / live-caption.
        type DisplayItem =
          | { type: 'turn'; key: string; turn: typeof store.turns[number] }
          | { type: 'live-caption'; key: string }
          | { type: 'streaming'; key: string }

        const items: DisplayItem[] = store.turns
          .filter((turn) => {
            const hasText = turn.segments.some((s) => s.type !== 'text' || s.text.trim() !== '')
            const hasWidgets = turn.widgets && turn.widgets.length > 0
            return hasText || hasWidgets
          })
          .map((turn) => ({ type: 'turn' as const, key: turn.id, turn }))

        if (liveCaption) {
          items.push({ type: 'live-caption', key: '__live-caption__' })
        }
        if (store.liveTurn) {
          items.push({ type: 'streaming', key: '__streaming__' })
        }

        const emptyHint = (() => {
          if (!lang || lang === 'auto') return 'Hold the button (or Space) and say something.'
          const meta = findLanguage(lang)
          if (!meta) return 'Hold the button (or Space) and say something.'
          if (lang === 'eng') return 'Hold the button (or Space) and say something. Try mixing English with your own language.'
          return `Hold the button (or Space) and say something. Try mixing ${meta.english} and English.`
        })()

        if (items.length === 0 && status === 'Idle') {
          return (
            <section className="transcript transcript-empty">
              <p className="hint">{emptyHint}</p>
            </section>
          )
        }

        return (
          <Virtuoso
            ref={virtuosoRef}
            className="transcript"
            data={items}
            initialTopMostItemIndex={Math.max(items.length - 1, 0)}
            atBottomStateChange={(b) => { atBottomRef.current = b }}
            atBottomThreshold={100}
            followOutput={(isAtBottom) => (isAtBottom ? 'auto' : false)}
            components={{
              Header: () => <div style={{ height: '0.75rem' }} />,
            }}
            computeItemKey={(_index, item) => item.key}
            itemContent={(_index, item) => {
              const isLast = _index === items.length - 1
              const pb = isLast ? '1.5rem' : '0.75rem'

              if (item.type === 'live-caption') {
                return (
                  <div style={{ paddingBottom: pb }}>
                    <div className="turn turn-user turn-live-caption">
                      <span className="turn-speaker">You</span>
                      <div className="turn-text" style={{ color: '#a39b8e', fontStyle: 'italic' }}>
                        {liveCaption}
                      </div>
                    </div>
                  </div>
                )
              }

              if (item.type === 'streaming') {
                const lt = store.liveTurn
                if (!lt) return <div style={{ paddingBottom: pb }} />
                return (
                  <div style={{ paddingBottom: pb }}>
                    <div className="turn turn-assistant turn-streaming">
                      <span className="turn-speaker">{lt.speakerName ?? 'Iris'}</span>
                      <div className="turn-text">
                        <TurnSegments
                          segments={lt.segments}
                          lang={lang}
                          messageId={lt.id}
                          role="assistant"
                        />
                      </div>
                    </div>
                  </div>
                )
              }

              // item.type === 'turn'
              const turn = item.turn
              const hasText = turn.segments.some((s) => s.type !== 'text' || s.text.trim() !== '')
              const hasWidgets = turn.widgets && turn.widgets.length > 0
              return (
                <div style={{ paddingBottom: pb }}>
                  <div
                    className={`turn turn-${turn.role}`}
                    data-character={turn.characterId}
                  >
                    {turn.role === 'assistant' && (
                      <span className="turn-speaker">
                        {turn.speakerName ?? 'Iris'}
                        {/* Replay button — mirrors v1 lazy TTS replay */}
                        {hasText && turn.id && (
                          <button
                            className="replay"
                            title={playingTurnId === turn.id ? 'Pause' : 'Play'}
                            aria-label={playingTurnId === turn.id ? 'Pause audio' : 'Play audio'}
                            onClick={async () => {
                              if (playingTurnId === turn.id && playbackRef.current) {
                                if (playbackRef.current.playing) {
                                  playbackRef.current.pause()
                                  setPlayingTurnId(null)
                                } else {
                                  playbackRef.current.resume()
                                  setPlayingTurnId(turn.id)
                                }
                                return
                              }
                              let blob = ttsAudioCacheRef.current.get(turn.id)
                              if (!blob) {
                                try {
                                  const r = await fetch(`/api/tts?message_id=${encodeURIComponent(turn.id)}`)
                                  if (r.ok) {
                                    blob = await r.blob()
                                    ttsAudioCacheRef.current.set(turn.id, blob)
                                  }
                                } catch { /* ignore */ }
                              }
                              if (!blob) return
                              try {
                                const handle = await playBlob(blob)
                                playbackRef.current = handle
                                setPlayingTurnId(turn.id)
                                handle.done.then(() => {
                                  if (playbackRef.current === handle) {
                                    playbackRef.current = null
                                    setPlayingTurnId(null)
                                  }
                                })
                              } catch { /* ignore */ }
                            }}
                          >
                            {playingTurnId === turn.id ? (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" />
                              </svg>
                            ) : (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <polygon points="5,3 19,12 5,21" />
                              </svg>
                            )}
                          </button>
                        )}
                      </span>
                    )}
                    {turn.role === 'user' && (
                      <span className="turn-speaker">You</span>
                    )}
                    {hasText && (
                      <div className="turn-text">
                        <TurnSegments
                          segments={turn.segments}
                          lang={lang}
                          messageId={turn.id}
                          role={turn.role}
                        />
                      </div>
                    )}
                    {hasWidgets && (
                      <WidgetHistoryItems widgets={turn.widgets} send={send} />
                    )}
                  </div>
                </div>
              )
            }}
          />
        )
      })()}
    </IrisAppShell>
  )
}
