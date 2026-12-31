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
import { createPortal } from 'react-dom'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { findLanguage } from './languages'
import { isOutOfCredits } from './CreditNotice'
import { PREFLIGHT_MIN_CREDITS } from '../shared/billing-constants'
import { WordHoverText, claimPopover, usePopoverPosition, registerWordStudyCallback, type WordDefinition } from './WordHoverText'
import { WordStudyView } from './WordStudyView'
import { TranslateSwapBlock } from './TranslateSwap'
import type { AuthUser } from './AuthGate'
import { useConversationStore } from './store/conversation'
import { interleaveQuestNotices, loadQuestNotices, saveQuestNotices, type QuestNotice } from './quest-notices'
import { useAudioQueue } from './hooks/useAudioQueue'
import { useWebSocket } from './hooks/useWebSocket'
import type { ScriptPreferencePrompt, WidgetItemGradedMsg, SceneEventPayload } from './hooks/useWebSocket'
import { useScenePlayback } from './hooks/useScenePlayback'
import { SceneBar, SceneLineTurnBubble } from './SceneTranscriptTurns'
import { CutDash, applyCutDash } from './CutDash'
import { Recorder, LiveRecorder, unlockAudioPlayback, playBlob, stopActivePlayback, type PlaybackHandle } from './audio'
import { AiConsentScreen } from './AiConsentScreen'
import { AI_CONSENT_VERSION, hasAiConsent } from '../shared/ai-consent'
import { appendEvent } from './client-event-log'
import { isBargeinEnabled, type FeatureBundle } from './barge-in'
import { isLiveWebrtcEnabled, startLiveWebrtc, type LiveWebrtcHandle } from './live-webrtc'
import { CallEndedNotice } from './CallEndedNotice'
import { createCallTracker, setCallEstimate, type CallTracker } from './live-call-estimate'
import { LiveCallControls } from './LiveCallControls'
import { setVoiceMuted } from './voice-output'
import { isMultiLanguageEnabled } from './multi-lang'
import { InlineSpinner } from './InlineSpinner'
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
  QuizFullScreen, QuizResultsScreen, QuizResultsSkeleton,
  buildClientResults, computeQuizScore, loadProgress,
  type PerItemServerResult,
} from './widgets/GeneratedQuiz'
import {
  ConjugationDrillActive,
  ConjugationDrillResult,
  ConjugationChatEntry,
} from './widgets/ConjugationDrill'
import { RaceModeActive, RaceChatEntry, type RaceFinishResult } from './widgets/RaceMode'
import { RaceErrorBoundary, SurfaceErrorBoundary } from './ErrorBoundary'
import { DevCrashTrigger } from './DevCrashTrigger'
import { PronunciationCard } from './widgets/PronunciationCard'
import { CharacterSceneWidget } from './widgets/CharacterScene'
import type { CharacterSceneWidget as CharacterSceneWidgetType } from '../shared/types/widgets'
import { LessonCard } from './LessonCard'
import TimerCountdown from './TimerCountdown'
import IrisAppShell from './IrisAppShell'
import { TextComposer } from './TextComposer'
import { PlayButton } from './PlayButton'
import type { ExerciseState, TurnSegment, WidgetRecord } from '../shared/iris-types'
import type {
  FlashcardMatchingAnswer, GenderPickAnswer, FillBlankAnswer,
  DefinitionAnswer, GeneratedQuizItemAnswer, ConjugationAnswer,
  FlashcardMatchingWidget, GenderPickWidget, FillBlankWidget,
  DefinitionWidget, FlashcardFreeformWidget, GeneratedQuizWidget, ConjugationWidget, RaceWidget,
  PronunciationCheckWidget, PronunciationAttempt,
  FlashcardMatchingCardResult, GenderPickCardResult, FillBlankCardResult,
  DefinitionCardResult, FlashcardFreeformResult as FlashcardFreeformResultType,
  GeneratedQuizItemResult, GeneratedQuizResult,
  RaceRunResult,
} from '../shared/types/widgets'

function newClientAnswerId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function isCharacterScenesEnabled(features?: FeatureBundle): boolean {
  return features?.['iris-character-scenes']?.treatment === 'T1'
}

/** Display name for a scene speaker ID. */
const SCENE_SPEAKER_NAMES: Record<string, string> = {
  lena: 'Lena',
  max: 'Max',
  sophie: 'Sophie',
}

/** Mirrors v1's AbandonedExercise — shown when a widget was abandoned without completion. */
function AbandonedExercise({ widgetClass, title, count }: { widgetClass: string; title: string; count: number }) {
  return (
    <div className={`${widgetClass} widget-abandoned`}>
      <div className="widget-abandoned-header">
        <span className="widget-abandoned-title">{title}</span>
        <span className="widget-abandoned-count">{count} cards</span>
      </div>
      <p className="widget-abandoned-note">Exercise ended</p>
    </div>
  )
}

/** Script preference modal — mirrors v1's ScriptPreferenceModal. */
function ScriptPreferenceModal({
  prompt,
  currentMode,
  onSelect,
  onDismiss,
}: {
  prompt: ScriptPreferencePrompt
  currentMode: 'native' | 'romanized' | 'both' | null
  onSelect: (mode: 'native' | 'romanized' | 'both') => void
  onDismiss: () => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)

  // Focus trap + Escape dismissal + focus restoration.
  useEffect(() => {
    const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled])'
    const prevFocus = document.activeElement
    const sheet = sheetRef.current
    if (sheet) {
      const first = sheet.querySelector<HTMLElement>(FOCUSABLE)
      first?.focus()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onDismiss()
        return
      }
      if (e.key !== 'Tab') return
      const s = sheetRef.current
      if (!s) return
      const focusable = Array.from(s.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) return
      const firstEl = focusable[0]
      const lastEl = focusable[focusable.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === firstEl) {
          e.preventDefault()
          lastEl.focus()
        }
      } else {
        if (document.activeElement === lastEl) {
          e.preventDefault()
          firstEl.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      if (prevFocus instanceof HTMLElement) prevFocus.focus()
    }
  }, [onDismiss])

  return (
    <div
      className="script-pref-overlay"
      onClick={onDismiss}
      data-testid="script-pref-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="script-pref-heading"
    >
      <div className="script-pref-sheet" onClick={(e) => e.stopPropagation()} data-testid="script-pref-sheet" ref={sheetRef}>
        <h2 className="script-pref-title" id="script-pref-heading">How would you like to see {prompt.lang_name} text?</h2>
        <p className="script-pref-sub">{prompt.romanization_system}</p>
        <div className="script-pref-options">
          <button
            className={`script-pref-option${currentMode === 'native' ? ' script-pref-option-active' : ''}`}
            onClick={() => onSelect('native')}
            data-testid="script-pref-native"
          >
            <span className="script-pref-example">{prompt.example_native}</span>
            <span className="script-pref-label">Characters only</span>
          </button>
          <button
            className={`script-pref-option${currentMode === 'romanized' ? ' script-pref-option-active' : ''}`}
            onClick={() => onSelect('romanized')}
            data-testid="script-pref-romanized"
          >
            <span className="script-pref-example">{prompt.example_roman}</span>
            <span className="script-pref-label">Romanized only</span>
          </button>
          <button
            className={`script-pref-option${currentMode === 'both' ? ' script-pref-option-active' : ''}`}
            onClick={() => onSelect('both')}
            data-testid="script-pref-both"
          >
            <span className="script-pref-example">{prompt.example_native}</span>
            <span className="script-pref-example script-pref-example-roman">{prompt.example_roman}</span>
            <span className="script-pref-label">Both (recommended for beginners)</span>
          </button>
        </div>
        <button className="script-pref-dismiss" onClick={onDismiss}>Not now</button>
      </div>
    </div>
  )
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

/** In-progress session data for a widget (from widget_sessions server message). */
export interface WidgetInProgressData {
  currentItem: number
  answers: Array<{ item_index: number; answer: unknown; is_correct: boolean | null }>
  widgetPayload?: unknown
  messageId?: string
}

/**
 * Render widget items for a single turn — both active (in-progress) and
 * finished (result / abandoned) states.
 *
 * Active rendering matches C (IrisAppV1.tsx): exercises are rendered inline
 * in the conversation bubble, not as floating overlays. The interactive
 * component (FlashcardActive, GenderPickActive, etc.) renders directly.
 *
 * Generated-quiz and conjugation render a card (ChatEntryCard) — the user
 * opens it to get the full-screen activity.
 */
function WidgetHistoryItems({
  widgets,
  send,
  quizProgress,
  onOpenQuiz,
  onOpenRace,
  onOpenConjugation,
  widgetInProgress,
  retakeWidgetIds,
  onRetakeStart,
  onRetakeDone,
  activePronunciationId,
  pronunciationAttemptsMap,
  finishedPronunciationIds,
  onScenePlayStart,
  onScenePlayEnd,
  onSceneLineRevealed,
}: {
  widgets: WidgetRecord[]
  send: (payload: Record<string, unknown>) => void
  quizProgress: Map<string, number>
  onOpenQuiz: (widgetId: string) => void
  onOpenRace?: (widgetId: string) => void
  onOpenConjugation: (widgetId: string) => void
  widgetInProgress?: Map<string, WidgetInProgressData>
  retakeWidgetIds?: Set<string>
  onRetakeStart?: (widgetId: string) => void
  onRetakeDone?: (widgetId: string) => void
  activePronunciationId?: string | null
  pronunciationAttemptsMap?: Map<string, PronunciationAttempt[]>
  finishedPronunciationIds?: Set<string>
  onScenePlayStart?: (getProgress: () => number, cancel: () => void) => void
  onScenePlayEnd?: () => void
  onSceneLineRevealed?: () => void
}) {
  if (!widgets.length) return null
  return (
    <>
      {widgets.map((wt) => {
        const w = wt.widget
        const result = wt.result as Record<string, unknown> | undefined
        if (!w) return null
        // In retake mode, treat the widget as not-yet-completed so the Active
        // component is rendered instead of the Result component.
        const inRetakeMode = retakeWidgetIds?.has(w.widget_id) ?? false
        const effectiveResult = inRetakeMode ? undefined : result
        const isAbandoned = wt.status === 'abandoned' && !inRetakeMode
        const isInProgress = (wt.status === 'in_progress' && !effectiveResult) || inRetakeMode

        if (w.type === 'flashcard-matching') {
          if (isAbandoned && !effectiveResult) {
            const fc = w as FlashcardMatchingWidget
            return <AbandonedExercise key={w.widget_id} widgetClass="fc-widget" title="Flashcards" count={fc.cards.length} />
          }
          if (effectiveResult) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = effectiveResult as any
            return (
              <FlashcardResult
                key={w.widget_id}
                widget={w as FlashcardMatchingWidget}
                cards={r.cards as FlashcardMatchingCardResult[]}
                score={r.score as number}
                total={r.total as number}
                onRetake={() => onRetakeStart?.(w.widget_id)}
              />
            )
          }
          if (isInProgress) {
            // Inline active rendering — mirrors C's FlashcardActive path.
            const inProgress = inRetakeMode ? undefined : widgetInProgress?.get(w.widget_id)
            const fcCards = (w as FlashcardMatchingWidget).cards
            let savedAnswersMap: Map<string, number> | undefined
            if (inProgress?.answers?.length) {
              savedAnswersMap = new Map()
              inProgress.answers.forEach((a) => {
                const card = fcCards[a.item_index]
                if (card) {
                  savedAnswersMap!.set(card.card_id, (a.answer as { selected_index: number }).selected_index)
                }
              })
            }
            const resumeIndex = inProgress?.currentItem ?? 0
            return (
              <FlashcardActive
                key={`${w.widget_id}-${inRetakeMode ? 'retake' : resumeIndex}`}
                widget={w as FlashcardMatchingWidget}
                initialIndex={resumeIndex}
                savedAnswers={savedAnswersMap}
                onSubmit={(answers: FlashcardMatchingAnswer[]) => {
                  answers.forEach((a, i) => {
                    send({ type: 'widget_answer', widget_id: w.widget_id, item_index: i, client_answer_id: newClientAnswerId(), answer: a })
                  })
                  send({ type: 'widget_finish', widget_id: w.widget_id })
                  if (inRetakeMode) onRetakeDone?.(w.widget_id)
                }}
              />
            )
          }
          return null
        }

        if (w.type === 'gender-pick') {
          if (isAbandoned && !effectiveResult) {
            const gp = w as GenderPickWidget
            return <AbandonedExercise key={w.widget_id} widgetClass="gp-widget" title="Gender" count={gp.cards.length} />
          }
          if (effectiveResult) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = effectiveResult as any
            return (
              <GenderPickResult
                key={w.widget_id}
                widget={w as GenderPickWidget}
                cards={r.cards as GenderPickCardResult[]}
                score={r.score as number}
                total={r.total as number}
                xpAward={r.xp_award}
                onRetake={() => onRetakeStart?.(w.widget_id)}
              />
            )
          }
          if (isInProgress) {
            return (
              <GenderPickActive
                key={`${w.widget_id}${inRetakeMode ? '-retake' : ''}`}
                widget={w as GenderPickWidget}
                onSubmit={(answers: GenderPickAnswer[]) => {
                  answers.forEach((a, i) => {
                    send({ type: 'widget_answer', widget_id: w.widget_id, item_index: i, client_answer_id: newClientAnswerId(), answer: a })
                  })
                  send({ type: 'widget_finish', widget_id: w.widget_id })
                  if (inRetakeMode) onRetakeDone?.(w.widget_id)
                }}
              />
            )
          }
          return null
        }

        if (w.type === 'fill-blank') {
          if (isAbandoned && !effectiveResult) {
            const fb = w as FillBlankWidget
            return <AbandonedExercise key={w.widget_id} widgetClass="fb-widget" title="Fill Blank" count={fb.cards.length} />
          }
          if (effectiveResult) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = effectiveResult as any
            return (
              <FillBlankResult
                key={w.widget_id}
                widget={w as FillBlankWidget}
                cards={r.cards as FillBlankCardResult[]}
                score={r.score as number}
                total={r.total as number}
                xpAward={r.xp_award}
                onRetake={() => onRetakeStart?.(w.widget_id)}
              />
            )
          }
          if (isInProgress) {
            return (
              <FillBlankActive
                key={`${w.widget_id}${inRetakeMode ? '-retake' : ''}`}
                widget={w as FillBlankWidget}
                onSubmit={(answers: FillBlankAnswer[]) => {
                  answers.forEach((a, i) => {
                    send({ type: 'widget_answer', widget_id: w.widget_id, item_index: i, client_answer_id: newClientAnswerId(), answer: { typed_answer: (a as unknown as { typed_answer: string }).typed_answer } })
                  })
                  send({ type: 'widget_finish', widget_id: w.widget_id })
                  if (inRetakeMode) onRetakeDone?.(w.widget_id)
                }}
              />
            )
          }
          return null
        }

        if (w.type === 'definition') {
          if (isAbandoned && !effectiveResult) {
            return <AbandonedExercise key={w.widget_id} widgetClass="def-widget" title="Definitions" count={(w as unknown as { cards?: unknown[] }).cards?.length ?? 1} />
          }
          if (effectiveResult) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = effectiveResult as any
            return (
              <DefinitionResult
                key={w.widget_id}
                widget={w as DefinitionWidget}
                cards={r.cards as DefinitionCardResult[]}
                score={r.score as number}
                total={r.total as number}
                onRetake={() => onRetakeStart?.(w.widget_id)}
              />
            )
          }
          if (isInProgress) {
            return (
              <DefinitionActive
                key={`${w.widget_id}${inRetakeMode ? '-retake' : ''}`}
                widget={w as DefinitionWidget}
                onSubmit={(answers: DefinitionAnswer[]) => {
                  answers.forEach((a, i) => {
                    send({ type: 'widget_answer', widget_id: w.widget_id, item_index: i, client_answer_id: newClientAnswerId(), answer: a })
                  })
                  send({ type: 'widget_finish', widget_id: w.widget_id })
                  if (inRetakeMode) onRetakeDone?.(w.widget_id)
                }}
              />
            )
          }
          return null
        }

        if (w.type === 'flashcard-freeform') {
          if (isAbandoned && !effectiveResult) {
            return <AbandonedExercise key={w.widget_id} widgetClass="fcf-widget" title="Translate" count={1} />
          }
          if (effectiveResult) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const r = effectiveResult as any
            return (
              <FlashcardFreeformResult
                key={w.widget_id}
                result={r as FlashcardFreeformResultType}
                xpAward={r.xp_award}
                onRetake={() => onRetakeStart?.(w.widget_id)}
              />
            )
          }
          if (isInProgress) {
            return (
              <FlashcardFreeformActive
                key={`${w.widget_id}${inRetakeMode ? '-retake' : ''}`}
                widget={w as FlashcardFreeformWidget}
                onSubmit={(answer: string) => {
                  send({ type: 'widget_answer', widget_id: w.widget_id, item_index: 0, client_answer_id: newClientAnswerId(), answer: { typed_answer: answer } })
                  send({ type: 'widget_finish', widget_id: w.widget_id })
                  if (inRetakeMode) onRetakeDone?.(w.widget_id)
                }}
              />
            )
          }
          return null
        }

        if (w.type === 'generated-quiz') {
          const qWidget = w as GeneratedQuizWidget
          const qCurrentIdx = quizProgress.get(qWidget.widget_id) ?? 0
          if (isAbandoned && !result) {
            return <AbandonedExercise key={w.widget_id} widgetClass="quiz-widget" title="Quiz" count={qWidget.items.length} />
          }
          // QuizChatEntry — shown for both in-progress and completed quiz.
          // Clicking it opens QuizFullScreen (or QuizResultsScreen if done).
          return (
            <QuizChatEntry
              key={w.widget_id}
              widget={qWidget}
              result={result ? { score: result.score as number, total: result.total as number } : null}
              currentIndex={qCurrentIdx}
              onOpen={() => onOpenQuiz(qWidget.widget_id)}
            />
          )
        }

        if (w.type === 'conjugation') {
          if (isAbandoned && !result) {
            return <AbandonedExercise key={w.widget_id} widgetClass="cj-result-entry" title="Conjugation" count={(w as ConjugationWidget).verbs.length} />
          }
          if (result) {
            return (
              <ConjugationDrillResult
                key={w.widget_id}
                widget={w as ConjugationWidget}
                score={result.score as number}
                total={result.total as number}
              />
            )
          }
          return (
            <ConjugationChatEntry
              key={w.widget_id}
              widget={w as ConjugationWidget}
              onOpen={() => onOpenConjugation(w.widget_id)}
            />
          )
        }

        if (w.type === 'race') {
          if (isAbandoned && !result) {
            const qCount = (w as RaceWidget).questions?.length ?? 25
            return <AbandonedExercise key={w.widget_id} widgetClass="race-widget" title="German Sprint" count={qCount} />
          }
          const raceResult = result
            ? (result as { run?: RaceRunResult }).run ?? null
            : null
          return (
            <RaceChatEntry
              key={w.widget_id}
              widget={w as RaceWidget}
              result={raceResult}
              onOpen={() => onOpenRace?.(w.widget_id)}
            />
          )
        }

        if (w.type === 'pronunciation-check') {
          const pcWidget = w as PronunciationCheckWidget
          const extraAttempts = pronunciationAttemptsMap?.get(pcWidget.widget_id) ?? []
          const baseAttempts = pcWidget.attempts ?? []
          // Live attempts supersede persisted ones when more have arrived
          const attempts = extraAttempts.length > baseAttempts.length ? extraAttempts : baseAttempts
          const isDone =
            finishedPronunciationIds?.has(pcWidget.widget_id) ||
            pcWidget.final_status === 'finished'
          const enrichedWidget: PronunciationCheckWidget = {
            ...pcWidget,
            attempts,
            final_status: isDone ? 'finished' : pcWidget.final_status,
          }
          const isActive = activePronunciationId === pcWidget.widget_id
          return (
            <PronunciationCard
              key={pcWidget.widget_id}
              widget={enrichedWidget}
              isActive={isActive}
              onSkip={() => send({ type: 'pronunciation_skip', widget_id: pcWidget.widget_id })}
            />
          )
        }

        if (w.type === 'character-scene') {
          return (
            <CharacterSceneWidget
              key={w.widget_id}
              widget={w as CharacterSceneWidgetType}
              onScenePlayStart={onScenePlayStart}
              onScenePlayEnd={onScenePlayEnd}
              onLineRevealed={onSceneLineRevealed}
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

/** Error badge — tappable, opens a word-popover with error detail. */
function FailedBadgeChip({
  label, errorDetail, errorHeading,
}: {
  label: string
  errorDetail?: string
  errorHeading?: string
}) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const releaseClaim = useRef<(() => void) | null>(null)

  const closePopover = useCallback(() => {
    setOpen(false)
    releaseClaim.current?.()
    releaseClaim.current = null
  }, [])

  const openPopover = useCallback(() => {
    releaseClaim.current?.()
    releaseClaim.current = claimPopover(closePopover)
    setOpen(true)
  }, [closePopover])

  useEffect(() => () => { releaseClaim.current?.() }, [])

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (anchorRef.current?.contains(e.target as Node)) return
      if (popoverRef.current?.contains(e.target as Node)) return
      closePopover()
    }
    document.addEventListener('click', onDocClick)
    return () => document.removeEventListener('click', onDocClick)
  }, [open, closePopover])

  const pos = usePopoverPosition(open, anchorRef, popoverRef, closePopover, [errorDetail])
  const activityName = label.toLowerCase()

  return (
    <span
      ref={anchorRef}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        padding: '2px 8px', borderRadius: '10px', border: '1px solid #6b4a3a',
        fontSize: '11px', lineHeight: '1.4', color: '#c8784b',
        fontFamily: 'Georgia, serif', userSelect: 'none', whiteSpace: 'nowrap',
        cursor: 'pointer',
      }}
      role="button"
      tabIndex={0}
      aria-label={`${label} failed — tap for details`}
      aria-expanded={open}
      onClick={() => open ? closePopover() : openPopover()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          open ? closePopover() : openPopover()
        }
      }}
    >
      {label}
      {open && createPortal(
        <span
          ref={popoverRef}
          className={`word-popover word-popover-${pos?.placement ?? 'above'}`}
          style={{
            position: 'fixed',
            left: pos?.left ?? -9999,
            top: pos?.top ?? -9999,
            ['--arrow-left' as string]: `${pos?.arrowLeft ?? 0}px`,
          } as React.CSSProperties}
          role="dialog"
          aria-label="Activity error details"
        >
          <p style={{ color: 'var(--err, #c8784b)', margin: '0 0 3px', fontSize: '0.875rem', lineHeight: '1.3' }}>
            {errorHeading ?? `Couldn't create the ${activityName}`}
          </p>
          {errorDetail && (
            <p style={{ color: 'var(--popover-muted, #a8a099)', margin: '0 0 8px', fontSize: '0.8rem', lineHeight: '1.35' }}>
              {errorDetail}
            </p>
          )}
        </span>,
        document.body,
      )}
    </span>
  )
}

/** Render TurnSegment[] as JSX (badges + text with word-hover / translate-swap). */
export function TurnSegments({
  segments: rawSegments,
  lang,
  messageId,
  role,
  cutOff,
}: {
  segments: TurnSegment[]
  lang?: string
  messageId?: string
  role?: 'user' | 'assistant'
  /** Draw the cut-off dash after the last spoken word (TurnRecord.cutOff). */
  cutOff?: boolean
}) {
  let textBlockIndex = 0
  const cut = cutOff ? applyCutDash(rawSegments) : null
  const segments = cut ? cut.segments : rawSegments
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
              <FailedBadgeChip
                label={seg.label}
                errorDetail={seg.error_detail}
                errorHeading={seg.error_heading}
              />
            </div>
          )
        }
        if (seg.type === 'badge-loading') {
          return (
            <div key={i} style={{ display: 'block', margin: '4px 0' }}>
              <span
                aria-label={`${seg.label} loading`}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '5px',
                  padding: '2px 8px', borderRadius: '10px',
                  border: '1px solid #4a453e',
                  fontSize: '11px', lineHeight: '1.4', color: '#a39b8e',
                  fontFamily: 'Georgia, serif', userSelect: 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                <InlineSpinner size={11} />
                {seg.label}
              </span>
            </div>
          )
        }
        // lesson-card segments are rendered outside TurnSegments (at the turn level).
        // Skip here as a defensive guard — they should not appear in this call.
        if (seg.type === 'lesson-card') return null
        // Text segment — wrap in word-hover or translate-swap if lang is set.
        // When a text segment follows a badge, render as a block element so
        // there is clear visual separation between pre-tool and post-tool text
        // (the badge creates a block break but a following inline span would
        // otherwise share the same horizontal flow with no visible gap).
        const blockIndex = textBlockIndex++
        const trailing = cut && cut.at === i ? <CutDash gap={cut.gap} /> : undefined
        const prevSeg = i > 0 ? segments[i - 1] : undefined
        // Whitespace next to a badge is never shown: the badge already breaks
        // the line. The server sends "\n\n" after a tool call, and when no
        // text follows it that drew blank lines and a second translate button.
        let body = seg.text
        if (prevSeg?.type !== 'text') body = body.trimStart()
        if (segments[i + 1]?.type !== 'text') body = body.trimEnd()
        if (!body && !trailing) return null
        const afterBadge = prevSeg !== undefined && (
          prevSeg.type === 'badge' ||
          prevSeg.type === 'badge-cancelled' ||
          prevSeg.type === 'badge-error' ||
          prevSeg.type === 'badge-loading'
        )
        if (lang && lang !== 'auto') {
          if (role === 'assistant' && messageId) {
            return (
              <span key={i} {...(afterBadge ? { style: { display: 'block', marginTop: '2px' } } : {})}>
                <TranslateSwapBlock
                  text={body}
                  lang={lang}
                  messageId={messageId}
                  blockIndex={blockIndex}
                  trailing={trailing}
                />
              </span>
            )
          }
          return (
            <span key={i} {...(afterBadge ? { style: { display: 'block', marginTop: '2px' } } : {})}>
              <WordHoverText text={body} lang={lang} />
              {trailing}
            </span>
          )
        }
        return (
          <span key={i} {...(afterBadge ? { style: { display: 'block', marginTop: '2px' } } : {})}>
            {body}
            {trailing}
          </span>
        )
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
  // Client event log is always active (ring buffer in sessionStorage).

  const store = useConversationStore()
  const activeSpeakerRef = useRef<string>('Iris')

  // Target language (mirrors v1's lang state).
  const [lang, setLang] = useState<string>(user.targetLang?.code ?? 'auto')

  // Error display (mirrors v1's error state).
  const [error, setError] = useState<string | null>(null)

  // Credit balance — fetched on mount, updated via balance_update WS messages.
  // Null while the initial fetch is in flight.
  const [balance, setBalance] = useState<number | null>(null)
  const balanceRef = useRef<number | null>(null)
  balanceRef.current = balance

  useEffect(() => {
    fetch('/api/billing')
      .then((r) => r.json())
      .then((d: unknown) => {
        const data = d as Record<string, unknown>
        if (typeof data.balance === 'number') setBalance(data.balance)
      })
      .catch(() => {/* silent — shell shows nothing while null */})
  }, [])

  // Virtualized chat list (mirrors v1's Virtuoso setup).
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const atBottomRef = useRef(true)
  // Tracks the last seen turns length so we can detect the initial history load
  // (transition from 0 → N) separately from incremental additions.
  const prevTurnsLengthRef = useRef(0)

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
  // On the initial history load (0 → N), always scroll regardless of atBottomRef,
  // mirroring v1 which calls scrollToBottom() directly in the history handler.
  // Also do a secondary scroll ~150 ms later so variable-height widget items
  // settle before we pin to the absolute bottom.
  useEffect(() => {
    const prev = prevTurnsLengthRef.current
    prevTurnsLengthRef.current = store.turns.length
    if (prev === 0 && store.turns.length > 0) {
      // Initial history load — always scroll, bypass atBottomRef.
      // Two passes: immediate + 150ms (widget settle). The former 500ms
      // third pass was a workaround for injectWidgetIntoTurn arriving after
      // the 150ms scroll. Now injectWidgetIntoTurn either inserts a new
      // stub turn (store.turns.length changes → this effect fires again) or
      // is a no-op; a separate widgetInjectedCount effect handles the
      // cases where length doesn't change.
      scrollToBottom()
      const tid = setTimeout(scrollToBottom, 150)
      return () => clearTimeout(tid)
    }
    if (!atBottomRef.current) return
    scrollToBottom()
  }, [store.turns.length, scrollToBottom])

  // Scroll to bottom when widget_sessions injects a widget into an existing
  // turn. injectWidgetIntoTurn increments widgetInjectedCount on each
  // modification. This fires for the case where injection inserts a new
  // widget-only stub (the event that the turns.length effect would miss).
  useEffect(() => {
    if (store.widgetInjectedCount === 0) return
    scrollToBottom()
  }, [store.widgetInjectedCount, scrollToBottom])

  // Audio replay state (mirrors v1 replay/playback).
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null)
  const playbackRef = useRef<PlaybackHandle | null>(null)
  const ttsAudioCacheRef = useRef<Map<string, Blob>>(new Map())

  // Live mode state.
  const [liveActive, setLiveActive] = useState(false)
  // iris-live-webrtc: running tally of the call (timer + hang-up estimates).
  const [liveCallTracker, setLiveCallTracker] = useState<CallTracker | null>(null)
  const liveCallTrackerRef = useRef<CallTracker | null>(null)
  const liveCallBalanceRef = useRef<number | null>(null)
  const [liveStarting, setLiveStarting] = useState(false)
  // iris-live-webrtc: the open ElevenLabs WebRTC session, if any.
  const liveWebrtcRef = useRef<LiveWebrtcHandle | null>(null)
  useEffect(() => () => { liveWebrtcRef.current?.end().catch(() => {}) }, [])
  const [liveCaption, setLiveCaption] = useState('')
  const liveRecorderRef = useRef<LiveRecorder | null>(null)
  // Call mutes. They last for one call: whatever ends it, both switch off.
  const [micMuted, setMicMuted] = useState(false)
  const [soundMuted, setSoundMuted] = useState(false)
  useEffect(() => {
    if (liveActive) return
    setMicMuted(false)
    setSoundMuted(false)
    setVoiceMuted(false)
  }, [liveActive])
  useEffect(() => () => setVoiceMuted(false), [])
  const toggleMicMute = () => {
    const next = !micMuted
    setMicMuted(next)
    liveWebrtcRef.current?.setMicMuted(next)
    liveRecorderRef.current?.setMuted(next)
    if (next) setLiveCaption('')
    appendEvent(next ? 'live_mic_muted' : 'live_mic_unmuted')
  }
  const toggleSoundMute = () => {
    const next = !soundMuted
    setSoundMuted(next)
    liveWebrtcRef.current?.setOutputMuted(next)
    setVoiceMuted(next)
    appendEvent(next ? 'live_sound_muted' : 'live_sound_unmuted')
  }
  // Set to true by the cancel-on-reconnect effect to signal an in-flight
  // enterLive() that it should not send live_start (WS dropped during startup).
  const goLiveCancelledRef = useRef(false)
  // Set to true when mic is acquired but the WS closed before live_start could
  // be sent (iOS audio-session change race).  Cleared when live_start is sent
  // on the reconnected connection.
  const pendingLiveStartRef = useRef(false)
  // Mirrors C (IrisAppV1.tsx:561-563): PCM chunks received from the recorder
  // before the server confirms live_started are queued here and flushed once
  // live_started arrives.  Without this, early chunks reach the DO before
  // liveSTT is set, fall through to the PTT branch, and Scribe returns 400
  // "invalid_audio", which triggers error/done messages that revert the button.
  const liveReadyRef = useRef(false)
  const pendingChunksRef = useRef<ArrayBuffer[]>([])
  const PENDING_CHUNK_CAP = 50 // ~5s of 100ms PCM — mirrors C

  // Mic permission gate: check on every mount — no localStorage cache.
  // On iOS and some browsers the Permissions API may not support 'microphone';
  // in that case fall through to 'granted' so the native getUserMedia prompt
  // handles it at first use rather than blocking the UI.
  const [micPermState, setMicPermState] = useState<'checking' | 'granted' | 'prompt' | 'denied'>('checking')
  // Ref lets the Space-key handler read the latest perm state without
  // adding it to the effect's dependency array (which would re-attach).
  const micPermGrantedRef = useRef(false)
  useEffect(() => {
    micPermGrantedRef.current = micPermState === 'granted'
  }, [micPermState])

  // Text-only mode (text input mock option C). Source of truth is
  // users.text_only_mode via /api/settings, so it follows the account across
  // web and the iOS app. localStorage only seeds the first paint so a
  // text-only user does not see the mic gate flash before the fetch lands.
  // null = not known yet: the mic gate waits for it.
  const textOnlyCacheKey = `iris.textOnlyMode.${user.id}`
  const [textOnlyMode, setTextOnlyModeState] = useState<boolean | null>(() => {
    try {
      const v = localStorage.getItem(textOnlyCacheKey)
      return v === '1' ? true : null
    } catch { return null }
  })
  const textOnlyModeRef = useRef(false)
  useEffect(() => { textOnlyModeRef.current = textOnlyMode === true }, [textOnlyMode])

  // A3 (Apple 5.1.2(i)): AI data-sharing consent. Source of truth is
  // users.ai_consent_version via /api/settings; localStorage only seeds
  // the first paint. null = not known yet; the gate treats unknown as
  // "not consented" so no audio or typed text leaves before acceptance.
  const consentCacheKey = `iris.aiConsent.${user.id}`
  const consentDeclinedCacheKey = `iris.aiConsentDeclined.${user.id}`
  const [aiConsentVersion, setAiConsentVersionState] = useState<number | null>(() => {
    try {
      const v = localStorage.getItem(consentCacheKey)
      return v === null ? null : Number(v)
    } catch { return null }
  })
  const aiConsentVersionRef = useRef<number | null>(aiConsentVersion)
  const setAiConsentVersion = useCallback((v: number | null) => {
    aiConsentVersionRef.current = v
    setAiConsentVersionState(v)
  }, [])
  const [aiConsentDeclined, setAiConsentDeclined] = useState<boolean>(() => {
    try { return localStorage.getItem(consentDeclinedCacheKey) === '1' } catch { return false }
  })
  const [consentScreenOpen, setConsentScreenOpen] = useState(false)
  const [consentBusy, setConsentBusy] = useState(false)
  const [consentError, setConsentError] = useState<string | null>(null)
  // The voice/chat action that opened the screen; runs after Accept.
  type ConsentAction =
    | { kind: 'talk' } | { kind: 'live' } | { kind: 'enable-mic' }
    | { kind: 'text'; text: string }
  const pendingConsentActionRef = useRef<ConsentAction | null>(null)
  // Gate for every action that sends the learner's voice or text to a
  // third-party AI. Returns true when the action may proceed; otherwise
  // opens the disclosure screen and remembers the action for Accept.
  const requireAiConsent = useCallback((action: ConsentAction): boolean => {
    if (hasAiConsent(aiConsentVersionRef.current)) return true
    pendingConsentActionRef.current = action
    setConsentError(null)
    setConsentScreenOpen(true)
    return false
  }, [])

  // Lock body scroll while the consent screen is open (mic-gate pattern).
  useEffect(() => {
    if (!consentScreenOpen) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prevOverflow }
  }, [consentScreenOpen])
  useEffect(() => {
    let cancelled = false
    fetch('/api/settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: unknown) => {
        if (cancelled) return
        const settings = d as { text_only_mode?: unknown; ai_consent_version?: unknown } | null
        const on = !!(settings && settings.text_only_mode === true)
        setTextOnlyModeState(on)
        try { localStorage.setItem(textOnlyCacheKey, on ? '1' : '0') } catch { /* private mode */ }
        const v = typeof settings?.ai_consent_version === 'number' ? settings.ai_consent_version : 0
        setAiConsentVersion(v)
        try { localStorage.setItem(consentCacheKey, String(v)) } catch { /* private mode */ }
      })
      // Fetch failed: fall back to voice (the gate's "Type instead" still works).
      .catch(() => { if (!cancelled) setTextOnlyModeState((v) => v ?? false) })
    return () => { cancelled = true }
  }, [textOnlyCacheKey, consentCacheKey, setAiConsentVersion])

  // Consent comes before the mic-permission gate: no point asking for the
  // microphone before the learner accepted AI data sharing.
  const micGateVisible =
    micPermState !== 'checking' && micPermState !== 'granted' && textOnlyMode === false
    && hasAiConsent(aiConsentVersion)

  // Lock document scroll while the mic gate is visible.
  // On iOS Safari a touch-drag on a position:fixed overlay propagates to
  // scroll containers behind it. The only reliable fix is:
  //  1. overflow:hidden on body (stops window scroll)
  //  2. non-passive touchmove preventDefault on the overlay element itself
  //     (stops iOS from delivering the scroll gesture to any container)
  const micGateOverlayRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!micGateVisible) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const el = micGateOverlayRef.current
    const handleTouchMove = (e: TouchEvent) => { e.preventDefault() }
    el?.addEventListener('touchmove', handleTouchMove, { passive: false })

    return () => {
      document.body.style.overflow = prevOverflow
      el?.removeEventListener('touchmove', handleTouchMove)
    }
  }, [micGateVisible])

  useEffect(() => {
    if (!navigator.permissions) {
      setMicPermState('granted')
      return
    }
    let result: PermissionStatus | null = null
    navigator.permissions.query({ name: 'microphone' as PermissionName })
      .then((r) => {
        result = r
        setMicPermState(r.state as 'granted' | 'prompt' | 'denied')
        r.onchange = () => {
          setMicPermState(r.state as 'granted' | 'prompt' | 'denied')
        }
      })
      .catch(() => setMicPermState('granted'))
    return () => {
      if (result) result.onchange = null
    }
  }, [])

  const handleEnableMic = useCallback(async () => {
    if (!requireAiConsent({ kind: 'enable-mic' })) return
    // Must be sync before any await — iOS loses gesture context otherwise.
    unlockAudioPlayback()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((t) => t.stop())
      setMicPermState('granted')
    } catch {
      setMicPermState('denied')
    }
  }, [])

  // Conjugation drill fullscreen state.
  const [conjugationOpenId, setConjugationOpenId] = useState<string | null>(null)

  // Race mode fullscreen state.
  const [raceOpenId, setRaceOpenId] = useState<string | null>(null)

  // Quiz fullscreen state (mirrors v1).
  const [quizOpenId, setQuizOpenId] = useState<string | null>(null)
  const [quizProgress, setQuizProgress] = useState<Map<string, number>>(new Map())
  const [quizClientResults, setQuizClientResults] = useState<Map<string, GeneratedQuizItemResult[]>>(new Map())
  const [quizLastAnswers, setQuizLastAnswers] = useState<Map<string, GeneratedQuizItemAnswer[]>>(new Map())
  const [quizSaveMap, setQuizSaveMap] = useState<Map<string, 'saving' | 'saved' | 'error'>>(new Map())
  const quizSaveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const [quizPerItemResults, setQuizPerItemResults] = useState<Map<string, Map<string, PerItemServerResult>>>(new Map())
  const [quizSubmittedIds, setQuizSubmittedIds] = useState<Set<string>>(new Set())
  // Widgets currently in in-place retake mode (non-quiz widget types).
  // When a widget_id is in this set, render the Active component even if a
  // result exists. Cleared when the retake onSubmit fires.
  const [retakeWidgetIds, setRetakeWidgetIds] = useState<Set<string>>(new Set())
  // Ref to the pending grade retry function registered by QuizFullScreen.
  // Called on WebSocket reconnect to re-send translate answers pending grading.
  const pendingGradeRetryRef = useRef<(() => void) | null>(null)

  // Widget in-progress resume state (from widget_sessions server message).
  // Mirrors v1's widgetInProgress — carries saved answers + current item for reconnect.
  const [widgetInProgress, setWidgetInProgress] = useState<Map<string, WidgetInProgressData>>(new Map())

  // Pronunciation check state.
  // activePronunciationId: widget_id of the check the DO is routing audio to.
  const [activePronunciationId, setActivePronunciationId] = useState<string | null>(null)
  // Per-widget accumulated attempts (arrive via pronunciation_result WS messages).
  const [pronunciationAttemptsMap, setPronunciationAttemptsMap] = useState<Map<string, PronunciationAttempt[]>>(new Map())
  // Track finished checks (do not show skip after all_good).
  const [finishedPronunciationIds, setFinishedPronunciationIds] = useState<Set<string>>(new Set())
  // Ref for access inside stopTalk closure without stale state.
  const activePronunciationIdRef = useRef<string | null>(null)
  activePronunciationIdRef.current = activePronunciationId

  // Character-scene playback state: whether a scene is currently playing.
  const [isScenePlaying, setIsScenePlaying] = useState(false)
  // Refs for the scene cancel callback and progress getter (set by CharacterSceneWidget).
  const sceneCancelRef = useRef<(() => void) | null>(null)
  const sceneProgressGetterRef = useRef<(() => number) | null>(null)
  // Ref to the cancel button DOM node (to animate --p via rAF).
  const sceneCancelBtnRef = useRef<HTMLButtonElement | null>(null)
  // rAF ID for the fill-animation loop.
  const sceneRafRef = useRef<number>(0)

  // Start/end callbacks passed down to CharacterSceneWidget.
  const onScenePlayStart = useCallback((getProgress: () => number, cancel: () => void) => {
    sceneProgressGetterRef.current = getProgress
    sceneCancelRef.current = cancel
    setIsScenePlaying(true)
  }, [])
  const onScenePlayEnd = useCallback(() => {
    sceneProgressGetterRef.current = null
    sceneCancelRef.current = null
    setIsScenePlaying(false)
    cancelAnimationFrame(sceneRafRef.current)
  }, [])

  // Scroll to bottom when a CharacterScene line is revealed (each line grows the
  // item in-place; Virtuoso followOutput only fires on new list items).
  const onSceneLineRevealed = useCallback(() => {
    if (!atBottomRef.current) return
    requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
    })
  }, [])

  // rAF loop: update --p on the cancel button while a scene plays.
  useEffect(() => {
    if (!isScenePlaying) {
      cancelAnimationFrame(sceneRafRef.current)
      return
    }
    const tick = () => {
      const btn = sceneCancelBtnRef.current
      const getP = sceneProgressGetterRef.current
      if (btn && getP) {
        btn.style.setProperty('--p', `${getP().toFixed(1)}%`)
      }
      sceneRafRef.current = requestAnimationFrame(tick)
    }
    sceneRafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(sceneRafRef.current)
  }, [isScenePlaying])

  // New transcript-native scene playback (iris-character-scenes weblab).
  // The cancel button uses CSS animation (Addendum C): --cs-total-ms + .cs-cancel--filling.
  // The rAF loop above is for the legacy CharacterSceneWidget only.
  const transcriptSceneCancelBtnRef = useRef<HTMLButtonElement | null>(null)
  const { startScene, cancelScene, speakingLineId, isSlowMode, toggleSlow, isLoading: sceneLoading } =
    useScenePlayback({
      onPlayStart: (totalMs, _cancel) => {
        setIsScenePlaying(true)
        const btn = transcriptSceneCancelBtnRef.current
        if (btn) {
          btn.style.setProperty('--cs-total-ms', `${totalMs}ms`)
          btn.classList.add('cs-cancel--filling')
        }
      },
      onPlayEnd: () => {
        setIsScenePlaying(false)
        const btn = transcriptSceneCancelBtnRef.current
        if (btn) {
          btn.classList.remove('cs-cancel--filling')
          btn.style.removeProperty('--cs-total-ms')
        }
      },
    })

  // handleScene — wired to onScene from useWebSocket.
  // Creates transcript turns from the scene event and starts playback.
  // The turns are already in D1 (server wrote them before sending the event);
  // we reflect them into the client store here.
  const handleScene = useCallback((scene: SceneEventPayload) => {
    if (!isCharacterScenesEnabled(user.features)) return
    // Build SceneLineData[] for the playback hook.
    const lines = scene.lines.map((l) => ({
      line_id: l.line_id,
      speaker_id: l.speaker_id,
      text_de: l.text_de,
      text_en: l.text_en,
      audio_url: l.audio_url,
      clip_duration_ms: l.clip_duration_ms,
    }))
    startScene(lines)
  }, [user.features, startScene])

  // Timer state (Karl timer — from DO timer_config/timer_start/timer_stop).
  const [timerEnabled, setTimerEnabled] = useState(false)
  const [timerDuration, setTimerDuration] = useState(5000)
  const [timerActive, setTimerActive] = useState(false)

  // Script preference state (from DO script_preference_prompt).
  const [scriptMode, setScriptMode] = useState<'native' | 'romanized' | 'both' | null>(null)
  const [scriptPrompt, setScriptPrompt] = useState<ScriptPreferencePrompt | null>(null)
  const [scriptDisplayOpen, setScriptDisplayOpen] = useState(false)

  // Word study view state (mirrors v1) — opened when user taps "Learn more"
  // in the word popover or the popover's add icon.
  const [wordStudyDef, setWordStudyDef] = useState<WordDefinition | null>(null)

  // Register word study callback so popover "Learn more" / add-icon open the full view.
  useEffect(() => {
    registerWordStudyCallback((def) => setWordStudyDef(def))
  }, [])

  // C14: Quest notice state — inline notices anchored to the turn that was
  // last in the transcript when the notice fired (see client/quest-notices.ts).
  const [questNotices, setQuestNotices] = useState<QuestNotice[]>(() => loadQuestNotices(user.id))
  const addQuestNotice = (noticeType: 'completed' | 'failed', text: string) => {
    const turns = useConversationStore.getState().turns
    const afterTurnId = turns.length > 0 ? turns[turns.length - 1].id : null
    setQuestNotices((prev) => {
      const next = [...prev, { key: `quest-${noticeType}-${Date.now()}`, noticeType, text, afterTurnId }]
      saveQuestNotices(user.id, next)
      return next
    })
  }
  // iris-live-webrtc Q5: "Call ended" notice, same style and anchoring as
  // a quest notice; CallEndedNotice fetches its numbers by call id.
  const addCallEndedNotice = (callId: string) => {
    const turns = useConversationStore.getState().turns
    const afterTurnId = turns.length > 0 ? turns[turns.length - 1].id : null
    setQuestNotices((prev) => {
      if (prev.some((n) => n.callId === callId)) return prev
      const next = [...prev, { key: `call-ended-${callId}`, noticeType: 'call-ended' as const, text: '', callId, afterTurnId }]
      saveQuestNotices(user.id, next)
      return next
    })
  }
  // The server's last message id at hang-up: history's id for that spot.
  const anchorCallEndedNotice = (callId: string, messageId: string) => {
    setQuestNotices((prev) => {
      const i = prev.findIndex((n) => n.callId === callId)
      if (i < 0 || prev[i].afterMessageId === messageId) return prev
      const next = [...prev]
      next[i] = { ...next[i], afterMessageId: messageId }
      saveQuestNotices(user.id, next)
      return next
    })
  }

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
  const { send, sendBinary, wsRef } = useWebSocket({
    // A3: the DO refused audio/text for lack of consent (stale page or
    // version bump). Show the current disclosure before anything else.
    onConsentRequired: () => {
      setAiConsentVersion(0)
      setConsentError(null)
      setConsentScreenOpen(true)
    },
    url: '/api/voice-v2',
    queue,
    activeSpeakerRef,
    onLiveStarted: () => {
      appendEvent('live_active')
      // Drain chunks that piled up during the handshake gap, then mark ready.
      // Mirrors C (IrisAppV1.tsx:1131-1139).
      const ws = wsRef.current
      if (ws && ws.readyState === WebSocket.OPEN) {
        for (const chunk of pendingChunksRef.current) ws.send(chunk)
      }
      pendingChunksRef.current = []
      liveReadyRef.current = true
      setLiveActive(true)
      setLiveStarting(false)
    },
    // iris-gemini-live: Gemini heard the learner over Iris; cut her audio at once.
    onLiveInterrupted: () => { stopActivePlayback() },
    onLiveWebrtcEnd: (reason: string, afterMs: number) => {
      // iris-live-webrtc unit 2: Iris has said why (out of credits); hang up.
      setTimeout(() => {
        const h = liveWebrtcRef.current
        if (!h) return
        liveWebrtcRef.current = null
        appendEvent('live_closed', { reason, detail: 'webrtc' })
        h.end().catch(() => { /* already closed */ })
        setLiveActive(false)
        setLiveStarting(false)
        setLiveCaption('')
      }, afterMs)
    },
    onLiveClosed: (reason?: string, detail?: Record<string, unknown>) => {
      appendEvent('live_closed', {
        reason: (reason as string | undefined) ?? '',
        detail: (detail?.detail as string | undefined) ?? '',
      })
      liveReadyRef.current = false
      pendingChunksRef.current = []
      setLiveActive(false)
      setLiveStarting(false)
      setLiveCaption('')
      liveRecorderRef.current?.stop()
      liveRecorderRef.current = null
    },
    onLiveCaption: (text) => {
      // Show live STT captions. Barge-in: stop Iris's TTS audio when user
      // speaks, but keep her full text message visible. Mirrors C
      // (IrisAppV1.tsx:1126-1129).
      setLiveCaption(text)
      if (isBargeinEnabled(user.features)) stopActivePlayback()
    },
    onError: (msg) => setError(msg),
    onTimerConfig: (enabled, durationMs) => {
      setTimerEnabled(enabled)
      setTimerDuration(durationMs)
    },
    onTimerStart: () => setTimerActive(true),
    onTimerStop: () => setTimerActive(false),
    onScriptPrompt: (prompt) => setScriptPrompt(prompt),
    onQuestCompleted: (questName) => addQuestNotice('completed', questName),
    onQuestFailed: (reason) => addQuestNotice('failed', reason),
    onWidgetResult: (widgetId, result) => {
      // Clear save timer for this quiz — server confirmed the result.
      const saveTimer = quizSaveTimers.current.get(widgetId)
      if (saveTimer) {
        clearTimeout(saveTimer)
        quizSaveTimers.current.delete(widgetId)
      }
      setQuizSaveMap((m) => { const n = new Map(m); n.set(widgetId, 'saved'); return n })
      // Also update client results with server items (may include 'almost' upgrades).
      if (result.items) {
        setQuizClientResults((m) => {
          const n = new Map(m)
          n.set(widgetId, result.items as GeneratedQuizItemResult[])
          return n
        })
      }
    },
    onWidgetItemGraded: (data: WidgetItemGradedMsg) => {
      if (!data.grading_data?.verdict) return
      const verdict = data.grading_data.verdict as 'correct' | 'almost' | 'wrong' | 'error'
      // Look up item_id from the store to key the result.
      const turns = useConversationStore.getState().turns
      for (let i = turns.length - 1; i >= 0; i--) {
        const turn = turns[i]
        if (turn.role !== 'assistant') continue
        const wt = turn.widgets.find((w) => w.widget?.widget_id === data.widget_id)
        if (!wt) continue
        const quiz = wt.widget as GeneratedQuizWidget
        const item = quiz.items?.[data.item_index]
        if (!item) continue
        const itemId = item.item_id
        const perItem: PerItemServerResult = {
          verdict,
          wrong_token_start: data.grading_data.wrong_token_start,
          wrong_token_end: data.grading_data.wrong_token_end,
          replacement: data.grading_data.replacement,
          reason: data.grading_data.reason,
          also_correct: data.grading_data.also_correct as string | undefined,
        }
        setQuizPerItemResults((m) => {
          const n = new Map(m)
          const inner = new Map(n.get(data.widget_id) ?? [])
          inner.set(itemId, perItem)
          n.set(data.widget_id, inner)
          return n
        })

        // Mirror C (IrisAppV1.tsx ~line 951): when "almost", also mark the
        // item in the widget's committed result so the results screen shows
        // "almost" immediately (before widget_result arrives, or after a
        // reconnect where the result is already in the turn).
        if (verdict === 'almost') {
          const store = useConversationStore.getState()
          const allTurns = store.turns
          for (let j = allTurns.length - 1; j >= 0; j--) {
            const t2 = allTurns[j]
            if (t2.role !== 'assistant') continue
            const wtIdx = t2.widgets.findIndex((w) => w.widget?.widget_id === data.widget_id)
            if (wtIdx === -1) continue
            const wt2 = t2.widgets[wtIdx]
            if (!wt2.result) break  // no result yet — nothing to merge into
            const result = wt2.result as GeneratedQuizResult
            const updatedItems = (result.items ?? []).map((it) => {
              if (it.item_id !== itemId) return it
              if (it.kind !== 'fill-blank' && it.kind !== 'freeform') return it
              return {
                ...it,
                almost: true,
                correct: false,
                wrong_token_start: data.grading_data!.wrong_token_start,
                wrong_token_end: data.grading_data!.wrong_token_end,
                replacement: data.grading_data!.replacement,
                reason: data.grading_data!.reason,
              }
            })
            useConversationStore.setState((s) => {
              const updatedTurns = s.turns.map((t3, idx) => {
                if (idx !== j) return t3
                const updatedWidgets = t3.widgets.map((w3, wi) => {
                  if (wi !== wtIdx) return w3
                  return { ...w3, result: { ...result, items: updatedItems } }
                })
                return { ...t3, widgets: updatedWidgets }
              })
              return { turns: updatedTurns }
            })
            break
          }
        }

        break
      }
    },
    onWidgetSessions: (sessions) => {
      // Seed quiz progress from server resume data (mirrors C's widget_sessions handler).
      setQuizProgress((m) => {
        const n = new Map(m)
        for (const s of sessions) {
          if (s.session_type === 'generated-quiz') n.set(s.widget_id, s.current_item)
        }
        return n
      })
      // A quiz with every item answered that is still in progress lost its
      // widget_finish (app closed or socket down). Finish it so the score is
      // stored and the card shows it. quiet: Iris does not talk about it now.
      // A quiz submitted on this page is resent by QuizResultsScreen's path.
      for (const s of sessions) {
        if (s.session_type !== 'generated-quiz' || quizSubmittedIds.has(s.widget_id)) continue
        const items = (s.widget_payload as { items?: unknown[] } | undefined)?.items
        if (items?.length && new Set(s.answers.map((a) => a.item_index)).size >= items.length) {
          send({ type: 'widget_finish', widget_id: s.widget_id, quiet: true })
        }
      }
      // Store in-progress resume data for inline exercise rendering.
      setWidgetInProgress((m) => {
        const n = new Map(m)
        for (const s of sessions) {
          n.set(s.widget_id, {
            currentItem: s.current_item,
            answers: s.answers,
            widgetPayload: s.widget_payload,
            messageId: s.message_id,
          })
        }
        return n
      })
    },
    // iOS blob-fallback: mirrors C's done handler → playBlob(audio) path.
    // Fired when done arrives but no audio was streamed (hasStreamedAudio=false)
    // yet rawChunks exist — AudioContext was suspended when chunks arrived
    // (iOS getUserMedia can re-suspend it on some versions).
    onBlobFallback: (blob: Blob) => {
      const store = useConversationStore.getState()
      store.send({ type: 'tts_play_start', speakerName: activeSpeakerRef.current });
      (async () => {
        try {
          const handle = await playBlob(blob)
          await handle.done
        } catch {
          // iOS may still reject — silent fallback; the turn text is already shown.
        } finally {
          store.send({ type: 'tts_drained' })
          queue.resetForNextTurn()
        }
      })()
    },
    onPttCaptionStarted: () => {
      // Flush any PCM chunks that piled up during the STT session open.
      // Mirrors the live mode live_started / pendingChunksRef flush pattern.
      const ws = wsRef.current
      if (ws && ws.readyState === WebSocket.OPEN) {
        for (const chunk of pttCaptionChunksRef.current) ws.send(chunk)
      }
      pttCaptionChunksRef.current = []
      pttCaptionReadyRef.current = true
    },
    onConnected: () => {
      // Re-send any translate answer that was pending a grade when the
      // socket dropped. The DO has a fresh session and needs to re-grade.
      pendingGradeRetryRef.current?.()
    },
    onBalanceUpdate: (newBalance: number) => {
      setBalance(newBalance)
    },
    onPronunciationStarted: (widgetId) => {
      setActivePronunciationId(widgetId)
    },
    onPronunciationResult: (widgetId, attempt, error) => {
      if (error) {
        console.warn('[iris] pronunciation scoring error:', error)
        return
      }
      setPronunciationAttemptsMap((m) => {
        const n = new Map(m)
        const existing = n.get(widgetId) ?? []
        n.set(widgetId, [...existing, attempt])
        return n
      })
    },
    onPronunciationComplete: (widgetId) => {
      setFinishedPronunciationIds((s) => new Set([...s, widgetId]))
      setActivePronunciationId((cur) => (cur === widgetId ? null : cur))
    },
    onPronunciationSkipped: (widgetId) => {
      setActivePronunciationId((cur) => (cur === widgetId ? null : cur))
    },
    onScene: handleScene,
  })

  // PTT recording state.
  const recorderRef = useRef<Recorder | null>(null)
  const [recording, setRecording] = useState(false)

  // PTT captions — realtime Scribe session runs alongside the batch Recorder
  // while the button is held. Mirrors the live mode pendingChunksRef pattern:
  // PCM chunks are buffered until ptt_caption_started ack arrives, then flushed.
  // Batch transcript (Recorder blob) is unaffected — it captures everything.
  const pttLiveRecorderRef = useRef<LiveRecorder | null>(null)
  const pttCaptionReadyRef = useRef(false)
  const pttCaptionChunksRef = useRef<ArrayBuffer[]>([])
  const PTT_CAPTION_CHUNK_CAP = 50 // ~5s of 100ms PCM — mirrors live mode

  const cancelActivity = useCallback(() => {
    send({ type: 'activity_cancel' })
  }, [send])

  const startTalk = useCallback(async () => {
    // Guard: prevent re-entrant start. On iOS, touchstart synthesizes a
    // mousedown event after touchend fires — without this guard, startTalk
    // would run twice, overwrite recorderRef, and send a second duplicate
    // blob that creates an extra user bubble and shatters Iris's reply.
    // Belt-and-suspenders alongside e.preventDefault() on onTouchStart.
    if (recorderRef.current) return
    // A3: no microphone before AI data-sharing consent.
    if (!requireAiConsent({ kind: 'talk' })) return
    // Must be SYNC before any await — iOS forgets the gesture across
    // microtask boundaries. Matches C's startTalk (IrisAppV1.tsx ~L1286).
    unlockAudioPlayback()
    // Always stop active TTS playback when the user presses the talk button.
    // Pressing the button is an explicit user action — no weblab gate needed.
    // The state machine allows Speaking → Listening for mid-speech barge-in
    // so the turn proceeds correctly even when audio was mid-stream.
    // (Live-mode barge-in in onLiveCaption remains separately gated.)
    stopActivePlayback()
    setError(null)
    appendEvent('ptt_start')
    store.send({ type: 'startTalk' })
    setRecording(true)
    setLiveCaption('')
    recorderRef.current = new Recorder()
    try {
      await recorderRef.current.start()
    } catch (err) {
      // Mic refused or unavailable (browsers without the Permissions API
      // never showed the gate). Undo the turn and show the gate in its
      // denied state, which offers "Type instead" (never a dead end).
      recorderRef.current = null
      setRecording(false)
      store.send({ type: 'cancelTalk' })
      setMicPermState('denied')
      console.warn('[iris] mic start failed:', err)
      return
    }
    // PTT captions: start a LiveRecorder for realtime Scribe captions alongside
    // the batch Recorder. Reuse the stream already open by the Recorder to avoid
    // a second getUserMedia on iOS (which would trigger another audio-session
    // change and briefly drop the WebSocket).
    // Buffering mirrors live mode: chunks are queued until ptt_caption_started
    // ack arrives, then flushed.
    pttCaptionReadyRef.current = false
    pttCaptionChunksRef.current = []
    const pttLR = new LiveRecorder()
    pttLiveRecorderRef.current = pttLR
    const sharedStream = recorderRef.current.getStream() ?? undefined
    pttLR.start((chunk: ArrayBuffer) => {
      if (!pttCaptionReadyRef.current) {
        const q = pttCaptionChunksRef.current
        q.push(chunk)
        if (q.length > PTT_CAPTION_CHUNK_CAP) q.shift()
        return
      }
      sendBinary(chunk)
    }, sharedStream).then(() => {
      // Mic is open — tell the DO to open the realtime STT session for captions.
      send({ type: 'ptt_caption_start' })
    }).catch((err) => {
      // Caption recorder failed — not critical; batch PTT still works.
      // ptt_caption_recorder_error not in event enum; drop silently.
      pttLiveRecorderRef.current = null
      pttCaptionReadyRef.current = false
      pttCaptionChunksRef.current = []
    })
  }, [store, user.features, sendBinary, send])

  const stopTalk = useCallback(async () => {
    // iOS 17+ doesn't always count touchstart as activation — re-unlock here
    // (touchend / mouseup) to be safe; idempotent. Must be SYNC before any
    // await. Matches C's stopTalk (IrisAppV1.tsx ~L1306).
    unlockAudioPlayback()
    // Stop PTT captions before sending the batch blob so the DO switches off
    // pttCaptionMode before the blob binary frame arrives. JSON messages and
    // binary frames on a single WS are ordered, so ptt_caption_stop is
    // guaranteed to arrive before the blob.
    pttLiveRecorderRef.current?.stop()
    pttLiveRecorderRef.current = null
    pttCaptionReadyRef.current = false
    pttCaptionChunksRef.current = []
    send({ type: 'ptt_caption_stop' })
    setLiveCaption('')
    store.send({ type: 'stopTalk' })
    setRecording(false)
    const rec = recorderRef.current
    if (!rec) return
    recorderRef.current = null
    // When a pronunciation check is active, give the recorder an extra 250ms
    // to capture the tail of the spoken audio before stopping.
    if (activePronunciationIdRef.current) {
      await new Promise<void>((r) => setTimeout(r, 250))
    }
    const blob = await rec.stop()
    if (blob) {
      const buf = await blob.arrayBuffer()
      appendEvent('ptt_blob_sent', { bytes: buf.byteLength })
      sendBinary(buf)
    }
  }, [store, sendBinary, send])

  const cancelTalk = useCallback(() => {
    // Stop PTT captions on cancel.
    pttLiveRecorderRef.current?.stop()
    pttLiveRecorderRef.current = null
    pttCaptionReadyRef.current = false
    pttCaptionChunksRef.current = []
    send({ type: 'ptt_caption_stop' })
    setLiveCaption('')
    appendEvent('ptt_cancel')
    store.send({ type: 'cancelTalk' })
    setRecording(false)
    recorderRef.current?.stop().catch(() => {/* ignore */})
    recorderRef.current = null
    send({ type: 'cancel' })
  }, [store, send])

  const enterLive = useCallback(async () => {
    if (liveActive || liveStarting) return
    // A3: no microphone (PCM or WebRTC) before AI data-sharing consent.
    if (!requireAiConsent({ kind: 'live' })) return
    appendEvent('live_start')
    // Must be SYNC before any await — iOS loses gesture context otherwise.
    // Matches C's enterLive (IrisAppV1.tsx ~L1320).
    unlockAudioPlayback()
    setError(null)
    setLiveStarting(true)
    setLiveCaption('')
    // iris-live-webrtc T1: ElevenLabs owns mic, echo cancellation, turn-
    // taking and Iris's voice over WebRTC. The DO still runs each turn, so
    // transcript, reply text and widgets keep arriving on the WebSocket.
    if (isLiveWebrtcEnabled(user.features)) {
      try {
        liveWebrtcRef.current = await startLiveWebrtc({
          onConnect: () => {
            const tracker = createCallTracker()
            liveCallTrackerRef.current = tracker
            liveCallBalanceRef.current = balanceRef.current
            setLiveCallTracker(tracker)
            appendEvent('live_active')
            setLiveActive(true)
            setLiveStarting(false)
          },
          onEnd: (reason) => {
            appendEvent('live_closed', { reason, detail: 'webrtc' })
            liveWebrtcRef.current = null
            liveCallTrackerRef.current = null
            setLiveCallTracker(null)
            setLiveActive(false)
            setLiveStarting(false)
            setLiveCaption('')
          },
          onMode: (mode) => liveCallTrackerRef.current?.speaking(mode === 'speaking'),
          onVoiceActivity: () => liveCallTrackerRef.current?.activity(),
          onCorrection: (original, corrected) => {
            appendEvent('live_reply_cut', { original_len: original.length, corrected_len: corrected.length })
            send({ type: 'live_webrtc_correction', original, corrected })
          },
          onCallEnded: (callId) => {
            // Estimates for the notice, from the tally kept during the call.
            // Reply credits are the balance drop since connect (Claude per
            // reply; the call minutes are only charged at settle).
            const tracker = liveCallTrackerRef.current
            if (tracker) {
              const start = liveCallBalanceRef.current
              const now = balanceRef.current
              const replyCredits = start !== null && now !== null ? start - now : 0
              setCallEstimate(callId, tracker.finish(replyCredits))
              liveCallTrackerRef.current = null
              setLiveCallTracker(null)
            }
            addCallEndedNotice(callId)
          },
        })
      } catch (err) {
        appendEvent('live_closed', { reason: 'webrtc_start_error', detail: (err as Error)?.message ?? '' })
        liveWebrtcRef.current = null
        setLiveStarting(false)
        setError((err as Error)?.message === 'billing_blocked'
          ? "You've run out of credits. Visit Billing to top up."
          : 'Could not start live mode')
        throw err
      }
      return
    }
    goLiveCancelledRef.current = false  // reset any stale cancellation from prior tap
    liveReadyRef.current = false
    pendingChunksRef.current = []
    const lr = new LiveRecorder()
    liveRecorderRef.current = lr
    try {
      // Mirror C (IrisAppV1.tsx ~L1355-1380): acquire mic BEFORE sending
      // live_start to the server.  Sending first means live_start travels on
      // whatever WS connection exists at tap time; if iOS audio-session change
      // then drops that WS during getUserMedia, the server-side STT session
      // starts on a dead connection and live_started / live_closed races the
      // client into a bad state.  Sending after ensures the STT session opens
      // on the connection the client will actually use.
      //
      // Hold PCM chunks until live_started: the recorder emits immediately,
      // but the server cannot accept them until its STT session is open.
      // Without holding, early chunks hit the DO's PTT branch (liveSTT=null),
      // Scribe returns 400 "invalid_audio", and error/done messages revert the
      // button.  Mirrors C's pendingChunksRef pattern (IrisAppV1.tsx:1364-1374).
      await lr.start((chunk: ArrayBuffer) => {
        const ws = wsRef.current
        if (!ws || ws.readyState !== WebSocket.OPEN) return
        if (!liveReadyRef.current) {
          const queue = pendingChunksRef.current
          queue.push(chunk)
          if (queue.length > PENDING_CHUNK_CAP) queue.shift()
          return
        }
        ws.send(chunk)
      })
      // If a WS drop happened during start(), the cancel-on-reconnect effect
      // already fired (setting goLiveCancelledRef.current = true,
      // liveStarting = false, etc.).  Don't send live_start in that case.
      if (goLiveCancelledRef.current) {
        lr.stop()
        liveRecorderRef.current = null
        return
      }
      // Guard: WS may have closed during getUserMedia (iOS audio-session
      // change drops the socket) before the React reconnect effect fires and
      // sets goLiveCancelledRef.  Sending live_start on a closed socket throws
      // InvalidStateError and reverts the button silently.
      // If WS is open: send immediately.  If not: set pendingLiveStartRef so
      // the status effect auto-sends on the reconnected connection.
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        send({ type: 'live_start' })
      } else {
        pendingLiveStartRef.current = true
      }
    } catch (err) {
      // Mic access denied or AudioWorklet failure. Undo the pending start.
      // Mirrors C's enterLive catch (IrisAppV1.tsx ~L1342-1347).
      const name = (err as Error)?.name ?? ''
      appendEvent('live_closed', { reason: 'gum_error', detail: name })
      liveRecorderRef.current?.stop()
      liveRecorderRef.current = null
      setLiveStarting(false)
      // Say what happened: a refused mic opens the mic gate (as hold to
      // talk does), anything else shows the error banner.
      if (name === 'NotAllowedError' || name === 'SecurityError') setMicPermState('denied')
      else setError('Could not start live mode')
      // No live_stop needed here — live_start was not sent yet.
      throw err
    }
  }, [liveActive, liveStarting, send, user.features])

  const exitLive = useCallback(() => {
    appendEvent('live_exit')
    if (liveWebrtcRef.current) {
      const h = liveWebrtcRef.current
      liveWebrtcRef.current = null
      h.end().catch(() => { /* already closed */ })
      setLiveActive(false)
      setLiveStarting(false)
      setLiveCaption('')
      return
    }
    send({ type: 'live_stop' })
    liveRecorderRef.current?.stop()
    liveRecorderRef.current = null
    liveReadyRef.current = false
    pendingChunksRef.current = []
    setLiveActive(false)
    setLiveStarting(false)
    setLiveCaption('')
  }, [send])

  // Drop live mode on reconnect — mirrors C (IrisAppV1.tsx:1272-1281).
  // The worker's upstream STT session is per-connection, so when the WS drops
  // the server-side live session is gone. Keeping liveActive=true would leave
  // the client stuck in live mode with no server session behind it.
  //
  // BUG FIX (d197e90 regression): deps must be [status] only. Including
  // liveStarting caused the effect to fire on every go-live tap. On iPhone,
  // getUserMedia triggers an iOS audio-session change that briefly drops the
  // WebSocket (network-audio interaction). The drop fires store.send(disconnect)
  // → status='Reconnecting' in the same render where liveStarting just became
  // true → effect fires → cancels every live-mode start. The fix: effect only
  // runs when status changes; liveActive/liveStarting are read via always-
  // current refs so the effect sees the latest values without being deps.
  //
  // AUTO-RETRY FIX: when WS drops during go-live STARTUP (liveStarting=true,
  // liveActive=false), the previous behavior fully cancelled and required a
  // fresh tap. On iOS the WS drops on every first getUserMedia call (audio-
  // session change), so the button always reverted. New behavior:
  //   • WS drops while liveActive  → cancel completely as before.
  //   • WS drops while liveStarting (not yet live) → keep the recorder running,
  //     let pendingLiveStartRef signal that live_start should be sent as soon
  //     as the WS reconnects (status transitions to Idle).
  const { status } = store.machineState
  const liveActiveRef = useRef(liveActive)
  const liveStartingRef = useRef(liveStarting)
  liveActiveRef.current = liveActive
  liveStartingRef.current = liveStarting
  useEffect(() => {
    // A WebRTC live session (iris-live-webrtc) does not ride on the
    // WebSocket, so a WS reconnect must not end it.
    if (liveWebrtcRef.current) return
    if (status === 'Reconnecting' || status === 'Connecting') {
      if (liveActiveRef.current) {
        // Was in live mode — the STT session is gone; cancel completely.
        goLiveCancelledRef.current = true
        pendingLiveStartRef.current = false
        liveRecorderRef.current?.stop()
        liveRecorderRef.current = null
        liveReadyRef.current = false
        pendingChunksRef.current = []
        setLiveActive(false)
        setLiveStarting(false)
        setLiveCaption('')
      } else if (liveStartingRef.current) {
        // Mic is being (or was just) acquired but no server session yet.
        // Keep the recorder running; live_start will be sent on reconnect.
        // live_defer_start_on_reconnect not in event enum — no-op
        // goLiveCancelledRef stays false — enterLive() will reach the
        // pendingLiveStartRef branch instead of the cancel branch.
      }
      // PTT captions: when WS drops, the DO's pttSTT is gone. Stop the
      // pttLiveRecorder so stale PCM doesn't go to the new connection's batch
      // path on reconnect. The batch Recorder keeps running (local, no WS needed);
      // the blob will be sent normally after the user releases.
      if (pttLiveRecorderRef.current) {
        pttLiveRecorderRef.current.stop()
        pttLiveRecorderRef.current = null
        pttCaptionReadyRef.current = false
        pttCaptionChunksRef.current = []
        // Note: liveCaption is cleared in the live-mode branch above when
        // liveActive was true. For PTT mode (liveActive=false), clear it here.
        if (!liveActiveRef.current) setLiveCaption('')
      }
    } else if (status === 'Idle') {
      // WS connected or reconnected.  Always (re)send live_start if liveStarting,
      // regardless of whether pendingLiveStartRef is set.
      //
      // Why: live_start may have been sent on the previous WS before it dropped.
      // The DO's onConnect() closed the ElevenLabs session and incremented
      // liveSessionGeneration — it does NOT send live_closed, so the client
      // button stays in "starting..." state.  We must send a fresh live_start
      // so the DO opens a new STT session on the new connection.
      if (liveStartingRef.current) {
        pendingLiveStartRef.current = false
        send({ type: 'live_start' })
      }
    }
  }, [status, send])  // deps: status + send (send is ref-stable, won't cause re-runs)

  // Page visibility log — fires on tab hide/show, iOS backgrounding, etc.
  useEffect(() => {
    const onVis = () => appendEvent('visibility', { hidden: document.hidden })
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // sessionStorage-backed event log survives page hide; no flush needed.

  // Release mic on component unmount — mirrors C cleanup (IrisAppV1.tsx:1264-1265).
  // Without this, navigating away while in live mode leaves the mic open.
  // Also stop the PTT caption LiveRecorder if the user navigates away while
  // holding the button.
  useEffect(() => {
    return () => {
      liveRecorderRef.current?.stop()
      pttLiveRecorderRef.current?.stop()
    }
  }, [])

  // V12: Exit live mode when quiz fullscreen opens.
  // liveStarting is intentionally NOT in deps — including it caused a
  // regression where tapping "go live" while a quiz was open (or while
  // widget_sessions re-opened the quiz on reconnect) would immediately
  // call exitLive() in the same render cycle as setLiveStarting(true),
  // reverting the button to "go live" before the mic was even acquired.
  // We read liveStartingRef.current to get the current value without
  // making it a dependency.
  useEffect(() => {
    if (quizOpenId && (liveActive || liveStartingRef.current)) {
      exitLive()
    }
  }, [quizOpenId, liveActive, exitLive])  // eslint-disable-line react-hooks/exhaustive-deps

  // Exit live mode when conjugation drill opens. Same rationale as quiz effect above.
  useEffect(() => {
    if (conjugationOpenId && (liveActive || liveStartingRef.current)) {
      exitLive()
    }
  }, [conjugationOpenId, liveActive, exitLive])  // eslint-disable-line react-hooks/exhaustive-deps

  // No exercise opens by itself: the learner taps its card in the chat
  // (Start quiz, Continue, Review or Start drill).

  // Race mode opens only when the user taps RaceChatEntry; no auto-open.

  // Spacebar PTT shortcut (desktop) — mirrors v1 keyboard handling.
  useEffect(() => {
    let spaceHeld = false
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (textOnlyModeRef.current) return  // text-only mode: no push-to-talk
      if (!micPermGrantedRef.current) return  // mic gate is showing — block shortcut
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      // Block Space shortcut when user is out of credits.
      if (balanceRef.current !== null && isOutOfCredits(balanceRef.current)) return
      e.preventDefault()
      if (spaceHeld) return
      spaceHeld = true
      startTalk().catch(console.error)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      if (textOnlyModeRef.current) return  // text-only mode: no push-to-talk
      if (!micPermGrantedRef.current) return  // mic gate is showing — block shortcut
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

  // The talk button is enabled in Speaking state so the user can barge-in:
  // press the button mid-speech to stop Iris and start a new turn.
  const disabled = status === 'Thinking' || status === 'ActivityPreparing'
  // True when the user has fewer credits than the preflight minimum.
  const creditBlocked = balance !== null && isOutOfCredits(balance)

  // Text-only mode switch (Settings) and "Type instead" (mic gate).
  // Saves to D1 via /api/settings and tells the live DO so Iris stops
  // auto-speaking replies at once. A failed save reverts the switch.
  const setTextOnlyMode = useCallback((on: boolean) => {
    const prev = textOnlyModeRef.current
    setTextOnlyModeState(on)
    try { localStorage.setItem(textOnlyCacheKey, on ? '1' : '0') } catch { /* private mode */ }
    if (on && liveActive) exitLive()
    send({ type: 'text_only_mode', enabled: on })
    fetch('/api/settings', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text_only_mode: on }),
    })
      .then((r) => { if (!r.ok) throw new Error(`settings ${r.status}`) })
      .catch(() => {
        setTextOnlyModeState(prev)
        try { localStorage.setItem(textOnlyCacheKey, prev ? '1' : '0') } catch { /* private mode */ }
        send({ type: 'text_only_mode', enabled: prev })
        setError('Could not save text-only mode. Check your connection and try again.')
      })
  }, [textOnlyCacheKey, liveActive, exitLive, send])

  // Re-sync text-only mode on every (re)connect: the DO reads D1 only on its
  // first connect, and a toggle made while the socket was down is not sent.
  const prevStatusRef = useRef(status)
  useEffect(() => {
    const prev = prevStatusRef.current
    prevStatusRef.current = status
    if (status === 'Idle' && (prev === 'Connecting' || prev === 'Reconnecting') && textOnlyMode !== null) {
      send({ type: 'text_only_mode', enabled: textOnlyMode })
    }
  }, [status, textOnlyMode, send])

  // A typed turn: the DO's text_input path (same runTurn as a spoken turn,
  // minus STT). Returns false when the turn cannot start, keeping the draft.
  const sendTypedTurn = useCallback((text: string): boolean => {
    if (useConversationStore.getState().machineState.status !== 'Idle') return false
    // A3: typed text goes to Anthropic — same consent as voice.
    if (!requireAiConsent({ kind: 'text', text })) return false
    unlockAudioPlayback()
    setError(null)
    store.send({ type: 'sendText' })
    send({ type: 'text_input', text })
    return true
  }, [send, store, requireAiConsent])

  // A3: Accept stores the decision server-side, then runs the action that
  // opened the screen. unlockAudioPlayback stays SYNC in the tap so iOS
  // keeps the gesture for the pending mic action across the POST await.
  const acceptAiConsent = useCallback(async () => {
    unlockAudioPlayback()
    setConsentBusy(true)
    setConsentError(null)
    try {
      const r = await fetch('/api/consent/ai', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'accept', version: AI_CONSENT_VERSION }),
      })
      if (!r.ok) throw new Error(`consent post ${r.status}`)
      setAiConsentVersion(AI_CONSENT_VERSION)
      setAiConsentDeclined(false)
      try {
        localStorage.setItem(consentCacheKey, String(AI_CONSENT_VERSION))
        localStorage.removeItem(consentDeclinedCacheKey)
      } catch { /* private mode */ }
      setConsentScreenOpen(false)
      // Refresh the DO's cached version from D1 (it re-reads, not trusts).
      send({ type: 'ai_consent', version: AI_CONSENT_VERSION })
      const p = pendingConsentActionRef.current
      pendingConsentActionRef.current = null
      if (p?.kind === 'talk') startTalk().catch(console.error)
      else if (p?.kind === 'live') enterLive().catch(console.error)
      else if (p?.kind === 'text') sendTypedTurn(p.text)
      else if (p?.kind === 'enable-mic') handleEnableMic().catch(console.error)
    } catch {
      setConsentError('Could not save your choice. Check your connection and try again.')
    } finally {
      setConsentBusy(false)
    }
  }, [send, startTalk, enterLive, sendTypedTurn, handleEnableMic, consentCacheKey, consentDeclinedCacheKey, setAiConsentVersion])

  // A3: Decline is local-first — voice and chat stay off even if the log
  // call fails. The footer offers a way back to the disclosure.
  const declineAiConsent = useCallback(() => {
    fetch('/api/consent/ai', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'decline', version: AI_CONSENT_VERSION }),
    }).catch(() => { /* the decline stands locally regardless */ })
    pendingConsentActionRef.current = null
    setAiConsentDeclined(true)
    try { localStorage.setItem(consentDeclinedCacheKey, '1') } catch { /* private mode */ }
    setConsentScreenOpen(false)
  }, [consentDeclinedCacheKey])

  const textComposer = (
    <TextComposer
      onSend={sendTypedTurn}
      busy={status !== 'Idle' || !!quizOpenId || !!conjugationOpenId}
      creditBlocked={creditBlocked}
    />
  )
  // Scene playback and activity prep keep their cancel controls.
  const showTextComposer =
    textOnlyMode === true && !isScenePlaying && !liveActive && status !== 'ActivityPreparing'

  // Footer matches C (IrisAppV1) DOM structure exactly: left button + right button.
  // In live mode: LiveCallControls (mute mic, mute sound, end call).
  // During activity prep: left = "preparing activity…" (mic-preparing), right = "cancel".
  // During scene playback: left = cancel pill that fills orange with progress (cs-cancel).
  // Otherwise: left = hold-to-talk, right = "go live" / "starting…".
  const talkButton = (
    <>
      {/* Left button */}
      {isScenePlaying ? (
        <button
          ref={(el) => {
            sceneCancelBtnRef.current = el
            transcriptSceneCancelBtnRef.current = el
          }}
          className="mic cs-cancel"
          onClick={() => {
            // Cancel legacy CharacterSceneWidget scene if active.
            sceneCancelRef.current?.()
            cancelAnimationFrame(sceneRafRef.current)
            // Cancel new transcript-native scene if active.
            cancelScene()
          }}
          aria-label="Cancel the scene"
        >
          cancel
        </button>
      ) : liveActive ? null : status === 'ActivityPreparing' ? (
        <button
          className="mic mic-preparing"
          disabled
          aria-label="Preparing activity, please wait"
        >
          preparing activity…
        </button>
      ) : (
        <button
          data-testid="v2-talk-button"
          className={`mic mic-${micClass(status)}`}
          onMouseDown={() => { startTalk().catch(console.error) }}
          onTouchStart={(e) => { e.preventDefault(); startTalk().catch(console.error) }}
          onMouseUp={() => { if (recording) stopTalk().catch(console.error) }}
          onTouchEnd={(e) => { e.preventDefault(); if (recording) stopTalk().catch(console.error) }}
          onMouseLeave={() => { if (recording) cancelTalk() }}
          disabled={disabled || !!quizOpenId || !!conjugationOpenId || creditBlocked}
          aria-label={recording ? 'Release to send' : creditBlocked ? 'Hold to talk (out of credits)' : 'Hold to talk'}
          title={quizOpenId ? 'Mic paused while quiz is open' : conjugationOpenId ? 'Mic paused while drill is open' : creditBlocked ? 'Top up to talk' : undefined}
        >
          {status === 'Idle' && (activePronunciationId ? 'hold to say it' : 'hold to talk')}
          {status === 'Listening' && 'listening…'}
          {status === 'Thinking' && 'thinking…'}
          {status === 'Speaking' && 'speaking…'}
          {status !== 'Idle' && status !== 'Listening' && status !== 'Thinking'
            && status !== 'Speaking' && 'connecting…'}
        </button>
      )}
      {/* Right button, or the call controls while live */}
      {liveActive ? (
        <LiveCallControls
          micMuted={micMuted}
          soundMuted={soundMuted}
          onToggleMic={toggleMicMute}
          onToggleSound={toggleSoundMute}
          onEnd={exitLive}
          tracker={liveCallTracker}
        />
      ) : status === 'ActivityPreparing' ? (
        <button
          className="live-toggle"
          onClick={cancelActivity}
          title="Cancel activity generation"
        >
          cancel
        </button>
      ) : (
        <button
          className="live-toggle"
          onClick={() => { enterLive().catch(console.error) }}
          disabled={
            creditBlocked ||
            !!quizOpenId ||
            !!conjugationOpenId ||
            liveStarting ||
            status === 'Connecting' ||
            status === 'Reconnecting' ||
            status === 'Error' ||
            (status !== 'Idle' && status !== 'Speaking')
          }
          title={creditBlocked ? 'Top up to go live' : quizOpenId || conjugationOpenId ? 'Go live paused while exercise is open' : 'Start live call (continuous mic, server VAD)'}
        >
          {liveStarting ? 'starting…' : 'go live'}
        </button>
      )}
    </>
  )

  // A3: after Decline, voice and chat are off (text chat also goes to a
  // third-party AI, so text mode is not a consent-free fallback). The
  // footer says why and opens the disclosure again on tap.
  const consentDeclinedFooter = (
    <button
      type="button"
      className="live-toggle ai-consent-review"
      data-testid="ai-consent-review"
      onClick={() => {
        pendingConsentActionRef.current = null
        setConsentError(null)
        setConsentScreenOpen(true)
      }}
      title="Voice and chat need AI data sharing. Review the disclosure."
    >
      AI sharing declined — review
    </button>
  )
  const consentBlocksFooter = aiConsentDeclined && !hasAiConsent(aiConsentVersion)

  return (
    <IrisAppShell
      user={user}
      signOut={signOut}
      lang={lang}
      onLangChange={(code) => {
        setLang(code)
        setError(null)
        store.loadHistory([])
        // Notices from the previous language's chat stay stored but only show
        // when their anchor turn is on screen again.
        setQuestNotices((prev) => prev.map((n) => ({ ...n, restored: true })))
        const meta = findLanguage(code)
        if (code === 'auto') {
          send({ type: 'language', code: 'auto' })
        } else if (meta) {
          send({ type: 'language', code: meta.code, name: meta.name, english: meta.english })
        }
      }}
      footer={consentBlocksFooter ? consentDeclinedFooter : showTextComposer ? textComposer : talkButton}
      textOnlyMode={textOnlyMode}
      onTextOnlyChange={setTextOnlyMode}
      onSpeedChange={(speed) => send({ type: 'tts_speed', speed })}
      onHelpStart={(slug, title) => send({ type: 'help_start', slug, title })}
      balance={balance}
    >
      {/* Status indicator — read by voice e2e harness */}
      <span
        data-testid="v2-status"
        style={{ display: 'none' }}
        aria-hidden="true"
      >
        {status}
      </span>

      {/* Widget overlay removed — exercises now render inline in history turns,
          matching C (IrisAppV1). WidgetHistoryItems handles both active (in-progress)
          and finished (result/abandoned) states for all widget types. */}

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
      <SurfaceErrorBoundary label="chat">
      <DevCrashTrigger />
      {(() => {
        // Build display items: completed turns + optional partial / live-caption.
        type DisplayItem =
          | { type: 'turn'; key: string; turn: typeof store.turns[number] }
          | { type: 'live-caption'; key: string }
          | { type: 'streaming'; key: string }
          | { type: 'quest-notice'; key: string; noticeType: 'completed' | 'failed' | 'call-ended'; text: string; callId?: string }

        // C14: Quest notices sit directly after the turn they were anchored
        // to when they fired, so later turns land below them.
        const items: DisplayItem[] = interleaveQuestNotices(store.turns, questNotices, (turn) => {
          const hasText = turn.segments.some((s) => s.type !== 'text' || s.text.trim() !== '')
          const hasWidgets = turn.widgets && turn.widgets.length > 0
          return hasText || !!hasWidgets
        }).map((entry): DisplayItem =>
          entry.kind === 'turn'
            ? { type: 'turn' as const, key: entry.turn.id, turn: entry.turn }
            : { type: 'quest-notice' as const, key: entry.notice.key, noticeType: entry.notice.noticeType, text: entry.notice.text, callId: entry.notice.callId },
        )

        if (liveCaption) {
          items.push({ type: 'live-caption', key: '__live-caption__' })
        }
        if (store.liveTurn) {
          items.push({ type: 'streaming', key: '__streaming__' })
        }

        const emptyHint = (() => {
          if (!isMultiLanguageEnabled(user.features)) return 'Hold the button (or Space) and say something.'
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
                          cutOff={lt.cutOff === true}
                        />
                      </div>
                    </div>
                  </div>
                )
              }

              // C14: Quest notices — inline after the conversation.
              if (item.type === 'quest-notice' && item.noticeType === 'call-ended' && item.callId) {
                return (
                  <div style={{ paddingBottom: pb }}>
                    <CallEndedNotice
                      callId={item.callId}
                      onAnchor={(messageId) => anchorCallEndedNotice(item.callId!, messageId)}
                    />
                  </div>
                )
              }
              if (item.type === 'quest-notice') {
                return (
                  <div style={{ paddingBottom: pb }}>
                    <div className={`quest-notice-inline${item.noticeType === 'completed' ? ' quest-notice-inline-complete' : ''}`}>
                      {item.noticeType === 'completed' ? `Quest complete: ${item.text}` : `Quest failed: ${item.text}`}
                    </div>
                  </div>
                )
              }

              // item.type === 'turn'
              const turn = item.turn

              // --- Transcript-native scene turns (iris-character-scenes weblab) ---
              // __scene_start__ → SceneBar with slow toggle + replay
              // lena/max/sophie  → SceneLineTurnBubble per character
              // __scene_end__   → no DOM output (gap only)
              if (turn.characterId === '__scene_end__') {
                return <div style={{ paddingBottom: pb }} />
              }
              if (turn.characterId === '__scene_start__') {
                const startBlock = turn.rawBlocks?.find((b) => b.type === 'scene_start')
                if (startBlock && startBlock.type === 'scene_start') {
                  return (
                    <div style={{ paddingBottom: pb }}>
                      <SceneBar
                        block={startBlock}
                        isSlowMode={isSlowMode}
                        onToggleSlow={toggleSlow}
                        onReplayAll={() => {
                          // Collect all scene lines from sibling turns in the store.
                          // The store already has them as rawBlocks on the per-line turns.
                          const allTurns = useConversationStore.getState().turns
                          const sceneId = startBlock.scene_id
                          const lines = allTurns
                            .filter((t) =>
                              ['lena', 'max', 'sophie'].includes(t.characterId ?? '') &&
                              (t.rawBlocks?.some((b) => b.type === 'scene_line' && b.scene_id === sceneId))
                            )
                            .flatMap((t) =>
                              (t.rawBlocks ?? [])
                                .filter((b): b is import('../shared/types/widgets').SceneLineBlock => b.type === 'scene_line')
                                .map((b) => ({
                                  line_id: b.line_id,
                                  speaker_id: (t.characterId ?? b.scene_id) as 'lena' | 'max' | 'sophie',
                                  text_de: b.text_de,
                                  text_en: b.text_en,
                                  audio_url: b.audio_url,
                                  clip_duration_ms: b.clip_duration_ms,
                                }))
                            )
                          if (lines.length > 0) startScene(lines)
                        }}
                        isLoading={sceneLoading}
                      />
                    </div>
                  )
                }
              }
              if (
                turn.characterId === 'lena' ||
                turn.characterId === 'max' ||
                turn.characterId === 'sophie'
              ) {
                const lineBlock = turn.rawBlocks?.find((b) => b.type === 'scene_line')
                if (lineBlock && lineBlock.type === 'scene_line') {
                  const speakerId = turn.characterId as 'lena' | 'max' | 'sophie'
                  return (
                    <div style={{ paddingBottom: pb }}>
                      <SceneLineTurnBubble
                        block={lineBlock}
                        speakerId={speakerId}
                        speakerName={SCENE_SPEAKER_NAMES[speakerId] ?? speakerId}
                        isSpeaking={speakingLineId === lineBlock.line_id}
                      />
                    </div>
                  )
                }
              }

              // Separate lesson-card segments from regular text/badge segments.
              // Lesson cards render as full-width bubbles outside the .text div
              // (same pattern as fc-widget), so the outer turn container is
              // transparent when only a lesson card is present.
              const lessonCards = turn.segments.filter(
                (s): s is Extract<typeof s, { type: 'lesson-card' }> => s.type === 'lesson-card',
              )
              const textSegments = turn.segments.filter((s) => s.type !== 'lesson-card')
              const hasText = textSegments.some((s) => s.type !== 'text' || s.text.trim() !== '')
              const hasWidgets = turn.widgets && turn.widgets.length > 0
              const hasReplayable = (hasText || lessonCards.length > 0) && Boolean(turn.id)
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
                        {hasReplayable && (
                          <PlayButton
                            playing={playingTurnId === turn.id}
                            label={playingTurnId === turn.id ? 'Pause audio' : 'Play audio'}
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
                                  // POST /api/tts — moved from GET for CSRF protection
                                  const r = await fetch('/api/tts', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ message_id: turn.id }),
                                  })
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
                          />
                        )}
                      </span>
                    )}
                    {turn.role === 'user' && (
                      <span className="turn-speaker">You</span>
                    )}
                    {hasText && (
                      <div className="text">
                        <TurnSegments
                          segments={textSegments}
                          lang={lang}
                          messageId={turn.id}
                          role={turn.role}
                          cutOff={turn.role === 'assistant' && turn.cutOff === true}
                        />
                      </div>
                    )}
                    {/* Grammar lesson cards — rendered as full-width bubbles like widgets */}
                    {lessonCards.map((seg, i) => (
                      <LessonCard key={i} card={seg} />
                    ))}
                    {/* C11: Romanization display (second line) */}
                    {turn.romanization && (
                      <div className="text text-romanization">{turn.romanization}</div>
                    )}
                    {hasWidgets && (
                      <WidgetHistoryItems
                        widgets={turn.widgets}
                        send={send}
                        quizProgress={quizProgress}
                        onOpenQuiz={(widgetId) => {
                          const idx = loadProgress(widgetId)
                          setQuizProgress((m) => { const n = new Map(m); n.set(widgetId, idx); return n })
                          setQuizOpenId(widgetId)
                        }}
                        onOpenRace={(widgetId) => setRaceOpenId(widgetId)}
                        onOpenConjugation={(widgetId) => setConjugationOpenId(widgetId)}
                        widgetInProgress={widgetInProgress}
                        retakeWidgetIds={retakeWidgetIds}
                        onRetakeStart={(widgetId) => setRetakeWidgetIds((s) => new Set([...s, widgetId]))}
                        onRetakeDone={(widgetId) => setRetakeWidgetIds((s) => { const n = new Set(s); n.delete(widgetId); return n })}
                        activePronunciationId={activePronunciationId}
                        pronunciationAttemptsMap={pronunciationAttemptsMap}
                        finishedPronunciationIds={finishedPronunciationIds}
                        onScenePlayStart={onScenePlayStart}
                        onScenePlayEnd={onScenePlayEnd}
                        onSceneLineRevealed={onSceneLineRevealed}
                      />
                    )}
                  </div>
                </div>
              )
            }}
          />
        )
      })()}
      </SurfaceErrorBoundary>

      {/* Conjugation drill fullscreen overlay */}
      <SurfaceErrorBoundary label="conjugation-drill">
      {conjugationOpenId && (() => {
        const turns = store.turns
        for (let ti = turns.length - 1; ti >= 0; ti--) {
          const turn = turns[ti]
          if (turn.role !== 'assistant') continue
          for (const wt of turn.widgets) {
            if (wt.widget?.widget_id !== conjugationOpenId) continue
            if (wt.widget.type !== 'conjugation') continue
            const cjWidget = wt.widget as ConjugationWidget
            const cjResult = wt.result as Record<string, unknown> | undefined
            // If already completed, close the overlay
            if (cjResult) {
              setConjugationOpenId(null)
              return null
            }
            return (
              <ConjugationDrillActive
                key={cjWidget.widget_id}
                widget={cjWidget}
                xpAward={null}
                onSubmit={(answers: ConjugationAnswer[]) => {
                  answers.forEach((ans, i) => {
                    send({
                      type: 'widget_answer',
                      widget_id: cjWidget.widget_id,
                      item_index: i,
                      client_answer_id: newClientAnswerId(),
                      answer: { verb_id: ans.verb_id, typed_forms: ans.typed_forms },
                    })
                  })
                  send({ type: 'widget_finish', widget_id: cjWidget.widget_id })
                  setConjugationOpenId(null)
                }}
                onClose={() => {
                  send({ type: 'widget_cancel', widget_id: cjWidget.widget_id, reason: 'user_closed' })
                  setConjugationOpenId(null)
                }}
              />
            )
          }
        }
        return null
      })()}
      </SurfaceErrorBoundary>

      {/* Race mode fullscreen overlay (iris-race-mode weblab gate) */}
      {raceOpenId && (() => {
        const turns = store.turns
        for (let ti = turns.length - 1; ti >= 0; ti--) {
          const turn = turns[ti]
          if (turn.role !== 'assistant') continue
          for (const wt of turn.widgets) {
            if (wt.widget?.widget_id !== raceOpenId) continue
            if (wt.widget.type !== 'race') continue
            const raceWidget = wt.widget as RaceWidget
            // If result already in, close the overlay.
            if (wt.result) {
              setRaceOpenId(null)
              return null
            }
            return (
              <RaceErrorBoundary key={raceWidget.widget_id} onClose={() => setRaceOpenId(null)}>
                <RaceModeActive
                  widget={raceWidget}
                  onFinish={(result: RaceFinishResult) => {
                    send({
                      type: 'race_finish',
                      widget_id: raceWidget.widget_id,
                      score: result.score,
                      finished: result.finished,
                      time_ms: result.time_ms,
                    })
                    setRaceOpenId(null)
                  }}
                  onClose={() => {
                    send({ type: 'widget_cancel', widget_id: raceWidget.widget_id, reason: 'user_closed' })
                    setRaceOpenId(null)
                  }}
                />
              </RaceErrorBoundary>
            )
          }
        }
        return null
      })()}

      {/* O2: Timer countdown (timed quests — Karl) */}
      {timerEnabled && (
        <div className="timer-container">
          <TimerCountdown
            duration={timerDuration}
            active={timerActive}
            onTimeout={() => {
              setTimerActive(false)
              send({ type: 'timeout' })
            }}
          />
        </div>
      )}

      {/* S16: Script preference modal (first-time prompt for romanization languages) */}
      {scriptPrompt && (
        <ScriptPreferenceModal
          prompt={scriptPrompt}
          currentMode={scriptMode}
          onSelect={(mode) => {
            setScriptMode(mode)
            setScriptPrompt(null)
            send({ type: 'script_preference_set', mode })
          }}
          onDismiss={() => setScriptPrompt(null)}
        />
      )}
      {scriptDisplayOpen && scriptPrompt && (
        <ScriptPreferenceModal
          prompt={scriptPrompt}
          currentMode={scriptMode}
          onSelect={(mode) => {
            setScriptMode(mode)
            setScriptDisplayOpen(false)
            send({ type: 'script_preference_set', mode })
          }}
          onDismiss={() => setScriptDisplayOpen(false)}
        />
      )}

      {/* W7+W8: Quiz fullscreen overlay */}
      <SurfaceErrorBoundary label="quiz">
      {quizOpenId && (() => {
        const turns = store.turns
        for (let ti = turns.length - 1; ti >= 0; ti--) {
          const turn = turns[ti]
          if (turn.role !== 'assistant') continue
          for (const wt of turn.widgets) {
            if (wt.widget?.widget_id !== quizOpenId) continue
            if (wt.widget.type !== 'generated-quiz') continue
            const qWidget = wt.widget as GeneratedQuizWidget
            const qResult = wt.result as Record<string, unknown> | undefined
            const clientResults = quizClientResults.get(qWidget.widget_id)
            const saveState = quizSaveMap.get(qWidget.widget_id)

            const handleRetakeSave = () => {
              const lastAnswers = quizLastAnswers.get(qWidget.widget_id) ?? []
              setQuizSaveMap((m) => { const n = new Map(m); n.set(qWidget.widget_id, 'saving'); return n })
              const prevTimer = quizSaveTimers.current.get(qWidget.widget_id)
              if (prevTimer) clearTimeout(prevTimer)
              const saveTimer = setTimeout(() => {
                setQuizSaveMap((m) => {
                  const cur = m.get(qWidget.widget_id)
                  if (cur === 'saving') { const n = new Map(m); n.set(qWidget.widget_id, 'error'); return n }
                  return m
                })
                quizSaveTimers.current.delete(qWidget.widget_id)
              }, 12000)
              quizSaveTimers.current.set(qWidget.widget_id, saveTimer)
              lastAnswers.forEach((a, i) => {
                send({ type: 'widget_answer', widget_id: qWidget.widget_id, item_index: i, client_answer_id: `${qWidget.widget_id}-${i}`, answer: a })
              })
              send({ type: 'widget_finish', widget_id: qWidget.widget_id })
            }

            if (clientResults) {
              const displayItems = qResult ? (qResult.items as GeneratedQuizItemResult[]) : clientResults
              const displayScore = computeQuizScore(displayItems)
              // When qResult is available the server has confirmed the result.
              // The Zustand store update (setWidgetResult) fires synchronously
              // before the React-batched setQuizSaveMap update, so qResult can
              // be set while saveState is still 'saving'. Treat that as 'saved'
              // to match C's behaviour where both updates land in the same render.
              const effectiveSaveState = qResult
                ? (saveState === 'saving' ? 'saved' : saveState)
                : saveState
              return (
                <QuizResultsScreen
                  key={`results-${qWidget.widget_id}`}
                  widget={qWidget}
                  items={displayItems}
                  score={displayScore}
                  total={displayItems.length}
                  saveState={effectiveSaveState}
                  onRetrySave={effectiveSaveState === 'error' ? handleRetakeSave : undefined}
                  work_on={(qResult as unknown as GeneratedQuizResult | undefined)?.work_on}
                  xpAward={(qResult as Record<string, unknown> | undefined)?.xp_award as unknown as never}
                  exitLabel="Back to chat"
                  widgetId={qWidget.widget_id}
                  language={lang !== 'auto' ? lang : undefined}
                  onRetake={() => {
                    // onRetake is only called when widgetId is NOT set (ProgressPage
                    // path). With widgetId set, QuizResultsScreen handles retake
                    // in-place and never calls this callback.
                  }}
                  onClose={() => {
                    setQuizClientResults((m) => { const n = new Map(m); n.delete(qWidget.widget_id); return n })
                    setQuizSaveMap((m) => { const n = new Map(m); n.delete(qWidget.widget_id); return n })
                    setQuizOpenId(null)
                  }}
                />
              )
            }

            if (qResult) {
              return (
                <QuizResultsScreen
                  key={qWidget.widget_id}
                  widget={qWidget}
                  items={qResult.items as GeneratedQuizItemResult[]}
                  score={qResult.score as number}
                  total={qResult.total as number}
                  work_on={(qResult as unknown as GeneratedQuizResult)?.work_on}
                  xpAward={(qResult as Record<string, unknown>)?.xp_award as unknown as never}
                  exitLabel="Back to chat"
                  widgetId={qWidget.widget_id}
                  language={lang !== 'auto' ? lang : undefined}
                  onRetake={() => {
                    // Handled in-place by QuizResultsScreen when widgetId is set.
                  }}
                  onClose={() => setQuizOpenId(null)}
                />
              )
            }

            if (quizSubmittedIds.has(qWidget.widget_id)) {
              return (
                <QuizResultsSkeleton
                  key={`skeleton-${qWidget.widget_id}`}
                  widget={qWidget}
                  onClose={() => setQuizOpenId(null)}
                />
              )
            }

            return (
              <QuizFullScreen
                key={qWidget.widget_id}
                widget={qWidget}
                initialIndex={quizProgress.get(qWidget.widget_id) ?? 0}
                perItemResults={quizPerItemResults.get(qWidget.widget_id)}
                onRegisterPendingRetry={(fn) => { pendingGradeRetryRef.current = fn }}
                onAnswer={(answer, itemIndex) => {
                  send({ type: 'widget_answer', widget_id: qWidget.widget_id, item_index: itemIndex, client_answer_id: `${qWidget.widget_id}-${itemIndex}`, answer })
                }}
                onComplete={(answers) => {
                  const clientRes = buildClientResults(qWidget, answers)
                  setQuizClientResults((m) => { const n = new Map(m); n.set(qWidget.widget_id, clientRes); return n })
                  setQuizLastAnswers((m) => { const n = new Map(m); n.set(qWidget.widget_id, answers); return n })
                  setQuizSaveMap((m) => { const n = new Map(m); n.set(qWidget.widget_id, 'saving'); return n })
                  setQuizSubmittedIds((s) => { const n = new Set(s); n.add(qWidget.widget_id); return n })
                  const prevTimer = quizSaveTimers.current.get(qWidget.widget_id)
                  if (prevTimer) clearTimeout(prevTimer)
                  const saveTimer = setTimeout(() => {
                    setQuizSaveMap((m) => {
                      const cur = m.get(qWidget.widget_id)
                      if (cur === 'saving') { const n = new Map(m); n.set(qWidget.widget_id, 'error'); return n }
                      return m
                    })
                    quizSaveTimers.current.delete(qWidget.widget_id)
                  }, 12000)
                  quizSaveTimers.current.set(qWidget.widget_id, saveTimer)
                  send({ type: 'widget_finish', widget_id: qWidget.widget_id })
                }}
                onClose={(currentIndex) => {
                  send({ type: 'widget_cancel', widget_id: qWidget.widget_id })
                  setQuizProgress((m) => { const n = new Map(m); n.set(qWidget.widget_id, currentIndex); return n })
                  setQuizOpenId(null)
                }}
              />
            )
          }
        }
        return null
      })()}
      </SurfaceErrorBoundary>

      {/* Full-screen word study overlay — mirrors v1 */}
      {wordStudyDef && (
        <WordStudyView
          def={wordStudyDef}
          onClose={() => setWordStudyDef(null)}
        />
      )}

      {/* Mic permission gate — shown when permission is not yet granted.
          Checked on every mount; no localStorage cache (browser may revoke). */}
      {consentScreenOpen && (
        <AiConsentScreen
          onAccept={() => { acceptAiConsent().catch(console.error) }}
          onDecline={declineAiConsent}
          busy={consentBusy}
          error={consentError}
        />
      )}

      {micGateVisible && (
        <div ref={micGateOverlayRef} className="mic-gate-overlay" role="dialog" aria-label="Microphone access required">
          {/* Lucide Mic icon */}
          <svg
            className="mic-gate-icon"
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
          </svg>
          <h1 className="mic-gate-title">Iris needs your microphone</h1>
          <p className="mic-gate-body">
            Iris uses your mic to listen to you. Hold to talk and go live
            both need microphone access to work.
          </p>
          {micPermState === 'denied' ? (
            <>
              <p className="mic-gate-error">
                Microphone access was denied. Allow microphone access in your
                browser settings and reload the page, or type instead.
              </p>
              <button
                type="button"
                className="btn btn-md btn-primary mic-gate-skip"
                onClick={() => setTextOnlyMode(true)}
                data-testid="mic-gate-type-instead"
              >
                Type instead
              </button>
            </>
          ) : (
            <>
              <button
                className="mic mic-gate-btn"
                onClick={() => { handleEnableMic().catch(() => {/* handled inside */}) }}
              >
                Enable microphone
              </button>
              <button
                type="button"
                className="btn btn-md btn-ghost mic-gate-skip"
                onClick={() => setTextOnlyMode(true)}
                data-testid="mic-gate-type-instead"
              >
                Type instead
              </button>
            </>
          )}
        </div>
      )}
    </IrisAppShell>
  )
}
