/**
 * useWebSocket — WS lifecycle + message dispatch for IrisAppV2.
 *
 * Opens a WebSocket to the given URL, manages reconnects, and dispatches
 * incoming messages to the provided handlers. Fires store.send(connected)
 * on open and store.send(disconnect) on close (stream-after-close: does
 * NOT abort in-flight server work on disconnect).
 *
 * Returns a ref-stable send function and binary sendBinary function.
 */

import { useCallback, useEffect, useRef } from 'react'
import { useConversationStore } from '../store/conversation'
import { appendEvent, ClientEventLog } from '../client-event-log'
import type { AudioQueueHandle } from './useAudioQueue'
import type {
  ContentBlock, WidgetContentBlock, ToolBadgeContentBlock, LessonCardContentBlock,
  SceneLineBlock,
  PronunciationAttempt,
} from '../../shared/types/widgets'
import type { TurnSegment, WidgetRecord } from '../../shared/iris-types'

// ---- Scene event types ----

export interface SceneLinePayload {
  line_id: string
  speaker_id: 'lena' | 'max' | 'sophie'
  text_de: string
  text_en: string
  audio_url?: string
  clip_duration_ms?: number
}

export interface SceneEventPayload {
  scene_id: string
  script_id: string
  title_de: string
  title_en: string
  where_de: string
  cefr_level: string
  lines: SceneLinePayload[]
}

/**
 * Convert content_blocks from the history message to TurnSegment[].
 * Mirrors segmentsFromContentBlocks() in IrisAppV1.tsx.
 */
function segmentsFromContentBlocks(blocks: ContentBlock[]): TurnSegment[] {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  const hasLessonCard = blocks.some((b) => b.type === 'lesson-card')
  if (!hasBadge && !hasLessonCard) {
    // No badges or lesson cards — flatten text blocks into a single text segment.
    const text = blocks
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
      .map((b) => b.text)
      .join('')
    return [{ type: 'text', text }]
  }
  const segs: TurnSegment[] = []
  for (const b of blocks) {
    if (b.type === 'text') {
      segs.push({ type: 'text', text: b.text })
    } else if (b.type === 'lesson-card') {
      const lc = b as LessonCardContentBlock
      segs.push({
        type: 'lesson-card',
        topic_slug: lc.topic_slug,
        title_en: lc.title_en,
        explanation_en: lc.explanation_en,
        examples: lc.examples,
      })
    } else if (b.type === 'tool_badge') {
      const tb = b as ToolBadgeContentBlock
      if (tb.status === 'cancelled') {
        segs.push({ type: 'badge-cancelled', label: tb.label, icon: tb.icon })
      } else if (tb.status === 'error') {
        segs.push({
          type: 'badge-error',
          label: tb.label,
          icon: tb.icon,
          error_detail: tb.error_detail,
          error_heading: tb.error_heading,
          tool_name: tb.tool_name,
          tool_input: tb.tool_input,
        })
      } else {
        segs.push({ type: 'badge', label: tb.label, status: tb.status, icon: tb.icon })
      }
    }
    // widget blocks rendered separately via turn.widgets
  }
  return segs.length > 0 ? segs : [{ type: 'text', text: '' }]
}

/**
 * Extract WidgetRecord[] from content_blocks.
 * Mirrors the widgetBlocks mapping in IrisAppV1.tsx history handler.
 */
function widgetsFromContentBlocks(blocks: ContentBlock[]): WidgetRecord[] {
  return blocks
    .filter((b): b is WidgetContentBlock => b.type === 'widget')
    .map((wb) => ({
      session_id: wb.widget_id,
      widget: wb.payload,
      status: (wb.status === 'completed' ? 'complete' : wb.status === 'active' ? 'in_progress' : 'abandoned') as 'in_progress' | 'complete' | 'abandoned',
      result: wb.result ?? (wb.response ? wb.response as unknown : undefined),
    }))
}

interface ServerMsg {
  type: string
  [key: string]: unknown
}

/** Shape of a widget_item_graded server message. */
export interface WidgetItemGradedMsg {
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
    also_correct?: string
  } | null
}

/** Shape of a script_preference_prompt server message. */
export interface ScriptPreferencePrompt {
  lang_name: string
  romanization_system: string
  example_native: string
  example_roman: string
}

interface UseWebSocketOpts {
  url: string
  queue: AudioQueueHandle
  /** Current active speaker name (from character_state / character_switch). */
  activeSpeakerRef: React.MutableRefObject<string>
  /** Called when live mode is confirmed started by the server. */
  onLiveStarted?: () => void
  /** Called when live mode ends (server closed the STT session).
   *  reason: why the server sent live_closed (stt_upstream_close | stt_open_failed |
   *          stop_no_session | stop_requested).
   *  detail: upstream close code/reason or error string from the server.
   */
  onLiveClosed?: (reason?: string, detail?: Record<string, unknown>) => void
  /** iris-live-webrtc: the DO asks the page to hang up (e.g. out of credits). */
  onLiveWebrtcEnd?: (reason: string, afterMs: number) => void
  /** iris-gemini-live: the learner talked over Iris; stop her audio now. */
  onLiveInterrupted?: () => void
  /** Called with an interim live caption from the server. */
  onLiveCaption?: (text: string) => void
  /** Called when the server sends an error message (out_of_credits, etc.). */
  onError?: (message: string) => void
  /** Called when timer_config arrives. */
  onTimerConfig?: (enabled: boolean, durationMs: number) => void
  /** Called when timer_start arrives. */
  onTimerStart?: () => void
  /** Called when timer_stop arrives. */
  onTimerStop?: () => void
  /** Called when script_preference_prompt arrives. */
  onScriptPrompt?: (prompt: ScriptPreferencePrompt) => void
  /** Called when widget_item_graded arrives (per-answer server grading for quiz). */
  onWidgetItemGraded?: (data: WidgetItemGradedMsg) => void
  /** Called when widget_result arrives (quiz save state tracking). */
  onWidgetResult?: (widgetId: string, result: Record<string, unknown>) => void
  /** Called when romanization arrives for the current live turn (C11). */
  onRomanization?: (text: string) => void
  /** Called when a quest completes successfully (C14). */
  onQuestCompleted?: (questName: string) => void
  /** Called when a quest fails (C14). */
  onQuestFailed?: (reason: string) => void
  /**
   * Called when widget_sessions arrives (server resume path).
   * Provides in-progress session data for seeding quiz progress and
   * resuming mid-exercise state after reconnect.
   */
  onWidgetSessions?: (sessions: Array<{
    widget_id: string
    session_type: string
    current_item: number
    message_id?: string
    widget_payload?: unknown
    answers: Array<{ item_index: number; answer: unknown; is_correct: boolean | null }>
  }>) => void
  /**
   * Called when widget_abandoned arrives (server marks sessions as abandoned).
   * The IDs should be marked as abandoned in history and inline rendering.
   */
  onWidgetAbandoned?: (widgetIds: string[]) => void
  /**
   * Called when the server's 'done' event arrives but no audio was streamed
   * (hasStreamedAudio is false) yet rawChunks accumulated.
   *
   * This is the blob-fallback path: iOS Safari may suspend the AudioContext
   * before the first TTS chunk arrives (e.g. after getUserMedia on some
   * versions), causing all pushAsync calls to drop into the blob-accumulate
   * path without scheduling any playback.  When done fires, the raw bytes
   * are still in rawChunks and can be played as a complete blob — the same
   * fallback C (IrisAppV1.tsx) has.
   *
   * The callee is responsible for playing the blob, firing tts_play_start /
   * tts_drained around it, and calling queue.resetForNextTurn() when done.
   * If this callback is not provided, turn_done is fired instead (silent).
   */
  onBlobFallback?: (blob: Blob) => void
  /** Called when the server confirms the PTT caption realtime session is open.
   *  The client should flush any pending PCM chunks it buffered during the
   *  handshake gap (mirrors onLiveStarted / live_started for live mode). */
  onPttCaptionStarted?: () => void
  /**
   * Called each time the WebSocket (re)connects. Use to re-send any
   * messages that were in-flight when the connection dropped.
   */
  onConnected?: () => void
  /**
   * Called when the server sends an updated balance after a turn debit.
   * Use this to keep the credit notice and menu balance in sync without
   * a full page reload.
   */
  onBalanceUpdate?: (balance: number) => void
  /** Called when Azure returns a pronunciation attempt result. */
  onPronunciationResult?: (widgetId: string, attempt: PronunciationAttempt, error?: string) => void
  /** Called when a pronunciation check completes (all units good). */
  onPronunciationComplete?: (widgetId: string) => void
  /** Called when user skips a pronunciation check. */
  onPronunciationSkipped?: (widgetId: string) => void
  /** Called when a pronunciation-check widget arrives (check is now active). */
  onPronunciationStarted?: (widgetId: string) => void
  /**
   * Called when a {type:'scene'} event arrives (new transcript-native scene).
   * IrisAppV2 creates turn records and starts the preload→schedule→CSS fill
   * playback sequence.  Gated by iris-character-scenes weblab.
   */
  onScene?: (scene: SceneEventPayload) => void
  /** A3 (Apple 5.1.2(i)): the DO refused audio or text because the current
   *  AI data-sharing disclosure has not been accepted. Show the screen. */
  onConsentRequired?: () => void
}

export function useWebSocket({
  url, queue, activeSpeakerRef,
  onLiveStarted, onLiveClosed, onLiveWebrtcEnd, onLiveInterrupted, onLiveCaption, onError,
  onTimerConfig, onTimerStart, onTimerStop, onScriptPrompt, onWidgetItemGraded,
  onWidgetResult, onRomanization, onQuestCompleted, onQuestFailed,
  onWidgetSessions, onWidgetAbandoned, onBlobFallback, onPttCaptionStarted,
  onConnected, onBalanceUpdate,
  onPronunciationResult, onPronunciationComplete, onPronunciationSkipped, onPronunciationStarted,
  onScene, onConsentRequired,
}: UseWebSocketOpts) {
  const onLiveStartedRef = useRef(onLiveStarted)
  const onLiveClosedRef = useRef(onLiveClosed)
  const onLiveCaptionRef = useRef(onLiveCaption)
  const onPttCaptionStartedRef = useRef(onPttCaptionStarted)
  const onErrorRef = useRef(onError)
  const onTimerConfigRef = useRef(onTimerConfig)
  const onTimerStartRef = useRef(onTimerStart)
  const onTimerStopRef = useRef(onTimerStop)
  const onScriptPromptRef = useRef(onScriptPrompt)
  const onWidgetItemGradedRef = useRef(onWidgetItemGraded)
  const onWidgetResultRef = useRef(onWidgetResult)
  const onRomanizationRef = useRef(onRomanization)
  const onQuestCompletedRef = useRef(onQuestCompleted)
  const onQuestFailedRef = useRef(onQuestFailed)
  const onWidgetSessionsRef = useRef(onWidgetSessions)
  const onWidgetAbandonedRef = useRef(onWidgetAbandoned)
  const onBlobFallbackRef = useRef(onBlobFallback)
  const onConnectedRef = useRef(onConnected)
  const onBalanceUpdateRef = useRef(onBalanceUpdate)
  const onPronunciationResultRef = useRef(onPronunciationResult)
  const onSceneRef = useRef(onScene)
  const onConsentRequiredRef = useRef(onConsentRequired)
  onConsentRequiredRef.current = onConsentRequired
  const onPronunciationCompleteRef = useRef(onPronunciationComplete)
  const onPronunciationSkippedRef = useRef(onPronunciationSkipped)
  const onPronunciationStartedRef = useRef(onPronunciationStarted)
  onLiveStartedRef.current = onLiveStarted
  onPttCaptionStartedRef.current = onPttCaptionStarted
  onLiveClosedRef.current = onLiveClosed
  const onLiveInterruptedRef = useRef(onLiveInterrupted)
  onLiveInterruptedRef.current = onLiveInterrupted
  const onLiveWebrtcEndRef = useRef(onLiveWebrtcEnd)
  onLiveWebrtcEndRef.current = onLiveWebrtcEnd
  onLiveCaptionRef.current = onLiveCaption
  onErrorRef.current = onError
  onTimerConfigRef.current = onTimerConfig
  onTimerStartRef.current = onTimerStart
  onTimerStopRef.current = onTimerStop
  onScriptPromptRef.current = onScriptPrompt
  onWidgetItemGradedRef.current = onWidgetItemGraded
  onWidgetResultRef.current = onWidgetResult
  onRomanizationRef.current = onRomanization
  onQuestCompletedRef.current = onQuestCompleted
  onQuestFailedRef.current = onQuestFailed
  onWidgetSessionsRef.current = onWidgetSessions
  onWidgetAbandonedRef.current = onWidgetAbandoned
  onBlobFallbackRef.current = onBlobFallback
  onConnectedRef.current = onConnected
  onBalanceUpdateRef.current = onBalanceUpdate
  onPronunciationResultRef.current = onPronunciationResult
  onPronunciationCompleteRef.current = onPronunciationComplete
  onPronunciationSkippedRef.current = onPronunciationSkipped
  onPronunciationStartedRef.current = onPronunciationStarted
  onSceneRef.current = onScene
  const wsRef = useRef<WebSocket | null>(null)
  // Tracks the pending reconnect timer so we can cancel it before creating a
  // new connection. Without this, multiple rapid close events each schedule a
  // separate setTimeout(connect, 2000) and the timers pile up — when they fire
  // they open duplicate WebSocket connections simultaneously. With two open
  // connections the DO broadcasts character_state to both; both onmessage
  // handlers share the same Zustand store and can each trigger commitLiveTurn()
  // while streaming, shattering one reply into multiple bubbles.
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const store = useConversationStore()
  const storeRef = useRef(store)
  storeRef.current = store

  const connect = useCallback(() => {
    // Cancel any pending reconnect timer so we never open two connections
    // simultaneously.
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
    // Detach handlers from the existing WS before creating a new one.
    // This prevents the old onclose from scheduling yet another reconnect
    // while the new connection is being established.
    const existing = wsRef.current
    if (existing) {
      existing.onopen = null
      existing.onclose = null
      existing.onerror = null
      existing.onmessage = null
      if (existing.readyState < WebSocket.CLOSING) existing.close()
    }

    // Append page_load_id as a query param so the DO can correlate CF Observability
    // log lines to the client-side event log.
    const evtLog = ClientEventLog.instance()
    const wsUrl = url + (url.includes('?') ? '&' : '?') + 'plid=' + encodeURIComponent(evtLog.page_load_id)
    const ws = new WebSocket(wsUrl)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      // Guard: if wsRef was replaced (a newer connect() ran before onopen
      // fired), close this stale socket and do nothing.
      if (wsRef.current !== ws) { ws.close(); return }
      appendEvent('ws_open')
      storeRef.current.send({ type: 'connected' })
      // Fire reconnect callback so callers can re-send in-flight requests.
      onConnectedRef.current?.()
    }

    ws.onclose = (ev: CloseEvent) => {
      // Guard: ignore close events from a stale WS that was superseded by a
      // newer connect() call. Without this guard, the stale socket's close
      // schedules another reconnect on top of the one already in flight.
      if (wsRef.current !== ws) return
      appendEvent('ws_close', { code: ev.code, wasClean: ev.wasClean })
      storeRef.current.send({ type: 'disconnect' })
      // Reconnect after a short back-off. Store the timer so connect() can
      // cancel it if it is called again before the delay expires.
      appendEvent('ws_reconnect', { delay_ms: 2000 })
      reconnectTimerRef.current = setTimeout(connect, 2000)
    }

    ws.onerror = (e) => {
      if (wsRef.current !== ws) return  // stale WS
      appendEvent('ws_error')
      console.error('[iris v2 ws] error', e)
      storeRef.current.send({ type: 'error', message: 'Connection error' })
    }

    ws.onmessage = async (event: MessageEvent) => {
      // Guard: discard messages from a stale WS that was superseded.
      if (wsRef.current !== ws) return
      // Binary frames: TTS audio chunks.
      if (event.data instanceof ArrayBuffer) {
        const speakerName = activeSpeakerRef.current
        queue.push(event.data, speakerName)
        return
      }

      // String frames: JSON protocol messages.
      let msg: ServerMsg
      try {
        msg = JSON.parse(event.data as string) as ServerMsg
      } catch {
        return
      }

      const s = storeRef.current
      switch (msg.type) {
        case 'consent_required': {
          // A3: the server will not forward audio or run a typed turn
          // until the current disclosure is accepted.
          onConsentRequiredRef.current?.()
          break
        }
        case 'server_connected': {
          // Record build_id and conversation_id in the event log singleton so
          // Report a Problem submissions can correlate to server logs.
          const buildId = ((msg.build_id as string | undefined) ?? (msg.server_version as string | undefined)) ?? ''
          const convId = (msg.conversation_id as string | undefined) ?? ''
          ClientEventLog.instance().setBuildId(buildId)
          if (convId) ClientEventLog.instance().setConversationId(convId)
          appendEvent('server_version', { build_id: buildId })
          break
        }

        case 'tts_chunk': {
          // Also accept base64-encoded audio if the server sends it this way.
          const b64 = msg.audio as string | undefined
          if (b64) {
            const binary = atob(b64)
            const buf = new Uint8Array(binary.length)
            for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i)
            queue.push(buf.buffer, activeSpeakerRef.current)
          }
          break
        }

        case 'tts_end':
          // Server finished sending TTS — mark end of stream so onPlayEnd fires
          // when the audio queue drains.
          queue.markEOS()
          break

        case 'done':
          // Item 4: promote the streaming liveTurn → turns[] so it
          // gets a TTS replay button.
          s.commitLiveTurn()
          // Turn finished.
          //
          // Three paths:
          // 1. Audio was streamed (hasStreamedAudio): chunks were scheduled on
          //    the AudioContext — markEOS() so onPlayEnd fires when they drain.
          // 2. No audio streamed BUT rawChunks exist (iOS blob-fallback path):
          //    AudioContext was suspended when chunks arrived (iOS getUserMedia
          //    re-suspends the context on some versions), so pushAsync
          //    accumulated bytes without scheduling them.  Take the blob and
          //    hand it to onBlobFallback, which plays it via playBlob() with
          //    tts_play_start / tts_drained around it.  Mirrors C's fallback
          //    (IrisAppV1.tsx done handler → playBlob(audio)).
          // 3. No audio at all: fire turn_done so the machine leaves Thinking.
          if (queue.hasStreamedAudio) {
            queue.markEOS()
          } else {
            const blobFallback = queue.takeBlob()
            if (blobFallback && onBlobFallbackRef.current) {
              onBlobFallbackRef.current(blobFallback)
            } else {
              s.send({ type: 'turn_done' })
            }
          }
          break

        case 'live_reply_cut': {
          // iris-live-webrtc unit 1: keep only the spoken part of a cut-off reply.
          if (typeof msg.id === 'string' && typeof msg.corrected === 'string') {
            s.cutTurnText(msg.id, msg.corrected, msg.empty === true)
          }
          break
        }

        case 'live_turn_dropped': {
          // iris-live-webrtc unit 1: a speculative reply ElevenLabs never spoke.
          if (typeof msg.id === 'string') {
            s.dropLiveTurn(msg.id, typeof msg.user_text === 'string' ? msg.user_text : null)
          }
          break
        }

        case 'bubble_message_id': {
          // Item 4: attach real D1 message ID so TTS fetch works.
          const bubbleId = msg.id as string | undefined
          if (bubbleId) s.setLiveTurnId(bubbleId)
          break
        }

        case 'generation_in_progress':
          // Reconnected while a stream is active — machine should stay in
          // Thinking/Speaking (do not reset to Idle).
          break

        case 'character_state':
        case 'character_switch': {
          const name = (msg.character_name ?? msg.speakerName ?? 'Iris') as string
          const id = (msg.character_id ?? msg.characterId ?? 'iris') as string
          activeSpeakerRef.current = name
          // Flush the live turn only when the speaker is actually changing.
          // The DO sends `character_state` on EVERY reconnect (same speaker) —
          // committing here on a same-speaker reconnect pushes partial-text
          // fragments into turns[], creating N bubbles for one Iris reply when
          // go-live mode triggers rapid getUserMedia-induced WebSocket drops.
          // For genuine character switches (different id), commit so each
          // speaker's text lands in its own correctly-labelled bubble.
          const speakerChanged = id !== s.speakerId
          if (speakerChanged && s.liveTurn && s.liveTurn.segments.length > 0) {
            s.commitLiveTurn()
          }
          s.setSpeaker(name, id)
          if (s.machineState.status === 'Speaking') {
            s.send({ type: 'character_switch', speakerName: name })
          }
          break
        }

        case 'tool_start': {
          const activity = (msg.label as string | undefined) ?? 'Activity'
          const icon = (msg.icon as string | undefined) ?? 'layers'
          // Mirror C's tool_start handler: push a badge-loading segment into
          // liveTurn so the streaming bubble shows the spinner badge between
          // pre-tool and post-tool text. Machine state also transitions to
          // ActivityPreparing.
          s.addBadgeLoading(activity, icon)
          s.send({ type: 'tool_start', activity })
          break
        }

        case 'lesson-card': {
          // Server broadcasts a grammar lesson card during a turn.
          // Append to the live turn so it renders immediately; it is also
          // captured in D1 content_blocks by the DO (interceptSend path)
          // so it survives history reload.
          s.appendLessonCard({
            type: 'lesson-card',
            topic_slug:     (msg.topic_slug     as string) ?? '',
            title_en:       (msg.title_en       as string) ?? '',
            explanation_en: (msg.explanation_en as string) ?? '',
            examples:       (msg.examples       as Array<{ de: string; en: string }>) ?? [],
          })
          break
        }

        case 'tool_badge': {
          // Server signals tool execution completed (success / error / cancelled).
          // Replace the loading badge in liveTurn with the final badge,
          // mirroring C's tool_badge handler on partialSegmentsRef.
          const badgeLabel   = (msg.label        as string | undefined) ?? ''
          const badgeStatus  = (msg.status       as 'success' | 'error' | 'cancelled' | undefined) ?? 'success'
          const badgeIcon    = (msg.icon         as string | undefined) ?? 'check-circle'
          const errorDetail  = msg.error_detail  as string | undefined
          const errorHeading = msg.error_heading as string | undefined
          const toolName     = msg.tool_name     as string | undefined
          const toolInput    = msg.tool_input    as Record<string, unknown> | undefined
          s.resolveBadge(badgeLabel, badgeStatus, badgeIcon, errorDetail, errorHeading, toolName, toolInput)
          // Activity resolved — return machine to Thinking so post-tool text
          // streaming is handled correctly.
          s.send({ type: 'activity_complete' })
          break
        }

        case 'scene': {
          // New transcript-native scene event (iris-character-scenes weblab).
          // IrisAppV2 handles injecting turns and starting playback.
          onSceneRef.current?.(msg as unknown as SceneEventPayload)
          break
        }

        case 'history': {
          // Server sent historical turns on connect. Map to TurnRecord[].
          // content_blocks carries text, tool_badge, and widget blocks —
          // process them to get segments[] and widgets[].
          // scene_start / scene_line / scene_end blocks are passed through as
          // rawBlocks so scene turns render correctly on reload.
          const turns = (msg.turns as Array<{
            role: string
            text?: string
            content_blocks?: ContentBlock[] | null
            messageId?: string
            speakerName?: string
            characterId?: string
            status?: string
            cutOff?: boolean
          }> | undefined) ?? []
          const rawMapped = turns.map((t) => {
            const blocks = t.content_blocks ?? null
            // For scene turns (start/line/end), skip segment extraction — the
            // renderer reads rawBlocks directly and skips the .text div.
            const isSceneTurn =
              t.characterId === '__scene_start__' ||
              t.characterId === '__scene_end__' ||
              t.characterId === 'lena' ||
              t.characterId === 'max' ||
              t.characterId === 'sophie'
            const segments: TurnSegment[] = isSceneTurn
              ? []
              : blocks
                ? segmentsFromContentBlocks(blocks)
                : [{ type: 'text', text: t.text ?? '' }]
            const widgets: WidgetRecord[] = blocks
              ? widgetsFromContentBlocks(blocks)
              : []
            const turn: {
              id: string
              role: 'user' | 'assistant'
              speakerName: string
              characterId: string
              segments: TurnSegment[]
              widgets: WidgetRecord[]
              status: 'complete'
              createdAt: string
              rawBlocks?: ContentBlock[]
              cutOff?: boolean
            } = {
              id: t.messageId ?? Math.random().toString(36).slice(2),
              role: (t.role as 'user' | 'assistant'),
              speakerName: t.speakerName ?? (t.role === 'assistant' ? 'Iris' : 'You'),
              characterId: t.characterId ?? 'iris',
              segments,
              widgets,
              status: 'complete' as const,
              createdAt: new Date().toISOString(),
            }
            if (blocks && isSceneTurn) {
              turn.rawBlocks = blocks
            }
            if (t.cutOff === true && t.role === 'assistant') {
              turn.cutOff = true
            }
            return turn
          })
          // Split turns that have both text segments AND widget records into
          // two turns: text-only first, then widget-only stubs. Matches C's
          // pattern where exercises are always separate text-less turns
          // flattened by the :not(:has(.text)) CSS guard. This covers old
          // conversations where the client had merged widgets into text turns.
          const mapped: typeof rawMapped = []
          for (const turn of rawMapped) {
            const hasText = turn.segments.some(
              (seg): seg is { type: 'text'; text: string } =>
                seg.type === 'text' && seg.text.trim() !== '',
            )
            if (turn.role === 'assistant' && hasText && turn.widgets.length > 0) {
              // Push the text-only version of the turn, then one stub per widget.
              mapped.push({ ...turn, widgets: [] })
              for (const w of turn.widgets) {
                mapped.push({
                  id: `widget-stub-${w.widget?.widget_id ?? Math.random().toString(36).slice(2)}`,
                  role: 'assistant' as const,
                  speakerName: turn.speakerName,
                  characterId: turn.characterId,
                  segments: [],
                  widgets: [w],
                  status: 'complete' as const,
                  createdAt: turn.createdAt,
                })
              }
            } else {
              mapped.push(turn)
            }
          }
          s.loadHistory(mapped)
          break
        }

        case 'response_text': {
          const delta = (msg.delta as string | undefined) ?? ''
          s.appendDelta(delta)
          break
        }

        case 'pronunciation_result': {
          if (msg.widget_id) {
            onPronunciationResultRef.current?.(
              msg.widget_id as string,
              msg.attempt as PronunciationAttempt,
              msg.error as string | undefined,
            )
          }
          break
        }

        case 'pronunciation_check_complete': {
          if (msg.widget_id) {
            onPronunciationCompleteRef.current?.(msg.widget_id as string)
          }
          break
        }

        case 'pronunciation_check_skipped': {
          if (msg.widget_id) {
            onPronunciationSkippedRef.current?.(msg.widget_id as string)
          }
          break
        }

        case 'widget': {
          // Server sent a widget to present to the user.
          const w = msg.widget as { type?: string; widget_id?: string } | undefined
          if (w && w.widget_id) {
            const widgetPayload = msg.widget as import('../../shared/types/widgets').Widget
            // Notify IrisAppV2 when a pronunciation check starts.
            if (w.type === 'pronunciation-check') {
              onPronunciationStartedRef.current?.(w.widget_id)
            }
            s.setActiveExercise({
              session_id: w.widget_id,
              widget_type: w.type ?? 'unknown',
              widget: widgetPayload,
            })
            // Also add to history so the exercise renders inline in the
            // conversation (matches C's setHistory widget-add logic).
            // For generated-quiz: QuizChatEntry appears inline; user opens it.
            // For other types: active exercise renders inline, not as an overlay.
            s.addLiveWidget({
              session_id: w.widget_id,
              widget: widgetPayload,
              status: 'in_progress',
            })
          }
          break
        }

        case 'widget_in_progress': {
          // Server is still building the widget — machine enters ActivityPreparing.
          s.send({ type: 'tool_start', activity: 'Activity' })
          break
        }

        case 'widget_result': {
          // Widget finished — persist result in history turns and clear activeExercise.
          const result = msg as Record<string, unknown>
          if (result.widget_id) {
            // Persist result in the history turn so it survives after activeExercise clears.
            s.setWidgetResult(result.widget_id as string, result)
          }
          s.setActiveExercise(
            s.activeExercise
              ? { ...s.activeExercise, result }
              : null
          )
          // Brief delay so result display can render before unmounting widget.
          setTimeout(() => s.setActiveExercise(null), 3000)
          // Notify IrisAppV2 so quiz save timers can be cleared.
          if (result.widget_id) {
            onWidgetResultRef.current?.(result.widget_id as string, result)
          }
          break
        }

        case 'widget_item_graded':
          onWidgetItemGradedRef.current?.(msg as unknown as WidgetItemGradedMsg)
          break

        case 'widget_sessions': {
          // Server sends in-progress session data on reconnect for resume.
          // Notify IrisAppV2 so it can seed quiz progress and handle inline resume.
          // Also inject widget payloads into history turns for the new sessions path.
          const sessions = (msg.sessions as Array<{
            widget_id: string
            session_type: string
            current_item: number
            message_id?: string
            widget_payload?: unknown
            answers: Array<{ item_index: number; answer: unknown; is_correct: boolean | null }>
          }> | undefined) ?? []
          onWidgetSessionsRef.current?.(sessions)
          // Inject widget payload into existing turns that have no widget data yet.
          for (const sess of sessions) {
            if (sess.widget_payload && sess.message_id) {
              const payload = sess.widget_payload as { type?: string; widget_id?: string } & Record<string, unknown>
              if (payload?.type) {
                const widget = { ...payload, widget_id: sess.widget_id } as import('../../shared/types/widgets').Widget
                s.injectWidgetIntoTurn(sess.message_id, widget)
              }
            }
          }
          break
        }

        case 'widget_abandoned': {
          // Server marks sessions as abandoned (new exercise started while another in progress).
          const ids = (msg as { widget_ids?: string[] }).widget_ids ?? []
          if (ids.length) {
            s.abandonWidgets(ids)
            onWidgetAbandonedRef.current?.(ids)
          }
          break
        }

        case 'timer_config':
          onTimerConfigRef.current?.(
            msg.enabled as boolean,
            msg.duration_ms as number,
          )
          break

        case 'timer_start':
          onTimerStartRef.current?.()
          break

        case 'timer_stop':
          onTimerStopRef.current?.()
          break

        case 'script_preference_prompt':
          onScriptPromptRef.current?.(msg as unknown as ScriptPreferencePrompt)
          break

        case 'romanization': {
          // C11: Attach romanization to the current live turn so it's preserved
          // when done commits the turn.
          const text = msg.text as string | undefined
          if (text) {
            s.setLiveTurnRomanization(text)
            onRomanizationRef.current?.(text)
          }
          break
        }

        case 'quest_completion': {
          // C14: Quest completed successfully.
          const questName = (msg.quest_name as string | undefined) ?? ''
          onQuestCompletedRef.current?.(questName)
          break
        }

        case 'quest_failed': {
          // C14: Quest failed (timeout or explicit failure).
          const reason = (msg.reason as string | undefined) ?? 'failed'
          onQuestFailedRef.current?.(reason)
          break
        }

        case 'transcript': {
          // Item 6: render the user's voice turn as a bubble.
          const text = (msg.text as string | undefined) ?? ''
          if (text.trim()) {
            s.commitTurn({
              id: Math.random().toString(36).slice(2),
              role: 'user' as const,
              speakerName: 'You',
              characterId: '',
              segments: [{ type: 'text', text }],
              widgets: [],
              status: 'complete' as const,
              createdAt: new Date().toISOString(),
            })
          }
          onLiveCaptionRef.current?.('')
          break
        }

        case 'live_started':
          onLiveStartedRef.current?.()
          break

        case 'ptt_caption_started':
          onPttCaptionStartedRef.current?.()
          break

        case 'live_interrupted':
          onLiveInterruptedRef.current?.()
          break

        case 'live_webrtc_end':
          onLiveWebrtcEndRef.current?.(
            typeof msg.reason === 'string' ? msg.reason : 'server',
            typeof msg.after_ms === 'number' ? msg.after_ms : 0,
          )
          break

        case 'live_closed':
          onLiveClosedRef.current?.(
            msg.reason as string | undefined,
            msg.detail as Record<string, unknown> | undefined,
          )
          break

        case 'live_caption': {
          const caption = (msg.text as string | undefined) ?? ''
          onLiveCaptionRef.current?.(caption)
          break
        }

        case 'error': {
          // A failed turn or live start (no speech, voice playback, provider).
          const serverMsg = msg.message as string | undefined
          if (serverMsg) onErrorRef.current?.(serverMsg)
          break
        }

        case 'error_code': {
          // Server-signalled error (e.g. out_of_credits).
          const code = msg.code as string | undefined
          const serverMsg = msg.message as string | undefined
          if (code === 'out_of_credits') {
            onErrorRef.current?.("You've run out of credits. Visit Billing to top up.")
          } else if (serverMsg) {
            onErrorRef.current?.(serverMsg)
          }
          break
        }

        case 'billing_blocked': {
          // DO signals that the user's credits are exhausted.
          // Update balance if the server sent it, then let CreditNotice
          // handle the UI — no separate error banner needed.
          if (typeof msg.balance === 'number') {
            onBalanceUpdateRef.current?.(msg.balance)
          }
          break
        }

        case 'balance_update': {
          // Server sends the new balance after every turn debit.
          if (typeof msg.balance === 'number') {
            onBalanceUpdateRef.current?.(msg.balance)
          }
          break
        }

        default:
          // Unknown message types are silently ignored.
          break
      }
    }
  }, [url, queue, activeSpeakerRef])

  useEffect(() => {
    connect()
    return () => {
      // Cancel any pending reconnect timer on unmount.
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      const ws = wsRef.current
      wsRef.current = null
      if (ws) {
        ws.onclose = null  // prevent reconnect on intentional close
        ws.close()
      }
    }
  }, [connect])

  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload))
  }, [])

  const sendBinary = useCallback((data: ArrayBuffer) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(data)
  }, [])

  return { send, sendBinary, wsRef }
}
