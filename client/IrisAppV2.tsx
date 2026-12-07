/**
 * IrisAppV2 — iris v2 root component.
 *
 * Architecture (§4 Phase 2):
 *   - Zustand ConversationStore drives all state machine transitions.
 *   - useWebSocket connects to /api/voice-v2 (IrisConversationDO).
 *   - useAudioQueue wraps StreamingPlayer; fires tts_play_start / tts_drained.
 *   - Recorder (PTT) sends audio blobs to the DO via binary WebSocket frames.
 *
 * Gate: mounted only when iris-architecture-v2 treatment === 'T1' or ?v2=1.
 * The gate is CLOSED in Phase 2 — everyone still on v1.
 *
 * Data-testid attributes are set for the voice e2e harness (§3.5):
 *   data-testid="v2-status"      — MachineStatus string (Idle/Listening/etc.)
 *   data-testid="v2-talk-button" — PTT button
 */

import { useCallback, useRef, useState } from 'react'
import type { AuthUser } from './AuthGate'
import { useConversationStore } from './store/conversation'
import { useAudioQueue } from './hooks/useAudioQueue'
import { useWebSocket } from './hooks/useWebSocket'
import { Recorder, unlockAudioPlayback } from './audio'
import { FlashcardActive } from './FlashcardWidget'
import { GenderPickActive } from './widgets/GenderPick'
import { FillBlankActive } from './widgets/FillBlank'
import { DefinitionActive } from './widgets/Definition'
import { FlashcardFreeformActive } from './widgets/FlashcardFreeform'
import { GeneratedQuizActive } from './widgets/GeneratedQuiz'
import type { ExerciseState } from '../shared/iris-types'
import type {
  FlashcardMatchingAnswer, GenderPickAnswer, FillBlankAnswer,
  DefinitionAnswer, GeneratedQuizItemAnswer,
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
        <FlashcardActive
          widget={widget}
          onSubmit={(a: FlashcardMatchingAnswer[]) => submitAnswers(a)}
        />
      )}
      {widget.type === 'gender-pick' && (
        <GenderPickActive
          widget={widget}
          onSubmit={(a: GenderPickAnswer[]) => submitAnswers(a)}
        />
      )}
      {widget.type === 'fill-blank' && (
        <FillBlankActive
          widget={widget}
          onSubmit={(a: FillBlankAnswer[]) => submitAnswers(a)}
        />
      )}
      {widget.type === 'definition' && (
        <DefinitionActive
          widget={widget}
          onSubmit={(a: DefinitionAnswer[]) => submitAnswers(a)}
        />
      )}
      {widget.type === 'flashcard-freeform' && (
        <FlashcardFreeformActive
          widget={widget}
          onSubmit={(a: string) => submitSingle(a)}
        />
      )}
      {widget.type === 'generated-quiz' && (
        <GeneratedQuizActive
          widget={widget}
          onSubmit={(a: GeneratedQuizItemAnswer[]) => submitAnswers(a)}
        />
      )}
    </div>
  )
}

interface Props {
  user: AuthUser
  signOut: () => Promise<void>
}

export default function IrisAppV2({ user, signOut }: Props) {
  const store = useConversationStore()
  const activeSpeakerRef = useRef<string>('Iris')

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

  const { status } = store.machineState
  const { activeExercise } = store

  return (
    <div className="app-root">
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

      {/* Conversation history */}
      <div className="conversation-scroll">
        {store.turns.map((turn) => (
          <div
            key={turn.id}
            className={`turn turn-${turn.role}`}
            data-character={turn.characterId}
          >
            {turn.role === 'assistant' && (
              <span className="turn-speaker">{turn.speakerName}</span>
            )}
            <div className="turn-text">
              {turn.segments
                .filter((s) => s.type === 'text')
                .map((s, i) => (
                  <span key={i}>{s.type === 'text' ? s.text : ''}</span>
                ))}
            </div>
          </div>
        ))}
        {store.liveTurn && (
          <div className="turn turn-assistant turn-streaming">
            <span className="turn-speaker">{store.liveTurn.speakerName}</span>
            <div className="turn-text">
              {store.liveTurn.segments
                .filter((s) => s.type === 'text')
                .map((s, i) => (
                  <span key={i}>{s.type === 'text' ? s.text : ''}</span>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* PTT button */}
      <button
        data-testid="v2-talk-button"
        className={`talk-button talk-button-${status.toLowerCase()}`}
        onMouseDown={() => { startTalk().catch(console.error) }}
        onTouchStart={() => { startTalk().catch(console.error) }}
        onMouseUp={() => {
          if (recording) stopTalk().catch(console.error)
        }}
        onTouchEnd={() => {
          if (recording) stopTalk().catch(console.error)
        }}
        onMouseLeave={() => {
          if (recording) cancelTalk()
        }}
        disabled={status === 'Thinking' || status === 'Speaking' || status === 'ActivityPreparing'}
        aria-label={recording ? 'Release to send' : 'Hold to talk'}
      >
        {recording ? 'Release' : 'Hold to talk'}
      </button>

      {/* Signed-in user + sign out */}
      <div className="user-bar">
        <span>{user.email}</span>
        <button onClick={signOut}>Sign out</button>
      </div>
    </div>
  )
}
