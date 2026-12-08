import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { searchLanguages, findLanguage } from './languages'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { Recorder, LiveRecorder, StreamingPlayer, playBlob, unlockAudioPlayback, stopActivePlayback, type PlaybackHandle } from './audio'
import { initClientLog, logEvent, flushClientLog } from './client-log'
import { FlashcardActive, FlashcardResult } from './FlashcardWidget'
import { FlashcardFreeformActive, FlashcardFreeformResult } from './widgets/FlashcardFreeform'
import { GenderPickActive, GenderPickResult } from './widgets/GenderPick'
import { DefinitionActive, DefinitionResult } from './widgets/Definition'
import { FillBlankActive, FillBlankResult } from './widgets/FillBlank'
import { QuizChatEntry, QuizFullScreen, QuizResultsScreen, QuizResultsSkeleton, buildClientResults, computeQuizScore, loadProgress, type PerItemServerResult } from './widgets/GeneratedQuiz'
import TimerCountdown from './TimerCountdown'
import { WordHoverText, claimPopover, usePopoverPosition, registerWordStudyCallback, type WordDefinition } from './WordHoverText'
import { WordStudyView } from './WordStudyView'
import { InlineSpinner } from './InlineSpinner'
import { TranslateSwapBlock } from './TranslateSwap'
import BillingPage from './BillingPage'
import ProgressPage from './ProgressPage'
import LettersPage from './LettersPage'
import type { AuthUser } from './AuthGate'
import { isBargeinEnabled } from './barge-in'
import type {
  FlashcardMatchingWidget,
  FlashcardMatchingAnswer,
  FlashcardMatchingCardResult,
  FlashcardFreeformWidget,
  FlashcardFreeformResult as FlashcardFreeformResultType,
  GenderPickWidget,
  GenderPickAnswer,
  GenderPickCardResult,
  DefinitionWidget,
  DefinitionAnswer,
  DefinitionCardResult,
  FillBlankWidget,
  FillBlankAnswer,
  FillBlankCardResult,
  GeneratedQuizWidget,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  WidgetContentBlock,
  ToolBadgeContentBlock,
  ContentBlock,
  Widget,
} from '../shared/types/widgets'
import { isJson } from '../shared/utils'

type Status = 'connecting' | 'reconnecting' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'

/** Collapsed read-only view for a widget session that was abandoned when
 *  a newer exercise started in the same conversation. */
function AbandonedExercise({ widgetClass, title, count }: {
  widgetClass: string
  title: string
  count: number
}) {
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

interface WidgetTurn {
  widget: Widget
  result?: any
}

/** A single segment within a chat bubble: either plain text or a tool-call badge. */
type TurnSegment =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; label: string; status: 'success' | 'error'; icon: string }
  /** Transient loading state — spinner on badge right; never persisted to history. */
  | { kind: 'badge-loading'; label: string; icon: string }
  /** Cancelled badge: "X · cancelled", muted. Persisted. */
  | { kind: 'badge-cancelled'; label: string; icon: string }
  /** Failed badge: tappable, opens error popover. Persisted. */
  | { kind: 'badge-error'; label: string; icon: string; error_detail?: string; error_heading?: string; tool_name?: string; tool_input?: Record<string, unknown> }

type Turn = {
  role: 'user' | 'assistant'
  text: string
  audio?: Blob
  widgets?: WidgetTurn[]
  /** Romanized (Latin-script) transliteration, present when user has chosen 'romanized' or 'both'. */
  romanization?: string
  /** Display name of the speaker (e.g. 'Iris', 'Karl der Bäcker'). Absent means Iris. */
  speakerName?: string
  /** Structured segments for inline badge rendering. Present when the turn contains tool badges. */
  segments?: TurnSegment[]
  /** D1 message ID, used as the cache key for translate-swap and lazy TTS replay. Set by bubble_message_id events. */
  messageId?: string
  /** Character ID of the speaker, used for TTS replay voice selection after reload. */
  characterId?: string
}

// ---- Inline tool badge ----

/** Hand-rolled SVG icons keyed by Lucide name (kebab-case). */
function ToolBadgeSvg({ name }: { name: string }) {
  switch (name) {
    case 'play-circle':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/>
        </svg>
      )
    case 'check-circle':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>
        </svg>
      )
    case 'alert-circle':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      )
    case 'bookmark':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
        </svg>
      )
    case 'bookmark-x':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><line x1="14" y1="8" x2="10" y2="12"/><line x1="10" y1="8" x2="14" y2="12"/>
        </svg>
      )
    case 'layers':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>
        </svg>
      )
    case 'list-checks':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/>
          <polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/>
        </svg>
      )
    case 'book-open':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
        </svg>
      )
    case 'pen-line':
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
        </svg>
      )
    default:
      return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
        </svg>
      )
  }
}

/** Small rounded chip for a tool call. Rendered as a block on its own line. */
function BadgeChip({ label, status, icon }: { label: string; status: 'success' | 'error'; icon: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '10px',
        border: '1px solid #4a453e',
        fontSize: '11px',
        lineHeight: '1.4',
        color: status === 'error' ? '#c8784b' : '#a39b8e',
        fontFamily: 'Georgia, serif',
        userSelect: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <ToolBadgeSvg name={icon} />
      {label}
    </span>
  )
}

/** Badge with spinner on the right — shown while an activity tool is running. */
function LoadingBadgeChip({ label, icon }: { label: string; icon: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '10px',
        border: '1px solid #4a453e',
        fontSize: '11px',
        lineHeight: '1.4',
        color: '#a39b8e',
        fontFamily: 'Georgia, serif',
        userSelect: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <ToolBadgeSvg name={icon} />
      {label}
      <InlineSpinner size={12} />
    </span>
  )
}

/** Muted badge — shown after user cancels an activity. */
function CancelledBadgeChip({ label, icon }: { label: string; icon: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '10px',
        border: '1px solid #4a453e',
        fontSize: '11px',
        lineHeight: '1.4',
        color: '#a39b8e',
        fontFamily: 'Georgia, serif',
        userSelect: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <ToolBadgeSvg name={icon} />
      {label}
    </span>
  )
}

/**
 * Error badge — tappable, opens a word-popover with error detail + Try again.
 * Uses the app's existing word-popover CSS (.word-popover) and the
 * claimPopover / usePopoverPosition hooks from WordHoverText.
 */
function FailedBadgeChip({
  label, icon, errorDetail, errorHeading, toolName, onRetry,
}: {
  label: string
  icon: string
  errorDetail?: string
  errorHeading?: string
  toolName?: string
  onRetry?: () => void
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

  // Close on outside click.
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

  // Human-readable activity name from label.
  const activityName = label.toLowerCase()

  return (
    <span
      ref={anchorRef}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '2px 8px',
        borderRadius: '10px',
        border: '1px solid #6b4a3a',
        fontSize: '11px',
        lineHeight: '1.4',
        color: '#c8784b',
        fontFamily: 'Georgia, serif',
        userSelect: 'none',
        whiteSpace: 'nowrap',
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
      <ToolBadgeSvg name={icon} />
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
          {onRetry && toolName && (
            <button
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--accent)',
                fontSize: '13px',
                fontFamily: 'Georgia, serif',
                textDecoration: 'underline',
                cursor: 'pointer',
                minHeight: '44px',
                display: 'inline-flex',
                alignItems: 'center',
              }}
              onClick={(e) => { e.stopPropagation(); closePopover(); onRetry() }}
            >
              Try again
            </button>
          )}
        </span>,
        document.body,
      )}
    </span>
  )
}

/** Build a TurnSegment[] from persisted ContentBlock[]. */
function segmentsFromContentBlocks(blocks: ContentBlock[]): TurnSegment[] | undefined {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  if (!hasBadge) return undefined
  const segs: TurnSegment[] = []
  for (const b of blocks) {
    if (b.type === 'text') {
      segs.push({ kind: 'text', text: b.text })
    } else if (b.type === 'tool_badge') {
      const tb = b as ToolBadgeContentBlock
      if (tb.status === 'cancelled') {
        segs.push({ kind: 'badge-cancelled', label: tb.label, icon: tb.icon })
      } else if (tb.status === 'error') {
        segs.push({
          kind: 'badge-error',
          label: tb.label,
          icon: tb.icon,
          error_detail: tb.error_detail,
          error_heading: tb.error_heading,
          tool_name: tb.tool_name,
          tool_input: tb.tool_input,
        })
      } else {
        segs.push({ kind: 'badge', label: tb.label, status: tb.status, icon: tb.icon })
      }
    }
    // widget blocks are rendered separately via turn.widgets
  }
  return segs.length > 0 ? segs : undefined
}

interface ScriptPreferencePrompt {
  lang_code: string
  lang_name: string
  romanization_system: string
  example_native: string
  example_roman: string
}

interface AppProps {
  user: AuthUser
  signOut: () => Promise<void>
}

export default function App({ user, signOut }: AppProps) {
  // Arm diagnostic logger for instrumented accounts (no-op for everyone else).
  initClientLog(user.id)

  const [status, setStatus] = useState<Status>('connecting')
  const [history, setHistory] = useState<Turn[]>([])
  const [partial, setPartial] = useState('')
  // Version counter incremented on every tool_badge event. Including this in
  // the displayItems useMemo deps causes the partial item to re-render with
  // the latest segments snapshot so badges appear between text segments live.
  const [partialSegmentsVersion, setPartialSegmentsVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [lang, setLang] = useState<string>(user.targetLang?.code ?? 'auto')
  const [activeWidget, setActiveWidget] = useState<Widget | null>(null)
  const [playingTurnIndex, setPlayingTurnIndex] = useState<number | null>(null)
  // Full-screen quiz: which widget_id is open (null = closed)
  const [quizOpenId, setQuizOpenId] = useState<string | null>(null)
  // Source of quiz open: 'chat' (default) or 'words' (from Progress→Words).
  // Drives the exit button label: "Back to chat" vs "Back to words".
  const [quizOpenSource, setQuizOpenSource] = useState<'chat' | 'words'>('chat')
  // Full-screen word study: which word is open (null = closed)
  const [wordStudyDef, setWordStudyDef] = useState<WordDefinition | null>(null)
  // Client-side results built the moment the user taps "fertig" (before server responds).
  const [quizClientResults, setQuizClientResults] = useState<Map<string, GeneratedQuizItemResult[]>>(new Map())
  // Last submitted answers per widget — used for retry on save failure.
  const [quizLastAnswers, setQuizLastAnswers] = useState<Map<string, GeneratedQuizItemAnswer[]>>(new Map())
  // Save state per widget: 'saving' while waiting for widget_result, 'saved', 'error'.
  const [quizSaveMap, setQuizSaveMap] = useState<Map<string, 'saving' | 'saved' | 'error'>>(new Map())
  // Per-widget save-timeout timer refs — cleared when widget_result arrives.
  const quizSaveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // Per-quiz progress (current question index), tracked for the compact entry display
  const [quizProgress, setQuizProgress] = useState<Map<string, number>>(new Map())
  // Per-item server grading results (widget_item_graded). Keyed widget_id → item_id → result.
  const [quizPerItemResults, setQuizPerItemResults] = useState<Map<string, Map<string, PerItemServerResult>>>(new Map())
  // IDs of quizzes that have been submitted (answers sent). Used to show the
  // skeleton loading screen if the user closes and reopens before widget_result arrives.
  const [quizSubmittedIds, setQuizSubmittedIds] = useState<Set<string>>(new Set())
  // Resume state for in-progress widget sessions (from server widget_in_progress msg).
  // widgetPayload + messageId are present when the server includes them (post-Dec-5 path).
  // They are used to inject the widget back into history turns whose content_blocks no
  // longer carry widget data (cfd46e3 removed widget blocks from content_blocks to fix
  // double-rendering; widget_sessions is now the source of truth for in-progress widgets).
  const [widgetInProgress, setWidgetInProgress] = useState<Map<string, {
    currentItem: number
    answers: Array<{item_index: number; answer: unknown; is_correct: boolean | null}>
    widgetPayload?: unknown
    messageId?: string
  }>>(new Map())
  // Abandoned widget session IDs — render these collapsed/read-only.
  const [widgetAbandoned, setWidgetAbandoned] = useState<Set<string>>(new Set())
  const playbackRef = useRef<PlaybackHandle | null>(null)
  // Cache for lazily fetched TTS audio (message_id → Blob). Avoids re-fetching
  // the same replay on the same page load. Not persisted across reloads.
  const ttsAudioCacheRef = useRef<Map<string, Blob>>(new Map())

  // Header menu + language sheet + billing/progress/letters overlays
  const [menuOpen, setMenuOpen] = useState(false)
  const [billingOpen, setBillingOpen] = useState(false)
  const [progressOpen, setProgressOpen] = useState(false)
  const [lettersOpen, setLettersOpen] = useState(false)
  const [langSheetOpen, setLangSheetOpen] = useState(false)
  const [langSheetQuery, setLangSheetQuery] = useState('')
  const [langSheetSelection, setLangSheetSelection] = useState<string | null>(null)
  const [userChatCodes, setUserChatCodes] = useState<string[]>([])
  const menuRef = useRef<HTMLDivElement>(null)

  // Activity preparation state: true while an activity tool is running server-side.
  // Shows "preparing activity..." in the talk button and "cancel" in the live button.
  const [activityPreparing, setActivityPreparing] = useState(false)
  // True after the user taps Cancel, until the cancelled badge arrives or done fires.
  // Used to suppress any widget that arrives after cancel was sent.
  const activityCancelSentRef = useRef(false)

  // Balance (credits) + letters unread count — fetched on mount for menu display
  const [balance, setBalance] = useState<number | null>(null)
  const [lettersUnread, setLettersUnread] = useState(0)

  // Quest notices — stored in localStorage so they survive reload/reconnect.
  // Each record names the history length at the time the notice fired, so it
  // can be re-injected at the same position when history is replayed.
  const QUEST_NOTICE_KEY = 'iris-quest-notices'
  type QuestNoticeRecord = { afterHistoryLen: number; type: 'failed' | 'completed'; text: string }
  const [questNoticesInline, setQuestNoticesInline] = useState<QuestNoticeRecord[]>(() => {
    try { return JSON.parse(localStorage.getItem(QUEST_NOTICE_KEY) ?? '[]') as QuestNoticeRecord[] } catch { return [] }
  })
  // Ref so the WS event handler can read current history length without a stale closure.
  const historyLenRef = useRef(0)

  // Timer state for Karl's time pressure
  const [timerEnabled, setTimerEnabled] = useState(false)
  const [timerDuration, setTimerDuration] = useState(5000)
  const [timerActive, setTimerActive] = useState(false)
  const [strikes, setStrikes] = useState(0)
  const [maxStrikes, setMaxStrikes] = useState(3)

  // Script display preference for non-Latin-script languages
  const [scriptMode, setScriptMode] = useState<'native' | 'romanized' | 'both' | null>(null)
  const [scriptPrompt, setScriptPrompt] = useState<ScriptPreferencePrompt | null>(null)
  const [scriptDisplayOpen, setScriptDisplayOpen] = useState(false)

  // Current speaker tracking — updated by character_state events from the server.
  // Ref for closure access in event handlers; state for rendering the partial.
  const currentSpeakerRef = useRef<{ id: string; name: string }>({ id: 'iris', name: 'Iris' })
  const [currentSpeakerName, setCurrentSpeakerName] = useState('Iris')

  const wsRef = useRef<WebSocket | null>(null)
  const recorderRef = useRef(new Recorder())
  const liveRecorderRef = useRef(new LiveRecorder())
  const playerRef = useRef(new StreamingPlayer())
  const partialRef = useRef('')
  // Structured segments for the in-progress assistant turn.
  // Builds up text + badge segments for inline badge rendering.
  const partialSegmentsRef = useRef<TurnSegment[]>([])
  // Holds a romanization that arrived before `done` so it can be attached to the turn.
  const pendingRomanizationRef = useRef<string | null>(null)
  // Holds audio for a previous speaker's bubble that must play before the final `done` audio.
  // Set by bubble_audio_flush; consumed and played by the done handler.
  const pendingBubbleAudioRef = useRef<Blob | null>(null)
  // Holds the message ID received from the latest bubble_message_id event.
  // The done handler reads it to attach the ID to the finished Turn.
  const pendingMessageIdRef = useRef<string | null>(null)
  // Widgets that arrived mid-stream (while partialRef has text) are deferred
  // here so they can be inserted AFTER the text turn when done fires, preventing
  // the "widget appears above its message" reorder bug.
  const pendingWidgetsRef = useRef<Widget[]>([])

  // Live mode ("voice call"): mic stays open, server-side VAD endpoints
  // utterances. Independent of `status` — status still tracks the
  // thinking/speaking turn lifecycle.
  const [liveActive, setLiveActive] = useState(false)
  const [liveStarting, setLiveStarting] = useState(false)
  const [liveCaption, setLiveCaption] = useState('')
  // PCM chunks that arrive before the worker confirms its upstream STT
  // session is open. We buffer here rather than sending early — early
  // chunks would fall through the worker's PTT path and Scribe v1 rejects
  // raw PCM as "audio file corrupted". Drained on `live_started`. Capped
  // so a stuck handshake can't grow this unboundedly.
  const liveReadyRef = useRef(false)
  const pendingChunksRef = useRef<ArrayBuffer[]>([])
  const PENDING_CHUNK_CAP = 50 // ~5s of 100ms PCM

  // Virtualized chat list. `atBottom` gates whether streaming/new messages
  // pull the viewport down — if the user scrolled up to read older turns
  // they don't get yanked back.
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const [atBottom, setAtBottom] = useState(true)
  const atBottomRef = useRef(true)

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
    })
  }, [])

  // Drive scroll on every streamed token, not just on layout settle.
  // `totalListHeightChanged` fires AFTER the new line paints, leaving the
  // tail of the message under the fold for one frame and producing visible
  // jank during fast streams.
  //
  // The RAF defers the scroll to the next frame so Virtuoso has a chance
  // to re-measure the partial item's new height. Without it, scrollToIndex
  // computes against the previous height and lands short of the new
  // bottom — visible as the chat appearing to "drift up" each token even
  // though we're nominally pinned to the bottom.
  useEffect(() => {
    if (!partial) return
    if (!atBottomRef.current) return
    const id = requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({
        index: 'LAST',
        align: 'end',
        behavior: 'auto',
      })
    })
    return () => cancelAnimationFrame(id)
  }, [partial])

  useEffect(() => {
    let active = true
    let attempts = 0
    let reconnectTimer: number | null = null

    const onMessage = async (e: MessageEvent) => {
      if (!active) return
      if (typeof e.data === 'string') {
        const msg = JSON.parse(e.data)
        if (msg.type === 'user_chats') {
          setUserChatCodes(msg.lang_codes as string[])
        } else if (msg.type === 'history') {
          setHistory(
            (msg.turns as { role: 'user' | 'assistant'; text: string; content_blocks?: ContentBlock[] | null; speakerName?: string; messageId?: string; characterId?: string }[]).map((t) => {
              const turn: Turn = { role: t.role, text: t.text, speakerName: t.speakerName, messageId: t.messageId, characterId: t.characterId }
              if (t.content_blocks) {
                const widgetBlocks = t.content_blocks.filter(
                  (b): b is WidgetContentBlock => b.type === 'widget',
                )
                if (widgetBlocks.length > 0) {
                  turn.widgets = widgetBlocks.map((wb) => ({
                    widget: wb.payload,
                    // .result is the canonical field (set by current code).
                    // .response was used as a fallback in older records before this fix;
                    // check both so pre-fix sessions still show results after reload.
                    result: wb.result || (wb as unknown as { response?: typeof wb.result }).response || undefined,
                  }))
                }
                const segs = segmentsFromContentBlocks(t.content_blocks)
                if (segs) turn.segments = segs
              }
              return turn
            }),
          )
          scrollToBottom()
        } else if (msg.type === 'transcript') {
          setHistory((h) => [...h, { role: 'user', text: msg.text }])
          setLiveCaption('')
          setStatus('thinking')
        } else if (msg.type === 'tool_start') {
          // Server signals that an activity tool is now running.
          // Replace any existing loading badge (or push a new one).
          const segs = partialSegmentsRef.current
          const label = msg.label as string
          const icon = msg.icon as string
          // If we already have a loading badge (batch tool calls), update it;
          // otherwise push a new one.
          let existingIdx = -1
          for (let i = segs.length - 1; i >= 0; i--) {
            if (segs[i].kind === 'badge-loading') { existingIdx = i; break }
          }
          if (existingIdx >= 0) {
            segs[existingIdx] = { kind: 'badge-loading', label, icon }
          } else {
            segs.push({ kind: 'badge-loading', label, icon })
          }
          setActivityPreparing(true)
          setPartialSegmentsVersion((v) => v + 1)
        } else if (msg.type === 'tool_badge') {
          // Server signals that an activity tool finished (success, error, or cancelled).
          // Replace the last loading badge in partialSegmentsRef with the final state.
          const segs = partialSegmentsRef.current
          const badgeLabel = msg.label as string
          const badgeStatus = msg.status as 'success' | 'error' | 'cancelled'
          const badgeIcon = msg.icon as string
          const errorDetail = msg.error_detail as string | undefined
          const errorHeading = msg.error_heading as string | undefined
          const toolName = msg.tool_name as string | undefined
          const toolInput = msg.tool_input as Record<string, unknown> | undefined

          // Find and replace the last loading badge.
          let loadingIdx = -1
          for (let i = segs.length - 1; i >= 0; i--) {
            if (segs[i].kind === 'badge-loading') { loadingIdx = i; break }
          }
          let finalSeg: TurnSegment
          if (badgeStatus === 'cancelled') {
            finalSeg = { kind: 'badge-cancelled', label: badgeLabel, icon: badgeIcon }
          } else if (badgeStatus === 'error') {
            finalSeg = { kind: 'badge-error', label: badgeLabel, icon: badgeIcon, error_detail: errorDetail, error_heading: errorHeading, tool_name: toolName, tool_input: toolInput }
          } else {
            finalSeg = { kind: 'badge', label: badgeLabel, status: badgeStatus, icon: badgeIcon }
          }
          if (loadingIdx >= 0) {
            segs[loadingIdx] = finalSeg
          } else {
            segs.push(finalSeg)
          }
          setActivityPreparing(false)
          activityCancelSentRef.current = false
          setPartialSegmentsVersion((v) => v + 1)
        } else if (msg.type === 'response_text') {
          partialRef.current += msg.delta
          setPartial(partialRef.current)
          // Accumulate text into the structured segments too.
          const segs = partialSegmentsRef.current
          const last = segs.length > 0 ? segs[segs.length - 1] : null
          if (last && last.kind === 'text') {
            last.text += msg.delta as string
          } else {
            segs.push({ kind: 'text', text: msg.delta as string })
          }
          // NOTE: do NOT setStatus('speaking') here. Text streaming starts
          // well before TTS audio arrives; marking speaking at text-start causes
          // the button to show "speaking…" for the entire generation phase even
          // though nothing is playing yet (Bug 3). The binary audio handler sets
          // 'speaking' when the first audio chunk is actually scheduled.
        } else if (msg.type === 'romanization') {
          pendingRomanizationRef.current = msg.text as string
        } else if (msg.type === 'script_preference_prompt') {
          setScriptMode(null)
          setScriptPrompt(msg as ScriptPreferencePrompt)
        } else if (msg.type === 'bubble_audio_flush') {
          // Server finished TTS for the previous character's segment.
          // Assign the accumulated audio blob to the most recent assistant
          // bubble that is still without audio (the one the character_state
          // flush added to history). Also stash it in pendingBubbleAudioRef
          // so the done handler can play it in order before Iris's audio.
          const blob = playerRef.current.takeBlob()
          if (blob) {
            pendingBubbleAudioRef.current = blob
            setHistory((h) => {
              const copy = [...h]
              for (let i = copy.length - 1; i >= 0; i--) {
                if (copy[i].role === 'assistant' && !copy[i].audio) {
                  copy[i] = { ...copy[i], audio: blob }
                  return copy
                }
              }
              return copy
            })
          }
        } else if (msg.type === 'bubble_message_id') {
          // Server emits this after persisting each assistant message to D1.
          // For character-switch turns: the turn was just flushed by character_state;
          //   update the most recent un-IDed assistant turn retroactively.
          // For the final turn: store in ref; the done handler will attach it.
          const newMsgId = msg.id as string
          pendingMessageIdRef.current = newMsgId
          setHistory((h) => {
            const last = h[h.length - 1]
            if (last?.role === 'assistant' && !last.messageId) {
              return [...h.slice(0, -1), { ...last, messageId: newMsgId }]
            }
            return h
          })
        } else if (msg.type === 'done') {
          const finalText = partialRef.current
          partialRef.current = ''
          setPartial('')
          setPartialSegmentsVersion(0)
          const finalSegs = partialSegmentsRef.current
          partialSegmentsRef.current = []
          const audio = playerRef.current.takeBlob()
          const roman = pendingRomanizationRef.current
          pendingRomanizationRef.current = null
          const pendingMsgId = pendingMessageIdRef.current
          pendingMessageIdRef.current = null
          // Drain widgets that were deferred because they arrived while Iris was streaming text.
          // These get appended as separate widget-only turns AFTER the text turn.
          const deferredWidgets = pendingWidgetsRef.current
          pendingWidgetsRef.current = []
          // Clear preparing state — activity has concluded (success/error/cancelled).
          setActivityPreparing(false)
          activityCancelSentRef.current = false

          // Bug 5 fix: only add to history if there is actual text or badge segments.
          // Empty bubbles (no text, no badges) should never persist in the UI.
          const hasBadges = finalSegs.some((s) =>
            s.kind === 'badge' || s.kind === 'badge-error' || s.kind === 'badge-cancelled',
          )
          if (finalText.trim() || hasBadges) {
            setHistory((h) => {
              const last = h[h.length - 1]
              // Defensive dedup (Bug 1): if the most recent assistant turn already
              // has the same non-trivial text, skip adding a duplicate. This can
              // happen when Claude repeats the same phrasing in a debrief turn that
              // it used in the initial response (e.g. "Klar, noch eine Runde A2!").
              if (
                finalText.trim().length > 2 &&
                last?.role === 'assistant' &&
                last.text?.trim() === finalText.trim()
              ) {
                return h
              }
              // If the last turn is a widget-only stub (empty text, has widgets, no audio),
              // merge the text into it so the quiz card and Iris's words share one bubble.
              // This covers the case where the widget arrived BEFORE any text streamed
              // (widget-only stub in history), and Iris then spoke after the tool call.
              let newH: typeof h
              // Merge only if the last turn is a widget stub with NO result yet.
              // A turn that already has results is a finished exercise; Iris's
              // debrief text must start its own new bubble, not nest inside it.
              if (
                last?.role === 'assistant' &&
                !last.text?.trim() &&
                !last.audio &&
                last.widgets?.length &&
                !last.widgets.some((wt) => wt.result)
              ) {
                newH = [...h.slice(0, -1), {
                  ...last,
                  text: finalText,
                  audio: audio ?? undefined,
                  romanization: roman ?? undefined,
                  speakerName: currentSpeakerRef.current.name,
                  segments: hasBadges ? [...finalSegs] : undefined,
                  messageId: pendingMsgId ?? last.messageId,
                }]
              } else {
                newH = [...h, {
                  role: 'assistant' as const,
                  text: finalText,
                  audio: audio ?? undefined,
                  romanization: roman ?? undefined,
                  speakerName: currentSpeakerRef.current.name,
                  segments: hasBadges ? [...finalSegs] : undefined,
                  messageId: pendingMsgId ?? undefined,
                }]
              }
              // Append any deferred widgets as separate widget-only turns after the text.
              for (const dw of deferredWidgets) {
                newH = [...newH, { role: 'assistant' as const, text: '', widgets: [{ widget: dw }] }]
              }
              return newH
            })
          } else if (deferredWidgets.length > 0) {
            // No text at all but have deferred widgets — push them directly.
            setHistory((h) => {
              let newH = [...h]
              for (const dw of deferredWidgets) {
                newH = [...newH, { role: 'assistant' as const, text: '', widgets: [{ widget: dw }] }]
              }
              return newH
            })
          }
          // Playback gate: either the incremental streaming path or the
          // legacy blob-play fallback (iOS Safari < 17 or any browser that
          // couldn't decode individual mp3 chunks in pushAsync).
          const hasStreamed = playerRef.current.hasStreamedAudio
          // Signal no more chunks so waitForAllDone can resolve once sources
          // finish — must happen before the await below.
          playerRef.current.markEOS()
          const pendingBubbleAudio = pendingBubbleAudioRef.current
          pendingBubbleAudioRef.current = null
          if (hasStreamed) {
            // Audio is already playing incrementally (playback_state:true was
            // sent when the first chunk arrived).  Just wait for all queued
            // sources to finish, then close the gate.
            const ws = wsRef.current
            try {
              await playerRef.current.waitForAllDone()
            } catch {
              // Stopped by barge-in — that's fine
            } finally {
              ws?.send(JSON.stringify({ type: 'playback_state', playing: false }))
            }
            playerRef.current.resetForNextTurn()
          } else {
            // Fallback: play blobs sequentially in one gated window so the
            // mic stays muted across the full multi-speaker sequence.
            if (pendingBubbleAudio || audio) {
              const ws = wsRef.current
              try {
                ws?.send(JSON.stringify({ type: 'playback_state', playing: true }))
                setStatus('speaking')
                if (pendingBubbleAudio) {
                  const handle = await playBlob(pendingBubbleAudio)
                  await handle.done
                }
                if (audio) {
                  const handle = await playBlob(audio)
                  await handle.done
                }
              } catch {
                // iOS may reject autoplay; ▶ button still works
              } finally {
                ws?.send(JSON.stringify({ type: 'playback_state', playing: false }))
              }
            }
          }
          setStatus('idle')
        } else if (msg.type === 'widget') {
          // If the user cancelled the activity, suppress any widget that arrives
          // after the cancel was sent (the server may still emit the widget before
          // processing the cancel message).
          if (activityCancelSentRef.current) return
          const w = msg.widget as Widget
          setActiveWidget(w)
          // Load saved progress for quiz cards (do not auto-open).
          if (w.type === 'generated-quiz') {
            const idx = loadProgress(w.widget_id)
            setQuizProgress((m) => { const n = new Map(m); n.set(w.widget_id, idx); return n })
          }
          // If Iris is currently streaming text, defer this widget until `done`
          // so the text renders ABOVE the widget without a reorder.
          // If no partial text yet, add to history immediately (widget-only stub
          // that the done handler may later merge text into if Iris keeps talking).
          if (partialRef.current.trim()) {
            pendingWidgetsRef.current = [...pendingWidgetsRef.current, w]
          } else {
            setHistory((h) => {
              const last = h[h.length - 1]
              if (last?.role === 'assistant' && !last.text?.trim() && !last.audio) {
                return [...h.slice(0, -1), { ...last, widgets: [...(last.widgets || []), { widget: w }] }]
              }
              return [...h, { role: 'assistant', text: '', widgets: [{ widget: w }] }]
            })
          }
        } else if (msg.type === 'widget_item_graded') {
          // Per-answer grading result from server: merge into quizPerItemResults.
          const graded = msg as {
            type: 'widget_item_graded'
            widget_id: string
            item_index: number
            client_answer_id: string
            is_correct: boolean | null
            grading_data: {
              verdict?: string
              wrong_token_start?: number
              wrong_token_end?: number
              replacement?: string
              reason?: string
            } | null
          }
          if (graded.grading_data?.verdict) {
            // Resolve item_id: find the widget in history and look up by index.
            setHistory((h) => {
              for (let i = h.length - 1; i >= 0; i--) {
                const turn = h[i]
                if (turn.role !== 'assistant') continue
                const wt = (turn.widgets || []).find((w) => w.widget.widget_id === graded.widget_id)
                if (!wt) continue
                const quiz = wt.widget as import('../shared/types/widgets').GeneratedQuizWidget
                const item = quiz.items[graded.item_index]
                if (!item) continue
                const itemId = item.item_id
                const verdict = graded.grading_data!.verdict as 'correct' | 'almost' | 'wrong'
                const perItem: PerItemServerResult = {
                  verdict,
                  wrong_token_start: graded.grading_data!.wrong_token_start,
                  wrong_token_end: graded.grading_data!.wrong_token_end,
                  replacement: graded.grading_data!.replacement,
                  reason: graded.grading_data!.reason,
                }
                setQuizPerItemResults((m) => {
                  const n = new Map(m)
                  const inner = new Map(n.get(graded.widget_id) || [])
                  inner.set(itemId, perItem)
                  n.set(graded.widget_id, inner)
                  return n
                })
                // Also merge almost/token fields into the history result items
                // so the results screen shows highlights immediately.
                if (verdict === 'almost') {
                  setHistory((h2) => {
                    for (let j = h2.length - 1; j >= 0; j--) {
                      const t2 = h2[j]
                      if (t2.role !== 'assistant') continue
                      const wts = t2.widgets || []
                      const wtIdx = wts.findIndex((w) => w.widget.widget_id === graded.widget_id)
                      if (wtIdx === -1) continue
                      const wt2 = wts[wtIdx]
                      if (!wt2.result) continue
                      const result = wt2.result as import('../shared/types/widgets').GeneratedQuizResult
                      const updatedItems = result.items.map((it) => {
                        if (it.item_id !== itemId) return it
                        if (it.kind !== 'fill-blank' && it.kind !== 'freeform') return it
                        return {
                          ...it,
                          almost: true,
                          correct: false,
                          wrong_token_start: graded.grading_data!.wrong_token_start,
                          wrong_token_end: graded.grading_data!.wrong_token_end,
                          replacement: graded.grading_data!.replacement,
                          reason: graded.grading_data!.reason,
                        }
                      })
                      const updatedResult = { ...result, items: updatedItems }
                      const updatedWts = [...wts]
                      updatedWts[wtIdx] = { ...wt2, result: updatedResult }
                      const newH = [...h2]
                      newH[j] = { ...t2, widgets: updatedWts }
                      return newH
                    }
                    return h2
                  })
                }
                break
              }
              return h
            })
          }
        } else if (msg.type === 'widget_result') {
          const result = msg as any
          setActiveWidget(null)
          // Mark save as persisted on the server; clear any pending save timeout.
          const saveTimer = quizSaveTimers.current.get(result.widget_id)
          if (saveTimer) {
            clearTimeout(saveTimer)
            quizSaveTimers.current.delete(result.widget_id)
          }
          setQuizSaveMap((m) => {
            const n = new Map(m)
            n.set(result.widget_id, 'saved')
            return n
          })
          // Attach widget result to the turn that holds the matching widget.
          // Search all assistant turns in reverse — the quiz turn may not be
          // the last one if Iris has spoken since the quiz was created.
          setHistory((h) => {
            for (let i = h.length - 1; i >= 0; i--) {
              const turn = h[i]
              if (turn.role !== 'assistant') continue
              const widgets = turn.widgets || []
              const widgetIdx = widgets.findIndex((w) => w.widget.widget_id === result.widget_id)
              if (widgetIdx === -1) continue
              const updatedWidgets = [...widgets]
              updatedWidgets[widgetIdx] = { ...updatedWidgets[widgetIdx], result }
              const newHistory = [...h]
              newHistory[i] = { ...turn, widgets: updatedWidgets }
              return newHistory
            }
            return h
          })
        } else if (msg.type === 'widget_cancel') {
          setActiveWidget(null)
        } else if (msg.type === 'widget_in_progress') {
          // Server sends this on connect for each in-progress widget session.
          // Use it to resume exercises at the right card and seed quiz progress.
          // Server also includes widget_payload + message_id so the client can
          // inject the widget into history turns that have no content_blocks
          // widget data (content_blocks no longer stores widget blocks after
          // cfd46e3; widget_sessions is the source of truth for in-progress
          // widgets). Covers zero-answer sessions (current_item 0, no answers)
          // which were silently lost: a restore gated on answers.length would
          // skip them entirely.
          const sessions = (msg as any).sessions as Array<{
            widget_id: string
            session_type: string
            current_item: number
            message_id?: string
            widget_payload?: unknown
            answers: Array<{item_index: number; answer: unknown; is_correct: boolean | null}>
          }>
          if (sessions?.length) {
            setWidgetInProgress((m) => {
              const n = new Map(m)
              for (const s of sessions) n.set(s.widget_id, {
                currentItem: s.current_item,
                answers: s.answers,
                widgetPayload: s.widget_payload,
                messageId: s.message_id,
              })
              return n
            })
            // Seed generated-quiz progress so QuizFullScreen starts at right item.
            setQuizProgress((m) => {
              const n = new Map(m)
              for (const s of sessions) {
                if (s.session_type === 'generated-quiz') n.set(s.widget_id, s.current_item)
              }
              return n
            })
            // Inject widget into history turns that don't have widget data yet.
            // Needed when content_blocks is empty of widget blocks (new sessions).
            // Also handles the zero-answer case: current_item = 0, answers = []
            // is a valid in-progress state that must be restored, not skipped.
            const sessionsWithPayload = sessions.filter((s) => s.widget_payload && s.message_id)
            if (sessionsWithPayload.length > 0) {
              setHistory((h) => h.map((turn) => {
                // Turn already has widget data (old path, pre-cfd46e3 sessions) — keep it.
                if (turn.widgets?.length) return turn
                // Find an in-progress session that belongs to this turn's assistant message.
                const session = sessionsWithPayload.find((s) => s.message_id === turn.messageId)
                if (!session) return turn
                // Reconstruct widget in turn.widgets from widget_sessions content.
                const payload = session.widget_payload as { type?: string; widget_id?: string } & Record<string, unknown>
                if (!payload?.type) return turn
                // widget_id is already injected server-side; keep it consistent.
                const widget = { ...payload, widget_id: session.widget_id } as Widget
                return { ...turn, widgets: [{ widget }] }
              }))
            }
          }
        } else if (msg.type === 'widget_abandoned') {
          // Server sends this when sessions are abandoned (new exercise started
          // while another was in_progress). Render these as collapsed/read-only.
          const ids = (msg as any).widget_ids as string[]
          if (ids?.length) {
            setWidgetAbandoned((s) => {
              const n = new Set(s)
              for (const id of ids) n.add(id)
              return n
            })
          }
        } else if (msg.type === 'timer_config') {
          setTimerEnabled(msg.enabled)
          setTimerDuration(msg.duration_ms)
        } else if (msg.type === 'timer_start') {
          setTimerActive(true)
        } else if (msg.type === 'timer_stop') {
          setTimerActive(false)
        } else if (msg.type === 'strike') {
          setStrikes(msg.strikes)
          setMaxStrikes(msg.max_strikes)
        } else if (msg.type === 'quest_failed') {
          setTimerActive(false)
          setQuestNoticesInline((prev) => {
            const notice: QuestNoticeRecord = { afterHistoryLen: historyLenRef.current, type: 'failed', text: msg.reason ?? '' }
            const updated = [...prev, notice]
            localStorage.setItem(QUEST_NOTICE_KEY, JSON.stringify(updated))
            return updated
          })
        } else if (msg.type === 'quest_completion') {
          setQuestNoticesInline((prev) => {
            const notice: QuestNoticeRecord = { afterHistoryLen: historyLenRef.current, type: 'completed', text: msg.quest_name ?? '' }
            const updated = [...prev, notice]
            localStorage.setItem(QUEST_NOTICE_KEY, JSON.stringify(updated))
            return updated
          })
        } else if (msg.type === 'transcript_partial') {
          // Live-mode interim transcript. When T1, stop active playback so
          // the user's speech interrupts Iris. Control: let Iris finish —
          // stopActivePlayback() is not called.
          setLiveCaption(msg.text)
          if (isBargeinEnabled(user.features)) {
            stopActivePlayback()
          }
        } else if (msg.type === 'live_started') {
          // Upstream STT is ready. Drain any PCM chunks that piled up
          // during the handshake gap, then start sending directly.
          logEvent('live_active_set')
          const ws = wsRef.current
          if (ws && ws.readyState === WebSocket.OPEN) {
            for (const chunk of pendingChunksRef.current) ws.send(chunk)
          }
          pendingChunksRef.current = []
          liveReadyRef.current = true
          setLiveStarting(false)
          setLiveActive(true)
        } else if (msg.type === 'live_closed') {
          logEvent('live_closed_server')
          liveReadyRef.current = false
          pendingChunksRef.current = []
          setLiveStarting(false)
          setLiveActive(false)
          setLiveCaption('')
        } else if (msg.type === 'character_state') {
          const charId = msg.character_id as string
          const rawName = typeof msg.character_name === 'string' ? msg.character_name : null
          const charName = rawName || (charId === 'iris' ? 'Iris' : charId)
          // Flush the PREVIOUS speaker's pending content (text AND/OR badges) so
          // it lands in its own bubble before the character switch. The old code
          // only flushed when text was present; badge-only turns (e.g. Iris runs
          // quests:complete + quests:activate, then Karl speaks) were silently
          // dropped and their badges leaked into Karl's bubble.
          const hasPendingContent =
            partialRef.current.trim() !== '' || partialSegmentsRef.current.length > 0
          if (hasPendingContent) {
            const prevName = currentSpeakerRef.current.name
            const flushedText = partialRef.current
            const flushedSegs = [...partialSegmentsRef.current]
            partialRef.current = ''
            setPartial('')
            setPartialSegmentsVersion(0)
            partialSegmentsRef.current = []
            const hasBadges = flushedSegs.some((s) => s.kind === 'badge')
            setHistory((h) => [
              ...h,
              {
                role: 'assistant' as const,
                text: flushedText,
                speakerName: prevName,
                segments: hasBadges ? flushedSegs : undefined,
              },
            ])
          }
          currentSpeakerRef.current = { id: charId, name: charName }
          setCurrentSpeakerName(charName)
        } else if (msg.type === 'billing_blocked') {
          setError("You've run out of credits. Visit Billing to top up.")
          setStatus('idle')
        } else if (msg.type === 'error') {
          setError(msg.message)
          setStatus('idle')
        }
      } else {
        // Audio chunk from ElevenLabs streaming TTS.
        // pushAsync decodes and schedules the chunk for immediate playback.
        // Returns true only on the very first successfully-decoded chunk.
        const isFirst = await playerRef.current.pushAsync(e.data as ArrayBuffer)
        if (isFirst) {
          wsRef.current?.send(JSON.stringify({ type: 'playback_state', playing: true }))
          setStatus('speaking')
          // Race-condition recovery (Bug 3): if the done event already fired before
          // this first audio chunk arrived (hasStreamedAudio was false when done ran),
          // the done handler set status=idle and skipped waitForAllDone. We need to
          // clean up status and player state once this audio actually finishes.
          if (playerRef.current.isEOSReceived) {
            const ws = wsRef.current
            playerRef.current.waitForAllDone()
              .then(() => {
                // Only clean up if the player hasn't been reset for a new turn yet.
                if (playerRef.current.hasStreamedAudio) {
                  ws?.send(JSON.stringify({ type: 'playback_state', playing: false }))
                  playerRef.current.resetForNextTurn()
                  setStatus('idle')
                }
              })
              .catch(() => { /* barge-in stopped playback — that's fine */ })
          }
        }
      }
    }

    const connect = () => {
      if (!active) return
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${location.host}/api/voice`)
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws
      setStatus(attempts === 0 ? 'connecting' : 'reconnecting')

      ws.onopen = () => {
        if (!active) return
        logEvent('ws_open')
        attempts = 0
        setError(null)
        setStatus('idle')
        // Mid-turn state from before the drop is gone — reset partial buffer.
        // Server will replay history via the 'history' message; clear local
        // history now so the server's replay is a clean replacement, not a
        // merge that can produce duplicate messages.
        partialRef.current = ''
        setPartial('')
        setPartialSegmentsVersion(0)
        setHistory([])
      }

      ws.onmessage = onMessage

      // onerror is always followed by onclose; do reconnect logic in onclose.
      ws.onerror = () => {
        logEvent('ws_error')
      }

      ws.onclose = (ev: CloseEvent) => {
        if (!active) return
        logEvent('ws_close', { code: ev.code, reason: ev.reason || null, wasClean: ev.wasClean })
        wsRef.current = null
        // Cap exponential backoff at 30s, jitter up to 250ms
        const backoff = Math.min(1000 * 2 ** Math.min(attempts, 5), 30000)
        const delay = backoff + Math.floor(Math.random() * 250)
        attempts++
        setStatus('reconnecting')
        logEvent('ws_reconnect_schedule', { delay_ms: delay, attempt: attempts })
        reconnectTimer = window.setTimeout(connect, delay)
      }
    }

    connect()

    return () => {
      active = false
      if (reconnectTimer != null) clearTimeout(reconnectTimer)
      const ws = wsRef.current
      wsRef.current = null
      // Mark closed before invoking close() so onclose handler short-circuits
      if (ws) {
        ws.onclose = null
        ws.onerror = null
        ws.close()
      }
      // Release mic if user navigates away mid-call.
      liveRecorderRef.current.stop()
    }
  }, [])

  // Log status changes (diagnostic, no-op for non-instrumented users).
  useEffect(() => {
    logEvent('store_status', { status })
  }, [status])

  // Page visibility log.
  useEffect(() => {
    const onVis = () => logEvent('visibility_change', { hidden: document.hidden })
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Flush logs on page unload (best-effort on iOS).
  useEffect(() => {
    const onUnload = () => flushClientLog()
    window.addEventListener('pagehide', onUnload)
    return () => window.removeEventListener('pagehide', onUnload)
  }, [])

  // Drop out of live mode when the WS reconnects — the worker side is per
  // connection, so the upstream STT session is gone and the client's
  // liveActive flag is now stale.
  useEffect(() => {
    if (status === 'reconnecting' || status === 'connecting') {
      if (liveActive || liveStarting) {
        logEvent('live_cancel_on_reconnect', {
          status,
          wasActive: liveActive,
          wasStarting: liveStarting,
        })
        liveRecorderRef.current.stop()
        setLiveActive(false)
        setLiveStarting(false)
        setLiveCaption('')
      }
    }
  }, [status, liveActive, liveStarting])

  const startTalk = async () => {
    setError(null)
    // Must be SYNC, before any await — iOS forgets the gesture otherwise
    unlockAudioPlayback()

    // Barge-in: if Iris is speaking, stop her audio but keep the text.
    // Control behaviour (no T1): let Iris finish — do not interrupt.
    if (status === 'speaking' && isBargeinEnabled(user.features)) {
      stopActivePlayback()
    }

    try {
      await recorderRef.current.start()
      setStatus('listening')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mic access denied')
    }
  }

  const stopTalk = async () => {
    if (status !== 'listening') return
    // iOS 17+ doesn't always count touchstart as activation — re-unlock here
    // (touchend / mouseup) to be safe; idempotent.
    unlockAudioPlayback()
    setStatus('thinking')
    const blob = await recorderRef.current.stop()
    if (blob.size === 0) {
      setStatus('idle')
      return
    }
    wsRef.current?.send(await blob.arrayBuffer())
  }

  const enterLive = async () => {
    if (liveActive || liveStarting) return
    logEvent('live_tap')
    setError(null)
    // Must be SYNC, before any await — iOS forgets the gesture otherwise.
    unlockAudioPlayback()
    setLiveStarting(true)
    logEvent('live_starting_set')
    liveReadyRef.current = false
    pendingChunksRef.current = []
    try {
      // Mic acquisition must happen inside the user gesture (iOS). The
      // worklet starts emitting PCM immediately; until the worker confirms
      // `live_started`, we hold those chunks in pendingChunksRef.
      await liveRecorderRef.current.start((chunk) => {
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
      logEvent('live_recorder_started')
      // Tell the worker to open its upstream STT session. live_started or
      // an error will follow on the WS.
      wsRef.current?.send(JSON.stringify({ type: 'live_start' }))
      logEvent('live_send_live_start')
    } catch (err) {
      logEvent('live_recorder_error', {
        name: (err as Error)?.name,
        message: (err as Error)?.message,
      })
      setLiveStarting(false)
      liveRecorderRef.current.stop()
      pendingChunksRef.current = []
      setError(err instanceof Error ? err.message : 'Mic access denied')
    }
  }

  const exitLive = () => {
    if (!liveActive && !liveStarting) return
    liveRecorderRef.current.stop()
    wsRef.current?.send(JSON.stringify({ type: 'live_stop' }))
    setLiveCaption('')
    liveReadyRef.current = false
    pendingChunksRef.current = []
    // live_closed from worker will flip liveActive/liveStarting; flip them
    // optimistically too so the button updates immediately.
    setLiveActive(false)
    setLiveStarting(false)
  }

  /** Cancel an in-progress activity tool call. */
  const cancelActivity = useCallback(() => {
    wsRef.current?.send(JSON.stringify({ type: 'activity_cancel' }))
    activityCancelSentRef.current = true
    setActivityPreparing(false)
    // Optimistically replace the loading badge with a cancelled badge.
    const segs = partialSegmentsRef.current
    let loadingIdx = -1
    for (let i = segs.length - 1; i >= 0; i--) {
      if (segs[i].kind === 'badge-loading') { loadingIdx = i; break }
    }
    if (loadingIdx >= 0) {
      const loading = segs[loadingIdx] as { kind: 'badge-loading'; label: string; icon: string }
      segs[loadingIdx] = {
        kind: 'badge-cancelled',
        label: loading.label + ' · cancelled',
        icon: loading.icon,
      }
      setPartialSegmentsVersion((v) => v + 1)
    }
  }, [])

  /** Retry the last failed activity tool. */
  const retryActivity = useCallback((toolName: string) => {
    wsRef.current?.send(JSON.stringify({ type: 'activity_retry', tool_name: toolName }))
  }, [])

  // Display items: persisted turns plus the in-flight assistant partial as a
  // synthetic last item. When `partial` arrives, item count grows by 1 once;
  // followOutput handles that. Subsequent token deltas grow the same item's
  // content — the count is stable, so we manually scroll below.
  type DisplayItem =
    | { type: 'turn'; turn: Turn; key: string }
    | { type: 'partial'; text: string; segments?: TurnSegment[] }
    | { type: 'quest-notice'; noticeType: 'failed' | 'completed'; text: string; key: string }

  const displayItems = useMemo<DisplayItem[]>(() => {
    // Index quest notices by afterHistoryLen so they can be injected after the
    // correct turn. Multiple notices at the same position are ordered by insertion.
    const noticesByAfter = new Map<number, Array<{ type: 'failed' | 'completed'; text: string }>>()
    for (const n of questNoticesInline) {
      const existing = noticesByAfter.get(n.afterHistoryLen) ?? []
      existing.push({ type: n.type, text: n.text })
      noticesByAfter.set(n.afterHistoryLen, existing)
    }

    const items: DisplayItem[] = []
    history.forEach((turn, i) => {
      items.push({ type: 'turn', turn, key: `t:${i}` })
      // Inject any quest notices that fired after this turn.
      const notices = noticesByAfter.get(i + 1) ?? []
      notices.forEach((n, ni) => {
        items.push({ type: 'quest-notice', noticeType: n.type, text: n.text, key: `qn:${i + 1}:${ni}` })
      })
    })

    if (partial) {
      // Pass a snapshot of partialSegmentsRef when it has badges so the
      // streaming partial item renders badge chips between text runs.
      const segs = partialSegmentsRef.current
      const hasSeqBadges = segs.some(
        (s) => s.kind === 'badge' || s.kind === 'badge-loading' ||
               s.kind === 'badge-cancelled' || s.kind === 'badge-error',
      )
      items.push({
        type: 'partial',
        text: partial,
        segments: hasSeqBadges
          ? segs.map((s) => s.kind === 'text' ? { ...s } : s)
          : undefined,
      })
    }
    return items
  // partialSegmentsVersion ensures the memo recalculates when a badge arrives
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, partial, partialSegmentsVersion, questNoticesInline])

  const reset = () => {
    setHistory([])
    partialRef.current = ''
    partialSegmentsRef.current = []
    setPartial('')
    setPartialSegmentsVersion(0)
    setTimerActive(false)
    setStrikes(0)
    setQuestNoticesInline([])
    localStorage.removeItem(QUEST_NOTICE_KEY)
    wsRef.current?.send(JSON.stringify({ type: 'reset' }))
  }

  const handleTimeout = () => {
    // User failed to respond in time
    setTimerActive(false)
    wsRef.current?.send(JSON.stringify({ type: 'timeout' }))
  }

  const setLanguage = (next: string) => {
    setLang(next)
    // Clear local history immediately; server will re-send the new lang's history
    setHistory([])
    partialRef.current = ''
    setPartial('')
    setPartialSegmentsVersion(0)
    setQuestNoticesInline([])
    localStorage.removeItem(QUEST_NOTICE_KEY)
    if (next === 'auto') {
      wsRef.current?.send(JSON.stringify({ type: 'language', code: 'auto' }))
    } else {
      const meta = findLanguage(next)
      if (meta) {
        wsRef.current?.send(
          JSON.stringify({ type: 'language', code: meta.code, name: meta.name, english: meta.english }),
        )
      }
    }
  }

  // Fetch balance and unread count on mount for menu display
  useEffect(() => {
    fetch('/api/billing')
      .then((r) => r.json())
      .then((d: unknown) => {
        const data = d as Record<string, unknown>
        if (typeof data.balance === 'number') setBalance(data.balance)
      })
      .catch(() => {/* silent */})
    fetch('/api/letters/unread-count')
      .then((r) => r.json())
      .then((d: unknown) => {
        const data = d as Record<string, unknown>
        if (typeof data.count === 'number') setLettersUnread(data.count)
      })
      .catch(() => {/* silent */})
  }, [])

  // Register word study callback so popover "Learn more" can open the full-screen view.
  useEffect(() => {
    registerWordStudyCallback((def) => setWordStudyDef(def))
  }, [])

  // Keep historyLenRef in sync so WS quest-notice handlers see current length.
  useEffect(() => { historyLenRef.current = history.length }, [history])

  // Close the "..." menu when clicking outside it
  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  const openLangSheet = () => {
    setMenuOpen(false)
    setLangSheetQuery('')
    setLangSheetSelection(lang !== 'auto' ? lang : null)
    setLangSheetOpen(true)
  }

  const confirmLangSheet = () => {
    if (langSheetSelection) {
      setLanguage(langSheetSelection)
    }
    setLangSheetOpen(false)
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (liveActive) return
      if (e.code === 'Space' && !e.repeat && (status === 'idle' || status === 'speaking')) {
        e.preventDefault()
        startTalk()
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (liveActive) return
      if (e.code === 'Space' && status === 'listening') {
        e.preventDefault()
        stopTalk()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [status, liveActive])

  // Languages the user has existing chats for (excluding current)
  const sheetUserChats = useMemo(
    () => userChatCodes.map((c) => findLanguage(c)).filter(Boolean),
    [userChatCodes],
  )

  // Filtered "all languages" for the bottom sheet (excludes already-shown user chats)
  const sheetAllLangs = useMemo(() => {
    const userSet = new Set(userChatCodes)
    return searchLanguages(langSheetQuery, 100).filter((l) => !userSet.has(l.code))
  }, [langSheetQuery, userChatCodes])

  const selectionMeta = langSheetSelection ? findLanguage(langSheetSelection) : null
  const selectionIsExisting = langSheetSelection ? userChatCodes.includes(langSheetSelection) : false
  const currentLangMeta = lang !== 'auto' ? findLanguage(lang) : null

  return (
    <main className="app">
      {/* Compact 56px header */}
      <header className="app-header" ref={menuRef}>
        <span className="app-title">Iris</span>
        {currentLangMeta && (
          <span className="lang-pill" data-testid="lang-pill">{currentLangMeta.name}</span>
        )}
        <button
          className="more-btn"
          aria-label="More"
          onClick={() => setMenuOpen((v) => !v)}
          data-testid="more-btn"
        >
          {/* three dots — horizontal */}
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <circle cx="4" cy="10" r="1.8" />
            <circle cx="10" cy="10" r="1.8" />
            <circle cx="16" cy="10" r="1.8" />
          </svg>
        </button>
        {menuOpen && (
          <div className="more-menu" data-testid="more-menu">
            <div className="more-menu-email">
              <span className="more-menu-label">SIGNED IN AS</span>
              <span className="more-menu-user">{user.email}</span>
            </div>
            <button
              className="more-menu-item"
              onClick={() => { setMenuOpen(false); setProgressOpen(true) }}
              data-testid="progress-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="12" width="4" height="9" rx="1" />
                <rect x="10" y="7" width="4" height="14" rx="1" />
                <rect x="17" y="2" width="4" height="19" rx="1" />
              </svg>
              Progress
            </button>
            <button
              className="more-menu-item"
              onClick={() => { setMenuOpen(false); setLettersOpen(true) }}
              data-testid="letters-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="M2 7l10 7 10-7" />
              </svg>
              Letters
              {lettersUnread > 0 && (
                <span className="more-menu-badge">{lettersUnread}</span>
              )}
            </button>
            <button
              className="more-menu-item"
              onClick={() => { setMenuOpen(false); setBillingOpen(true) }}
              data-testid="billing-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <path d="M2 10h20" />
              </svg>
              Billing
              {balance !== null && (
                <span className="more-menu-balance">{balance.toLocaleString()} cr</span>
              )}
            </button>
            <div className="more-menu-divider" />
            <button
              className="more-menu-item"
              onClick={openLangSheet}
              data-testid="change-language-btn"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
              </svg>
              Change language
            </button>
            {currentLangMeta?.romanization && (
              <button
                className="more-menu-item"
                onClick={() => { setMenuOpen(false); setScriptDisplayOpen(true) }}
                data-testid="text-display-btn"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 7h16M4 12h10M4 17h7" />
                </svg>
                Text display
              </button>
            )}
            <button
              className="more-menu-item more-menu-signout"
              onClick={signOut}
              data-testid="sign-out-btn"
            >
              Sign out
            </button>
            <div className="more-menu-divider" />
            <div className="more-menu-legal">
              <a href="/terms" target="_blank" rel="noopener">Terms</a>
              {' · '}
              <a href="/privacy" target="_blank" rel="noopener">Privacy</a>
            </div>
          </div>
        )}
      </header>

      {displayItems.length === 0 && status === 'idle' ? (
        <section className="transcript transcript-empty">
          <p className="hint">{(() => {
            if (!lang || lang === 'auto') return 'Hold the button (or Space) and say something.'
            const meta = findLanguage(lang)
            if (!meta) return 'Hold the button (or Space) and say something.'
            if (lang === 'eng') return 'Hold the button (or Space) and say something. Try mixing English with your own language.'
            return `Hold the button (or Space) and say something. Try mixing ${meta.english} and English.`
          })()}</p>
        </section>
      ) : (
        <Virtuoso
          ref={virtuosoRef}
          className="transcript"
          data={displayItems}
          initialTopMostItemIndex={Math.max(displayItems.length - 1, 0)}
          atBottomStateChange={(b) => { atBottomRef.current = b; setAtBottom(b) }}
          atBottomThreshold={100}
          followOutput={(isAtBottom) => (isAtBottom ? 'auto' : false)}
          components={{
            Header: () => <div style={{ height: '0.75rem' }} />,
            // No Footer — its space lives inside the last item's paddingBottom so
            // scrollToIndex('LAST', 'end') lands at the absolute scroll end and
            // cannot snap the user back up.
          }}
          computeItemKey={(_index, item) =>
            item.type === 'turn' ? item.key
            : item.type === 'quest-notice' ? item.key
            : '__partial__'
          }
          itemContent={(_index, item) => {
            // Extra paddingBottom on the last item replaces the removed Footer and
            // ensures there is breathing room below the last turn without creating
            // a gap between the scrollToIndex target and the absolute scroll end.
            const isLast = _index === displayItems.length - 1
            const pb = isLast ? '1.5rem' : '0.75rem'
            if (item.type === 'quest-notice') {
              return (
                <div style={{ paddingBottom: pb }}>
                  <div
                    className={`quest-notice-inline${item.noticeType === 'completed' ? ' quest-notice-inline-complete' : ''}`}
                    role="status"
                    aria-live="polite"
                  >
                    {item.noticeType === 'completed' ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                        <path d="M22 4L12 14.01l-3-3"/>
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                        <circle cx="12" cy="12" r="10"/>
                        <path d="M12 8v4M12 16h.01"/>
                      </svg>
                    )}
                    <span>
                      {item.noticeType === 'completed' ? 'Quest complete' : 'Quest failed'}
                      {item.text ? ` — ${item.text}` : ''}
                    </span>
                  </div>
                </div>
              )
            }
            if (item.type === 'partial') {
              return (
                <div style={{ paddingBottom: pb }}>
                  <div className="turn turn-assistant">
                    <div className="role">{currentSpeakerName}</div>
                    <div className="text">
                      {item.segments ? (
                        // Segments present: render text runs and badge chips inline.
                        item.segments.map((seg, si) => {
                          if (seg.kind === 'badge') {
                            return (
                              <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                                <BadgeChip label={seg.label} status={seg.status} icon={seg.icon} />
                              </div>
                            )
                          }
                          if (seg.kind === 'badge-loading') {
                            return (
                              <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                                <LoadingBadgeChip label={seg.label} icon={seg.icon} />
                              </div>
                            )
                          }
                          if (seg.kind === 'badge-cancelled') {
                            return (
                              <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                                <CancelledBadgeChip label={seg.label} icon={seg.icon} />
                              </div>
                            )
                          }
                          if (seg.kind === 'badge-error') {
                            return (
                              <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                                <FailedBadgeChip
                                  label={seg.label}
                                  icon={seg.icon}
                                  errorDetail={seg.error_detail}
                                  errorHeading={seg.error_heading}
                                  toolName={seg.tool_name}
                                  onRetry={seg.tool_name ? () => retryActivity(seg.tool_name!) : undefined}
                                />
                              </div>
                            )
                          }
                          return (
                            <span key={si}>
                              {lang && lang !== 'auto'
                                ? <WordHoverText text={seg.text} lang={lang} />
                                : seg.text}
                            </span>
                          )
                        })
                      ) : (
                        // No badges yet: flat text as before.
                        lang && lang !== 'auto'
                          ? <WordHoverText text={item.text} lang={lang} />
                          : item.text
                      )}
                    </div>
                  </div>
                </div>
              )
            }
            const turn = item.turn
            // Skip assistant turns that have no text, no segments, and no widgets.
            // These are empty bubbles that result from tool-interaction-only turns.
            const hasContent = turn.text.trim() ||
              (turn.segments && turn.segments.some(s => s.kind === 'text' && s.text.trim())) ||
              (turn.widgets && turn.widgets.length > 0)
            if (turn.role === 'assistant' && !hasContent) return null
            return (
              <div style={{ paddingBottom: pb }}>
              <div className={`turn turn-${turn.role}`}>
                <div className="role">
                  {turn.role === 'user' ? 'You' : (turn.speakerName || 'Iris')}
                  {/* Replay button: shown for assistant turns with speakable text.
                      After live render, turn.audio holds the blob.
                      After reload, turn.messageId lets us lazily fetch TTS on demand.
                      Badge-only turns (no text) are excluded: turn.text is empty. */}
                  {turn.role === 'assistant' && turn.text.trim() && (turn.audio || turn.messageId) && (
                    <button
                      className="replay"
                      onClick={async () => {
                        const turnIdx = _index
                        if (playingTurnIndex === turnIdx && playbackRef.current) {
                          if (playbackRef.current.playing) {
                            playbackRef.current.pause()
                            setPlayingTurnIndex(null)
                          } else {
                            playbackRef.current.resume()
                            setPlayingTurnIndex(turnIdx)
                          }
                          return
                        }
                        // Resolve audio blob: use cached live blob, or lazily fetch via TTS endpoint.
                        let blob: Blob | undefined = turn.audio
                        if (!blob && turn.messageId) {
                          blob = ttsAudioCacheRef.current.get(turn.messageId)
                          if (!blob) {
                            try {
                              const r = await fetch(`/api/tts?message_id=${encodeURIComponent(turn.messageId)}`)
                              if (r.ok) {
                                blob = await r.blob()
                                ttsAudioCacheRef.current.set(turn.messageId, blob)
                              }
                            } catch {}
                          }
                        }
                        if (!blob) return
                        try {
                          const handle = await playBlob(blob)
                          playbackRef.current = handle
                          setPlayingTurnIndex(turnIdx)
                          handle.done.then(() => {
                            if (playbackRef.current === handle) {
                              playbackRef.current = null
                              setPlayingTurnIndex(null)
                            }
                          })
                        } catch {}
                      }}
                      title={playingTurnIndex === _index ? 'Pause' : 'Play'}
                      aria-label={playingTurnIndex === _index ? 'Pause audio' : 'Replay audio'}
                    >
                      {playingTurnIndex === _index ? (
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                          <rect x="1.5" y="1.5" width="2.5" height="7" rx="0.5"/>
                          <rect x="6" y="1.5" width="2.5" height="7" rx="0.5"/>
                        </svg>
                      ) : (
                        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                          <path d="M2 1.5 L8.5 5 L2 8.5 Z"/>
                        </svg>
                      )}
                    </button>
                  )}
                </div>
                {turn.segments ? (
                  <div className="text">
                    {turn.segments.map((seg, si) => {
                      if (seg.kind === 'badge') {
                        return (
                          // Each badge gets its own block line with a small gap above and below.
                          <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                            <BadgeChip label={seg.label} status={seg.status} icon={seg.icon} />
                          </div>
                        )
                      }
                      if (seg.kind === 'badge-loading') {
                        return (
                          <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                            <LoadingBadgeChip label={seg.label} icon={seg.icon} />
                          </div>
                        )
                      }
                      if (seg.kind === 'badge-cancelled') {
                        return (
                          <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                            <CancelledBadgeChip label={seg.label} icon={seg.icon} />
                          </div>
                        )
                      }
                      if (seg.kind === 'badge-error') {
                        return (
                          <div key={si} style={{ display: 'block', margin: '4px 0' }}>
                            <FailedBadgeChip
                              label={seg.label}
                              icon={seg.icon}
                              errorDetail={seg.error_detail}
                              errorHeading={seg.error_heading}
                              toolName={seg.tool_name}
                              onRetry={seg.tool_name ? () => retryActivity(seg.tool_name!) : undefined}
                            />
                          </div>
                        )
                      }
                      // blockIndex = count of text segments before this one (badges excluded).
                      const blockIndex = turn.segments!.slice(0, si).filter((s) => s.kind === 'text').length
                      return (
                        <span key={si}>
                          {turn.role === 'assistant' && lang && lang !== 'auto'
                            ? <TranslateSwapBlock text={seg.text} lang={lang} messageId={turn.messageId} blockIndex={blockIndex} />
                            : seg.text}
                        </span>
                      )
                    })}
                  </div>
                ) : (turn.text && !isJson(turn.text) && (
                  <div className="text">
                    {turn.role === 'assistant' && lang && lang !== 'auto'
                      ? <TranslateSwapBlock text={turn.text} lang={lang} messageId={turn.messageId} blockIndex={0} />
                      : turn.text}
                  </div>
                ))}
                {turn.romanization && (
                  <div className="text text-romanization">{turn.romanization}</div>
                )}
                {turn.widgets?.map((wt) => {
                  const isAbandoned = widgetAbandoned.has(wt.widget.widget_id)
                  if (wt.widget.type === 'flashcard-matching') {
                    if (isAbandoned && !wt.result) {
                      const fc = wt.widget as FlashcardMatchingWidget
                      return <AbandonedExercise key={wt.widget.widget_id} widgetClass="fc-widget" title="Flashcards" count={fc.cards.length} />
                    }
                    return wt.result ? (
                      <FlashcardResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as FlashcardMatchingWidget}
                        cards={wt.result.cards as FlashcardMatchingCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : (() => {
                      // Restore in-progress state after reconnect / app-switch.
                      // The server sends widget_in_progress on every reconnect;
                      // we pass initialIndex + savedAnswers so the component
                      // resumes at the right card with prior answers intact.
                      const inProgress = widgetInProgress.get(wt.widget.widget_id)
                      const fcCards = (wt.widget as FlashcardMatchingWidget).cards
                      let savedAnswersMap: Map<string, number> | undefined
                      if (inProgress?.answers?.length) {
                        savedAnswersMap = new Map()
                        inProgress.answers.forEach((a) => {
                          const card = fcCards[a.item_index]
                          if (card) {
                            const ans = a.answer as { selected_index: number }
                            savedAnswersMap!.set(card.card_id, ans.selected_index)
                          }
                        })
                      }
                      const resumeIndex = inProgress?.currentItem ?? 0
                      return (
                        // Key includes resumeIndex so component remounts when
                        // widget_in_progress arrives with a non-zero currentItem.
                        <FlashcardActive
                          key={`${wt.widget.widget_id}-${resumeIndex}`}
                          widget={wt.widget as FlashcardMatchingWidget}
                          initialIndex={resumeIndex}
                          savedAnswers={savedAnswersMap}
                          onSubmit={(answers) => {
                            const ws = wsRef.current
                            if (!ws) return
                            answers.forEach((a, i) => {
                              ws.send(JSON.stringify({
                                type: 'widget_answer',
                                widget_id: wt.widget.widget_id,
                                item_index: i,
                                client_answer_id: `${wt.widget.widget_id}-${i}`,
                                answer: { selected_index: a.selected_index },
                              }))
                            })
                            ws.send(JSON.stringify({ type: 'widget_finish', widget_id: wt.widget.widget_id }))
                          }}
                        />
                      )
                    })()
                  } else if (wt.widget.type === 'flashcard-freeform') {
                    if (isAbandoned && !wt.result) {
                      return <AbandonedExercise key={wt.widget.widget_id} widgetClass="fcf-widget" title="Translate" count={1} />
                    }
                    return wt.result ? (
                      <FlashcardFreeformResult
                        key={wt.widget.widget_id}
                        result={wt.result as FlashcardFreeformResultType}
                        xpAward={(wt.result as any)?.xp_award}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : (
                      <FlashcardFreeformActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as FlashcardFreeformWidget}
                        onSubmit={(answer) => {
                          const ws = wsRef.current
                          if (!ws) return
                          ws.send(JSON.stringify({
                            type: 'widget_answer',
                            widget_id: wt.widget.widget_id,
                            item_index: 0,
                            client_answer_id: `${wt.widget.widget_id}-0`,
                            answer: { typed_answer: answer },
                          }))
                          ws.send(JSON.stringify({ type: 'widget_finish', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    )
                  } else if (wt.widget.type === 'gender-pick') {
                    if (isAbandoned && !wt.result) {
                      const gp = wt.widget as GenderPickWidget
                      return <AbandonedExercise key={wt.widget.widget_id} widgetClass="gp-widget" title="Gender" count={gp.cards.length} />
                    }
                    return wt.result ? (
                      <GenderPickResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as GenderPickWidget}
                        cards={wt.result.cards as GenderPickCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        xpAward={(wt.result as any)?.xp_award}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : (
                      <GenderPickActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as GenderPickWidget}
                        onSubmit={(answers) => {
                          const ws = wsRef.current
                          if (!ws) return
                          answers.forEach((a, i) => {
                            ws.send(JSON.stringify({
                              type: 'widget_answer',
                              widget_id: wt.widget.widget_id,
                              item_index: i,
                              client_answer_id: `${wt.widget.widget_id}-${i}`,
                              answer: { selected_article: a.selected_article },
                            }))
                          })
                          ws.send(JSON.stringify({ type: 'widget_finish', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    )
                  } else if (wt.widget.type === 'definition') {
                    if (isAbandoned && !wt.result) {
                      const dw = wt.widget as DefinitionWidget
                      return <AbandonedExercise key={wt.widget.widget_id} widgetClass="def-widget" title="Definitions" count={(dw as unknown as { cards?: unknown[] }).cards?.length ?? 1} />
                    }
                    return wt.result ? (
                      <DefinitionResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as DefinitionWidget}
                        cards={wt.result.cards as DefinitionCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : (
                      <DefinitionActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as DefinitionWidget}
                        onSubmit={(answers) => {
                          const ws = wsRef.current
                          if (!ws) return
                          answers.forEach((a, i) => {
                            ws.send(JSON.stringify({
                              type: 'widget_answer',
                              widget_id: wt.widget.widget_id,
                              item_index: i,
                              client_answer_id: `${wt.widget.widget_id}-${i}`,
                              answer: { answer: a.answer },
                            }))
                          })
                          ws.send(JSON.stringify({ type: 'widget_finish', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    )
                  } else if (wt.widget.type === 'fill-blank') {
                    if (isAbandoned && !wt.result) {
                      const fb = wt.widget as FillBlankWidget
                      return <AbandonedExercise key={wt.widget.widget_id} widgetClass="fb-widget" title="Fill Blank" count={fb.cards.length} />
                    }
                    return wt.result ? (
                      <FillBlankResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as FillBlankWidget}
                        cards={wt.result.cards as FillBlankCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        xpAward={(wt.result as any)?.xp_award}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : (
                      <FillBlankActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as FillBlankWidget}
                        onSubmit={(answers) => {
                          const ws = wsRef.current
                          if (!ws) return
                          answers.forEach((a, i) => {
                            ws.send(JSON.stringify({
                              type: 'widget_answer',
                              widget_id: wt.widget.widget_id,
                              item_index: i,
                              client_answer_id: `${wt.widget.widget_id}-${i}`,
                              answer: { typed_answer: a.typed_answer },
                            }))
                          })
                          ws.send(JSON.stringify({ type: 'widget_finish', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    )
                  } else if (wt.widget.type === 'generated-quiz') {
                    const qWidget = wt.widget as GeneratedQuizWidget
                    const qResult = wt.result
                    const qCurrentIdx = quizProgress.get(qWidget.widget_id) ?? 0
                    if (isAbandoned && !qResult) {
                      return <AbandonedExercise key={qWidget.widget_id} widgetClass="quiz-widget" title="Quiz" count={qWidget.questions.length} />
                    }
                    return (
                      <QuizChatEntry
                        key={qWidget.widget_id}
                        widget={qWidget}
                        result={qResult ? { score: qResult.score, total: qResult.total } : null}
                        currentIndex={qCurrentIdx}
                        onOpen={() => {
                          const idx = loadProgress(qWidget.widget_id)
                          setQuizProgress((m) => { const n = new Map(m); n.set(qWidget.widget_id, idx); return n })
                          setQuizOpenId(qWidget.widget_id)
                          // Exit live mode when user opens the quiz overlay.
                          if (liveActive || liveStarting) {
                            liveRecorderRef.current.stop()
                            wsRef.current?.send(JSON.stringify({ type: 'live_stop' }))
                            liveReadyRef.current = false
                            pendingChunksRef.current = []
                            setLiveActive(false)
                            setLiveStarting(false)
                            setLiveCaption('')
                          }
                        }}
                      />
                    )
                  }
                  return null
                })}
              </div>
              </div>
            )
          }}
        />
      )}

      {error && (
        <div className="error">
          {error.includes('\n\n')
            ? error.split('\n\n').map((para, i) => (
                <p key={i} style={{ margin: i === 0 ? '0' : '0.5em 0 0' }}>{para}</p>
              ))
            : error}
        </div>
      )}

      {timerEnabled && (
        <div className="timer-container">
          <TimerCountdown
            duration={timerDuration}
            active={timerActive}
            onTimeout={handleTimeout}
          />
          {strikes > 0 && (
            <div className="strike-indicator">
              Strikes: {strikes}/{maxStrikes}
            </div>
          )}
        </div>
      )}

      <footer>
        {liveActive ? (
          <button
            className="mic mic-live"
            onClick={exitLive}
            title="End the live call (mic stays open while on)"
          >
            end call
          </button>
        ) : activityPreparing ? (
          // Activity tool is running server-side. Talk is blocked; show
          // "preparing activity..." throughout the tool call window.
          // NOTE: status stays 'speaking' until done fires (which arrives
          // after tool_badge), so the old check `status !== 'speaking'`
          // prevented this from ever rendering — removed.
          <button
            className="mic mic-preparing"
            disabled={true}
            aria-label="Preparing activity, please wait"
          >
            preparing activity…
          </button>
        ) : (
          <button
            className={`mic mic-${status}`}
            onMouseDown={startTalk}
            onMouseUp={stopTalk}
            onMouseLeave={() => status === 'listening' && stopTalk()}
            onTouchStart={startTalk}
            onTouchEnd={stopTalk}
            disabled={(status !== 'idle' && status !== 'listening' && status !== 'speaking') || !!quizOpenId}
            title={quizOpenId ? 'Mic paused while quiz is open' : undefined}
          >
            {status === 'connecting' && 'connecting…'}
            {status === 'reconnecting' && 'reconnecting…'}
            {status === 'idle' && 'hold to talk'}
            {status === 'listening' && 'listening…'}
            {status === 'thinking' && 'thinking…'}
            {status === 'speaking' && 'speaking…'}
            {status === 'error' && 'disconnected'}
          </button>
        )}
        {activityPreparing && !liveActive ? (
          // While an activity is being prepared, the live button becomes "cancel".
          <button
            className="live-toggle"
            onClick={cancelActivity}
            title="Cancel activity generation"
          >
            cancel
          </button>
        ) : (
          <button
            className={`live-toggle${liveActive ? ' live-toggle-on' : ''}`}
            onClick={liveActive ? exitLive : enterLive}
            disabled={
              liveStarting ||
              status === 'connecting' ||
              status === 'reconnecting' ||
              status === 'error' ||
              (!liveActive && status !== 'idle' && status !== 'speaking')
            }
            title={liveActive ? 'Stop live call' : 'Start live call (continuous mic, server VAD)'}
          >
            {liveStarting ? 'starting…' : liveActive ? 'live ●' : 'go live'}
          </button>
        )}
      </footer>

      {/* Change language bottom sheet */}
      {langSheetOpen && (
        <div
          className="lang-sheet-overlay"
          onClick={() => setLangSheetOpen(false)}
          data-testid="lang-sheet-overlay"
        >
          <div className="lang-sheet" onClick={(e) => e.stopPropagation()} data-testid="lang-sheet">
            <div className="lang-sheet-title-row">
              <h2 className="lang-sheet-title">Change language</h2>
            </div>
            <p className="lang-sheet-copy">
              Each language has its own ongoing chat with Iris. Pick one to continue it,
              or start one for a new language.
            </p>
            <input
              type="text"
              className="lang-sheet-search"
              placeholder="Search 50+ languages"
              value={langSheetQuery}
              onChange={(e) => {
                setLangSheetQuery(e.target.value)
              }}
              autoComplete="off"
              data-testid="lang-sheet-search"
            />
            <div className="lang-sheet-lists">
              {sheetUserChats.length > 0 && (
                <>
                  <div className="lang-sheet-section">YOUR CHATS</div>
                  <ul className="lang-sheet-list" role="listbox">
                    {sheetUserChats.map((meta) => {
                      if (!meta) return null
                      const isCurrent = meta.code === lang
                      const isSelected = meta.code === langSheetSelection
                      return (
                        <li
                          key={meta.code}
                          role="option"
                          aria-selected={isSelected}
                          className={`lang-sheet-item${isSelected ? ' is-selected' : ''}`}
                          onClick={() => setLangSheetSelection(meta.code)}
                        >
                          <span className="lang-sheet-item-name">{meta.name}</span>
                          <span className="lang-sheet-item-sub">{meta.english}</span>
                          {isCurrent && (
                            <svg className="lang-sheet-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-label="current">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
              <div className="lang-sheet-section">ALL LANGUAGES</div>
              <ul className="lang-sheet-list" role="listbox">
                {sheetAllLangs.map((meta) => {
                  const isSelected = meta.code === langSheetSelection
                  return (
                    <li
                      key={meta.code}
                      role="option"
                      aria-selected={isSelected}
                      className={`lang-sheet-item${isSelected ? ' is-selected' : ''}`}
                      onClick={() => setLangSheetSelection(meta.code)}
                    >
                      <span className="lang-sheet-item-name">{meta.name}</span>
                      <span className="lang-sheet-item-sub">{meta.english}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
            <div className="lang-sheet-footer">
              {selectionMeta && (
                <button
                  className="lang-sheet-confirm"
                  onClick={confirmLangSheet}
                  data-testid="lang-sheet-confirm"
                >
                  {selectionIsExisting
                    ? `Continue in ${selectionMeta.name}`
                    : `Start in ${selectionMeta.name}`}
                </button>
              )}
              <button
                className="lang-sheet-cancel"
                onClick={() => setLangSheetOpen(false)}
                data-testid="lang-sheet-cancel"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}


      {billingOpen && (
        <BillingPage onClose={() => setBillingOpen(false)} />
      )}
      {progressOpen && (
        <ProgressPage
          lang={lang !== 'auto' ? lang : 'deu'}
          langName={currentLangMeta?.english ?? 'German'}
          onClose={() => setProgressOpen(false)}
        />
      )}
      {lettersOpen && (
        <LettersPage onClose={() => setLettersOpen(false)} />
      )}

      {/* Script preference modal — first-time prompt from server */}
      {scriptPrompt && (
        <ScriptPreferenceModal
          prompt={scriptPrompt}
          currentMode={scriptMode}
          onSelect={(mode) => {
            setScriptMode(mode)
            setScriptPrompt(null)
            wsRef.current?.send(JSON.stringify({
              type: 'script_preference_set',
              lang: scriptPrompt.lang_code,
              mode,
            }))
          }}
          onDismiss={() => setScriptPrompt(null)}
        />
      )}

      {/* Script display picker — opened from ... menu */}
      {scriptDisplayOpen && currentLangMeta?.romanization && (
        <ScriptPreferenceModal
          prompt={{
            lang_code: currentLangMeta.code,
            lang_name: currentLangMeta.name,
            romanization_system: currentLangMeta.romanization.system,
            example_native: currentLangMeta.romanization.example_native,
            example_roman: currentLangMeta.romanization.example_roman,
          }}
          currentMode={scriptMode}
          onSelect={(mode) => {
            setScriptMode(mode)
            setScriptDisplayOpen(false)
            wsRef.current?.send(JSON.stringify({
              type: 'script_preference_set',
              lang: currentLangMeta.code,
              mode,
            }))
          }}
          onDismiss={() => setScriptDisplayOpen(false)}
        />
      )}

      {/* Full-screen quiz overlay — portal, renders into document.body */}
      {quizOpenId && (() => {
        // Find the matching widget turn in history (search from most recent)
        for (let ti = history.length - 1; ti >= 0; ti--) {
          const turn = history[ti]
          if (turn.role !== 'assistant') continue
          for (const wt of turn.widgets || []) {
            if (wt.widget.widget_id !== quizOpenId) continue
            if (wt.widget.type !== 'generated-quiz') continue
            const qWidget = wt.widget as GeneratedQuizWidget
            const qResult = wt.result
            const clientResults = quizClientResults.get(qWidget.widget_id)
            const saveState = quizSaveMap.get(qWidget.widget_id)

            const handleRetakeSave = () => {
              const lastAnswers = quizLastAnswers.get(qWidget.widget_id) ?? []
              setQuizSaveMap((m) => { const n = new Map(m); n.set(qWidget.widget_id, 'saving'); return n })
              // Reset save timeout on retry.
              const prevTimer = quizSaveTimers.current.get(qWidget.widget_id)
              if (prevTimer) clearTimeout(prevTimer)
              const saveTimer = setTimeout(() => {
                setQuizSaveMap((m) => {
                  const cur = m.get(qWidget.widget_id)
                  if (cur === 'saving') {
                    const n = new Map(m); n.set(qWidget.widget_id, 'error'); return n
                  }
                  return m
                })
                quizSaveTimers.current.delete(qWidget.widget_id)
              }, 12000)
              quizSaveTimers.current.set(qWidget.widget_id, saveTimer)
              const ws = wsRef.current
              if (!ws) return
              lastAnswers.forEach((a, i) => {
                ws.send(JSON.stringify({
                  type: 'widget_answer',
                  widget_id: qWidget.widget_id,
                  item_index: i,
                  client_answer_id: `${qWidget.widget_id}-${i}`,
                  answer: a,
                }))
              })
              ws.send(JSON.stringify({ type: 'widget_finish', widget_id: qWidget.widget_id }))
            }

            const handleCloseResults = () => {
              // Clear client results so next open uses server results
              setQuizClientResults((m) => { const n = new Map(m); n.delete(qWidget.widget_id); return n })
              setQuizSaveMap((m) => { const n = new Map(m); n.delete(qWidget.widget_id); return n })
              setQuizOpenId(null)
            }

            // If the user just submitted this session: show results immediately.
            // Use server results if they've arrived (may contain "almost" upgrades),
            // else use client-computed results.
            if (clientResults) {
              const displayItems =
                qResult ? (qResult.items as GeneratedQuizItemResult[]) : clientResults
              const displayScore = computeQuizScore(displayItems)
              return (
                <QuizResultsScreen
                  key={`results-${qWidget.widget_id}`}
                  widget={qWidget}
                  items={displayItems}
                  score={displayScore}
                  total={displayItems.length}
                  saveState={saveState}
                  onRetrySave={saveState === 'error' ? handleRetakeSave : undefined}
                  work_on={(qResult as import('../shared/types/widgets').GeneratedQuizResult)?.work_on}
                  xpAward={(qResult as any)?.xp_award}
                  exitLabel={quizOpenSource === 'words' ? 'Back to words' : 'Back to chat'}
                  onRetake={() => {
                    wsRef.current?.send(JSON.stringify({
                      type: 'widget_retake',
                      widget_id: qWidget.widget_id,
                    }))
                    setQuizClientResults((m) => { const n = new Map(m); n.delete(qWidget.widget_id); return n })
                    setQuizOpenId(null)
                  }}
                  onClose={handleCloseResults}
                />
              )
            }

            // Previous session: results already in history from server.
            if (qResult) {
              return (
                <QuizResultsScreen
                  key={qWidget.widget_id}
                  widget={qWidget}
                  items={qResult.items as GeneratedQuizItemResult[]}
                  score={qResult.score}
                  total={qResult.total}
                  work_on={(qResult as import('../shared/types/widgets').GeneratedQuizResult)?.work_on}
                  xpAward={(qResult as any)?.xp_award}
                  exitLabel={quizOpenSource === 'words' ? 'Back to words' : 'Back to chat'}
                  onRetake={() => {
                    wsRef.current?.send(JSON.stringify({
                      type: 'widget_retake',
                      widget_id: qWidget.widget_id,
                    }))
                    setQuizOpenId(null)
                  }}
                  onClose={() => setQuizOpenId(null)}
                />
              )
            }

            // Quiz was submitted this session but results haven't arrived from
            // the server yet (user closed and reopened before widget_result).
            if (quizSubmittedIds.has(qWidget.widget_id)) {
              return (
                <QuizResultsSkeleton
                  key={`skeleton-${qWidget.widget_id}`}
                  widget={qWidget}
                  onClose={() => setQuizOpenId(null)}
                />
              )
            }

            // Quiz not yet submitted: show questions.
            return (
              <QuizFullScreen
                key={qWidget.widget_id}
                widget={qWidget}
                initialIndex={quizProgress.get(qWidget.widget_id) ?? 0}
                perItemResults={quizPerItemResults.get(qWidget.widget_id)}
                onAnswer={(answer, itemIndex) => {
                  // Send widget_answer immediately on each answer so the server
                  // can grade it and reply with widget_item_graded.
                  const ws = wsRef.current
                  if (ws) {
                    ws.send(JSON.stringify({
                      type: 'widget_answer',
                      widget_id: qWidget.widget_id,
                      item_index: itemIndex,
                      client_answer_id: `${qWidget.widget_id}-${itemIndex}`,
                      answer,
                    }))
                  }
                }}
                onComplete={(answers) => {
                  // Build client-side results immediately so the results screen
                  // appears without waiting for the server.
                  const clientRes = buildClientResults(qWidget, answers)
                  setQuizClientResults((m) => { const n = new Map(m); n.set(qWidget.widget_id, clientRes); return n })
                  setQuizLastAnswers((m) => { const n = new Map(m); n.set(qWidget.widget_id, answers); return n })
                  setQuizSaveMap((m) => { const n = new Map(m); n.set(qWidget.widget_id, 'saving'); return n })
                  // Track that this quiz was submitted (for skeleton on reopen)
                  setQuizSubmittedIds((s) => { const n = new Set(s); n.add(qWidget.widget_id); return n })
                  // Start a 12s save timeout — if widget_result hasn't arrived,
                  // flip to 'error' so the user sees "Couldn't save" with retry.
                  const prevTimer = quizSaveTimers.current.get(qWidget.widget_id)
                  if (prevTimer) clearTimeout(prevTimer)
                  const saveTimer = setTimeout(() => {
                    setQuizSaveMap((m) => {
                      const cur = m.get(qWidget.widget_id)
                      if (cur === 'saving') {
                        const n = new Map(m); n.set(qWidget.widget_id, 'error'); return n
                      }
                      return m
                    })
                    quizSaveTimers.current.delete(qWidget.widget_id)
                  }, 12000)
                  quizSaveTimers.current.set(qWidget.widget_id, saveTimer)
                  // widget_answer messages were already sent per-answer via onAnswer.
                  // Only widget_finish remains.
                  const ws = wsRef.current
                  if (ws) {
                    ws.send(JSON.stringify({ type: 'widget_finish', widget_id: qWidget.widget_id }))
                  }
                }}
                onClose={(currentIndex) => {
                  // Tell the server the pending widget was abandoned so a
                  // retake or new quiz is not blocked by the duplicate guard.
                  wsRef.current?.send(JSON.stringify({
                    type: 'widget_cancel',
                    widget_id: qWidget.widget_id,
                  }))
                  setQuizProgress((m) => {
                    const n = new Map(m)
                    n.set(qWidget.widget_id, currentIndex)
                    return n
                  })
                  setQuizOpenId(null)
                }}
              />
            )
          }
        }
        return null
      })()}

      {/* Full-screen word study overlay */}
      {wordStudyDef && (
        <WordStudyView
          def={wordStudyDef}
          onClose={() => setWordStudyDef(null)}
        />
      )}
    </main>
  )
}

// ---- ScriptPreferenceModal ----

interface ScriptPreferenceModalProps {
  prompt: ScriptPreferencePrompt
  currentMode: 'native' | 'romanized' | 'both' | null
  onSelect: (mode: 'native' | 'romanized' | 'both') => void
  onDismiss: () => void
}

function ScriptPreferenceModal({ prompt, currentMode, onSelect, onDismiss }: ScriptPreferenceModalProps) {
  return (
    <div
      className="script-pref-overlay"
      onClick={onDismiss}
      data-testid="script-pref-overlay"
    >
      <div
        className="script-pref-sheet"
        onClick={(e) => e.stopPropagation()}
        data-testid="script-pref-sheet"
      >
        <h2 className="script-pref-title">How would you like to see {prompt.lang_name} text?</h2>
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
        <button className="script-pref-dismiss" onClick={onDismiss}>
          Not now
        </button>
      </div>
    </div>
  )
}
