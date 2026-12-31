/// <reference types="@cloudflare/workers-types" />
/**
 * IrisConversationDO — Iris v2 conversation Durable Object.
 *
 * One instance per USER, keyed by idFromName(userId).
 * Extends CoreChatDO (sessions map, handleConnect, stream-after-close).
 *
 * State lives in memory across reconnects (DO instance stays alive while
 * connections exist). D1 is the durable backing store.
 *
 * Phase 2: full conversation logic — fetch with auth, onConnect with D1
 * state load + history send, onMessage dispatcher (PTT + string handlers),
 * runTurn (LLM streaming + TTS + tools).
 */

import Anthropic from '@anthropic-ai/sdk'
import type {
  WidgetContentBlock,
  ToolBadgeContentBlock,
  LessonCardContentBlock,
  ContentBlock,
  PronunciationUnit,
  PronunciationAttempt,
} from '../../shared/types/widgets'
import { CoreChatDO } from '@prmichaelsen/chat-core/server'
import { getCurrentUser, newId, nowSec } from '../auth'
import {
  getTools, executeToolCall, pickVocab, ensureUserProgress,
  storeQuizAttempt, FEATURE_GATED_TOOLS,
  type Env, type QuizItemSpec,
} from '../tools'
import { needsAiGrading } from '../tools/generate-quiz'
import { awardActivityXp } from '../xp'
import { computeActivityXp } from '../../shared/xp'
import { AI_CONSENT_VERSION } from '../../shared/ai-consent'
import {
  gradeWidgetItem, computeFinalScore, buildWidgetResult,
  type WidgetSessionRow,
} from '../widget-helpers'
import type { GeneratedQuizItemAnswer, GeneratedQuizItemResult } from '../../shared/types/widgets'
import { getCharacter, type Character } from '../characters'
import {
  getOrCreateConversationState, recordUserResponse,
  characterUsesTimer, getCharacterTimerConfig,
  clearConversationState, resetStrikes, incrementStrike,
} from '../conversation-state'
import {
  loadHistory, loadHistoryForClient, persistMessage,
  completeMessage, abandonMessage, appendMessageContent,
  getOrCreateConversationForLanguage, sendUserChats,
  deduplicateRepeatedText, markVocabSeen,
} from '../db-helpers'
import { buildSystemPromptAsync, buildTutorialBlock, buildReofferBlock } from '../system-prompt'
import { EmojiStripBuffer, stripEmoji } from '../emoji-strip'
import { openStreamingTTS, type StreamingTTSHandle } from '../streaming-tts'
/** runTurn source for a typed turn (text_input): no STT is billed. */
export const TEXT_INPUT_SOURCE = 'text_input'
import { transcribe, streamTTSBatch, getQuestKeyterms } from '../transcribe'
import { openRealtimeSTT, type RealtimeSTTHandle } from '../realtime-stt'
import { ACCOUNT_DELETED_DO_PATH } from '../account-deletion'
import { openAiSseStream, LIVE_WEBRTC_DO_PATH } from '../live-webrtc'
import {
  LiveTurnGuard, planCorrection, dropSpeculativeTurn, shouldDebitTurn, heardVerdict,
  userTextContinues, speechBreak, type LiveLastReply, type CorrectionPlan,
} from '../live-webrtc-turn'
import { CUT_OFF_NOTE } from '../../shared/live-cutoff'
import {
  liveCallPreflight, recordLiveReply, turnAudioUsage,
  LIVE_OUT_OF_CREDITS_LINE, LIVE_END_AFTER_MS,
} from '../live-call-billing'
import {
  preflightCheck, debitTurn, grantWelcomeCredits, maybeGrantCompTopUp, getBalance,
} from '../billing'
import { sanitizeToolMessages } from '../sanitize-tool-messages'
import { makeToolBadge, isActivityTool, activityLabel, activityIcon } from '../tool-badge'
import {
  IrisProviderError, classifyAnthropicError, friendlyMessage,
} from '../provider-errors'
import { findLanguage } from '../../client/languages'
import { stripInlineMarkdown } from '../char-label-strip'
import {
  loadUserFacts, buildFactsBlock, updateFactUsage, runFactExtraction,
  trimToolResultsForContext, getMemoriesEnabled, type UserFact,
} from '../user-facts'
import { evaluateFeature } from '../weblab'
import { GeminiLiveRunner } from '../gemini-live-turn'
import { isGeminiLiveEnabled } from '../gemini-live'
import type { GeminiDoState } from '../gemini-live-tools'

/** German constant used when iris-multi-language is off. */
const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }

const DEFAULT_VOICE_ID = 'XB0fDUnXU5powFXDhCwa'
const MODEL = 'claude-opus-4-7'
const MAX_TOOL_ITERATIONS = 10

// ---- Env shape (subset of full Env) ----
interface DOEnv extends Env {
  DB: D1Database
  ANTHROPIC_API_KEY: string
  ELEVENLABS_API_KEY: string
}

export class IrisConversationDO extends CoreChatDO {
  // ---- Cloudflare DO plumbing ----
  declare private state: DurableObjectState
  declare private env: DOEnv

  constructor(state: DurableObjectState, env: DOEnv) {
    super()
    this.state = state
    this.env = env
  }

  // ---- Build-ID version tracking for stale-instance detection ----
  //
  // The Worker (always latest code after a deploy) injects the current
  // BUILD_ID via X-Iris-Build-Id on every /api/voice-v2 request.  The DO
  // records the first BUILD_ID it sees.  On subsequent connections, if the
  // incoming BUILD_ID differs, this instance is stale — it is running code
  // from a previous deploy.
  //
  // On mismatch: close existing sessions with 1012 (Service Restart) so
  // clients get a clean CloseEvent, then update buildId and accept the new
  // connection normally.  Closing sockets does NOT evict the DO — the
  // instance stays alive until genuinely idle.  Updating buildId is
  // therefore required to prevent an infinite reconnect loop: without it,
  // every reconnect from the client sees the same stored≠incoming mismatch
  // and gets closed again (observed 2026-12-11: 71 loops in 4 min).
  //
  // Trade-off: the DO continues running old code until CF evicts it on next
  // idle; subsequent fresh starts load new code.  This is acceptable —
  // users on the DO after a deploy stay on old code for one session at most.
  private buildId: string = ''

  // ---- Per-user session state (loaded from D1 on connect) ----

  private userId = ''
  private userEmail = ''
  private targetLang: { code: string; name: string; english: string } | null = null
  private nextLanguage: string | undefined = undefined
  /** True when iris-multi-language is in treatment T1; false = German only. */
  private multiLangEnabled = false
  /**
   * Feature flags evaluated at loadStateFromD1 time for every key in
   * FEATURE_GATED_TOOLS.  Map: feature-key → treatment=T1.
   * Any tool added to FEATURE_GATED_TOOLS is automatically evaluated here.
   */
  private featureFlags = new Map<string, boolean>()
  /**
   * Convenience accessor — derived from featureFlags.
   * Kept for the many existing reference sites inside the DO.
   */
  private get pronunciationCheckEnabled(): boolean {
    return this.featureFlags.get('iris-pronunciation-check') ?? false
  }
  private activeCharacterId = 'iris'
  private activeCharacter: Character = getCharacter('iris')!
  private activeVoiceId = DEFAULT_VOICE_ID
  private activeQuest: string | null = null
  private currentRegion = 'berlin'
  private conversationId = ''
  private history: Anthropic.MessageParam[] = []
  private scriptMode: 'native' | 'romanized' | 'both' | null = null
  private initialized = false
  /** TTS speed (0.7–1.2) used for this user. The saved users.tts_speed when
   *  iris-speaking-speed is T1, else 1.0 (the saved value is kept in D1). */
  private userTtsSpeed = 1.0
  private speakingSpeedEnabled = false
  /**
   * Text-only mode (users.text_only_mode): the learner types instead of
   * speaking, and Iris's replies are not auto-spoken. The reply's play
   * button still fetches audio on demand via /api/tts.
   */
  private textOnlyMode = false

  /**
   * A3 (Apple 5.1.2(i)): the AI data-sharing disclosure version the
   * learner accepted (users.ai_consent_version). Below AI_CONSENT_VERSION,
   * no audio frame is forwarded to any STT/AI provider and no typed turn
   * runs. Loaded on connect; refreshed from D1 on an ai_consent message.
   */
  private aiConsentVersion = 0

  // ---- Tutorial state ----
  /** Current tutorial memory (plain English progress note); null = not yet started. */
  private tutorialMemory: string | null = null
  /** 0 = new user (tutorial active); 1 = tutorial complete (or existing user). */
  private tutorialComplete = 1  // default safe: skip tutorial until loaded from D1

  // ---- User-facts state (§2, §3 of design.iris-user-facts-memory~8e5ea07a) ----
  /** Completed-turn counter; Haiku extraction fires every 2nd turn. */
  private turnCounter = 0
  /** Facts selected in the most recent turn (for usage tracking). */
  private lastSelectedFacts: UserFact[] = []

  // ---- Live mode (server-VAD real-time STT) ----
  private liveSTT: RealtimeSTTHandle | null = null
  /** iris-gemini-live T1: Gemini Live runs the live-mode turns instead of liveSTT + runTurn. */
  private geminiLive: GeminiLiveRunner | null = null
  // Incremented in onConnect() whenever we close an existing liveSTT session
  // on reconnect.  handleLiveStart() captures this at call time and aborts if
  // the generation has advanced — preventing a stale openRealtimeSTT() result
  // from racing with the client's fresh live_start on the new connection.
  private liveSessionGeneration = 0

  // ---- PTT captions (realtime STT for caption-only alongside batch recording) ----
  // ptt_caption_start opens a Scribe Realtime session while the user holds the
  // PTT button. Partial transcripts are forwarded as live_caption messages (same
  // element as live mode). Committed transcripts are discarded — the final turn
  // uses the batch blob sent on button release. ptt_caption_stop (sent before
  // the blob) closes the session and re-enables the PTT batch path.
  private pttSTT: RealtimeSTTHandle | null = null
  // True while the PTT caption session is open (or opening). Binary frames
  // arriving during this window are forwarded to pttSTT, NOT the batch path.
  private pttCaptionMode = false

  // ---- Per-turn in-flight state ----
  private activityCancelPending = false
  private lastFailedActivityTool: string | null = null
  /**
   * True while runTurn() is executing.  Used by the live-captions queue so a
   * committed transcript that arrives while Iris is responding doesn't start a
   * second concurrent turn (which would interleave TTS audio).
   */
  private runTurnInProgress = false
  /**
   * Promise that resolves when the most recently started runTurn() (from a PTT
   * or live-mode turn) finishes — including its TTS phase and final `done`
   * broadcast.  handleWidgetFinish awaits this before starting the debrief
   * runTurn so the previous turn's `done` event doesn't fire mid-debrief and
   * commit a partial-text fragment as a separate bubble (the "Per" fragment bug:
   * user finishes flashcards quickly before Iris's launch-turn TTS ends, `done`
   * fires after debrief has already streamed "Per" → client commits "Per" as
   * its own turn).
   */
  private currentTurnPromise: Promise<void> = Promise.resolve()
  /**
   * Live-mode committed transcript that arrived while runTurnInProgress.
   * Last-write-wins (a user rarely speaks twice during one Iris response;
   * taking the most recent utterance is the most useful behaviour).
   */
  private pendingLiveTranscript: string | null = null

  // ---- Widget answer write tracking (widget_finish waits for these) ----
  private pendingAnswerWrites: Map<string, Promise<void>[]> = new Map()

  // ---- Pronunciation check in-flight state ----
  /** Widget ID of an active pronunciation check, or null when none. */
  private pronunciationCheckWidgetId: string | null = null
  /** D1 session ID for the active pronunciation check (equals widget_id). */
  private pronunciationCheckSessionId: string | null = null
  /** Reference text to score against when in pronunciation check mode. */
  private pronunciationCheckReferenceText = ''
  /** Number of attempts already scored in the current check. */
  private pronunciationCheckAttemptIndex = 0

  // ---- Helpers ----

  /** Lazily-created Anthropic client (shared across the DO instance). */
  private get anthropic(): Anthropic {
    return new Anthropic({ apiKey: this.env.ANTHROPIC_API_KEY })
  }

  /** Send a JSON payload to all connected sockets. */
  private broadcastRaw(payload: Record<string, unknown>): void {
    const data = JSON.stringify(payload)
    for (const ws of this.sessions.keys()) {
      try { ws.send(data) } catch { /* socket closed */ }
    }
  }

  // ---- fetch() — WebSocket upgrade + auth ----

  async fetch(request: Request): Promise<Response> {
    // iris-live-webrtc: custom-LLM turn forwarded by the Worker after it
    // verified the ElevenLabs Bearer secret and the signed session token.
    if (request.method === 'POST' && new URL(request.url).pathname === LIVE_WEBRTC_DO_PATH) {
      return this.handleLiveWebrtcTurn(request)
    }
    // The account was deleted: drop every open connection so no further turn
    // is run or stored. Only the Worker can reach this object.
    if (request.method === 'POST' && new URL(request.url).pathname === ACCOUNT_DELETED_DO_PATH) {
      for (const ws of this.sessions.keys()) {
        try { ws.close(4001, 'account-deleted') } catch { /* already closed */ }
      }
      return new Response(null, { status: 204 })
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    // ---- Build-ID version check ----
    // The Worker (stateless, always latest code) injects X-Iris-Build-Id on
    // every voice-v2 request.  If this DO instance's recorded buildId differs
    // from the incoming one, it is running code from a prior deploy.
    //
    // On mismatch: close existing sessions with 1012 so clients get a clean
    // Service-Restart CloseEvent, then update this.buildId and fall through to
    // accept the new connection normally.  Updating buildId is essential —
    // without it every reconnect hits the same mismatch branch, creating an
    // infinite reconnect loop (observed 2026-12-11: 71 stale detections and
    // 151 reconnects in 4 minutes).  The DO continues on old code until CF
    // evicts it naturally on next idle; subsequent fresh starts load new code.
    const incomingBuildId = request.headers.get('X-Iris-Build-Id') ?? ''
    if (incomingBuildId) {
      if (!this.buildId) {
        // First connection after (re-)start — record our version.
        this.buildId = incomingBuildId
      } else if (this.buildId !== incomingBuildId) {
        // Stale instance: evict existing sessions, accept new connection.
        console.log(
          `[iris DO] stale instance: stored=${this.buildId} ` +
          `incoming=${incomingBuildId} — evicting ${this.sessions.size} ` +
          `session(s), accepting reconnect with updated build ID`,
        )
        for (const ws of this.sessions.keys()) {
          try { ws.close(1012, 'server-restart') } catch { /* ignore */ }
        }
        // Update buildId so the next (and this) reconnect succeeds.
        this.buildId = incomingBuildId
        // Fall through — this connection is accepted normally below.
      }
    }

    // Auth: validate session cookie.
    const session = await getCurrentUser(this.env.DB, request)
    if (!session) {
      return new Response('Unauthorized', { status: 401 })
    }
    const userId = session.user.id

    await ensureUserProgress(this.env.DB, userId)
    grantWelcomeCredits(this.env.DB, userId).catch((err: unknown) =>
      console.warn('[iris DO] welcome-credits retry failed:', err),
    )

    const { 0: client, 1: server } = new WebSocketPair()
    server.accept()

    // Message listener — must be attached BEFORE handleConnect calls onConnect.
    server.addEventListener('message', (event: MessageEvent) => {
      void this.onMessage(server, userId, event.data)
    })

    this.handleConnect(server, userId)

    return new Response(null, { status: 101, webSocket: client })
  }

  // ---- onConnect() — load state from D1, send initial messages ----

  /**
   * Settles when the latest onConnect has finished (state loaded, initial
   * messages sent). The client goes Idle on server_connected, which is sent
   * at the start of onConnect, so a typed text_input can arrive while
   * onConnect is still loading D1 state. Run concurrently, that turn was
   * clobbered by the rest of onConnect (history resent, reply never
   * finished: seen 2026-12-16 with text-only mode). String messages wait
   * for this first.
   */
  private connectReady: Promise<void> = Promise.resolve()

  protected onConnect(socket: WebSocket, userId: string): Promise<void> {
    const p = this.onConnectInner(socket, userId)
    this.connectReady = p.then(() => undefined, () => undefined)
    return p
  }

  private async onConnectInner(_socket: WebSocket, userId: string): Promise<void> {
    // Store userId; first connect initializes; reconnects reload state.
    this.userId = userId

    // Send server_connected as the first message on every new connection.
    // server_version / build_id lets the client confirm it is talking to the
    // correct build.  conversation_id is the D1 conversation row for this user
    // (may be '' on the very first connect before loadStateFromD1 runs — the
    // client event log treats '' as "not yet known").
    this.broadcastRaw({
      type: 'server_connected',
      server_version: this.buildId,
      build_id: this.buildId,
      conversation_id: this.conversationId,
    })

    // Drop live mode on reconnect.
    // We close the ElevenLabs session and advance liveSessionGeneration so any
    // in-flight handleLiveStart() (from a live_start message on the previous WS
    // connection) knows it has been superseded and must not broadcast live_started.
    // We do NOT broadcast live_closed here — the client's reconnect effect will
    // re-send live_start if it was mid-startup, and the DO's idempotent
    // handleLiveStart() will open a fresh STT session cleanly.
    // (Sending live_closed here caused the go-live button to revert on iPhone:
    // onConnect fires after the new socket is registered, so live_closed lands
    // on the new socket even when the client just wants to retry the go-live.)
    if (this.liveSTT) {
      const stt = this.liveSTT
      this.liveSTT = null
      this.liveSessionGeneration++
      try { stt.close() } catch { /* ignore */ }
    }
    if (this.geminiLive) {
      const g = this.geminiLive
      this.geminiLive = null
      this.liveSessionGeneration++
      g.stop()
    }

    // Drop PTT caption session on reconnect.
    if (this.pttSTT) {
      const stt = this.pttSTT
      this.pttSTT = null
      this.pttCaptionMode = false
      try { stt.close() } catch { /* ignore */ }
    }

    const wasInitialized = this.initialized
    if (!this.initialized) {
      await this.loadStateFromD1()
      this.initialized = true
    }

    // Notify client of current character and voice.
    this.broadcastRaw({
      type: 'character_state',
      character_id: this.activeCharacterId,
      character_name: this.activeCharacter.name,
      voice_id: this.activeVoiceId,
      quest_id: this.activeQuest,
      region: this.currentRegion,
    })

    // Send user chats (for the language picker).
    await sendUserChats(this.env.DB, userId, {
      send: (data: string) => this.broadcastRaw(JSON.parse(data) as Record<string, unknown>),
    } as unknown as WebSocket)

    // Timer config.
    const timerDuration = getCharacterTimerConfig(this.activeCharacterId)
    if (timerDuration !== null) {
      this.broadcastRaw({ type: 'timer_config', enabled: true, duration_ms: timerDuration })
    }

    // History.
    if (this.history.length > 0) {
      try {
        const clientHistory = await loadHistoryForClient(this.env.DB, this.conversationId)
        this.broadcastRaw({
          type: 'history',
          turns: clientHistory.map((m) => {
            const charId = m.character || 'iris'
            const charDef = charId !== 'iris' ? getCharacter(charId) : null
            const speakerName = charDef ? charDef.name : (charId === 'iris' ? 'Iris' : charId)
            // Deduplicate repeated text in content_blocks before sending to client.
            // This prevents historical contaminated rows from showing doubled text.
            const dedupedBlocks = m.content_blocks
              ? m.content_blocks.map((b) => {
                  if (b.type === 'text') {
                    return { ...b, text: deduplicateRepeatedText(b.text) }
                  }
                  return b
                })
              : null
            return {
              role: m.role,
              text: dedupedBlocks
                ? dedupedBlocks
                    .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
                    .map((b) => b.text)
                    .join('')
                : m.content,
              content_blocks: dedupedBlocks,
              speakerName: m.role === 'assistant' ? speakerName : undefined,
              messageId: m.id,
              characterId: m.role === 'assistant' ? charId : undefined,
              status: m.status || 'complete',
              // Drawn as the cut-off dash; never part of the text itself.
              cutOff: m.role === 'assistant' && m.cut_off ? true : undefined,
            }
          }),
        })
      } catch (err) {
        console.error('[iris DO] loadHistoryForClient failed:', err)
      }
    }

    // Script mode preference.
    if (this.targetLang?.code) {
      const langMeta = findLanguage(this.targetLang.code)
      if (langMeta?.romanization) {
        const prefRow = await this.env.DB
          .prepare('SELECT script_mode FROM user_script_preferences WHERE user_id = ? AND lang_code = ?')
          .bind(userId, this.targetLang.code)
          .first<{ script_mode: string }>()
        if (prefRow) {
          this.scriptMode = prefRow.script_mode as 'native' | 'romanized' | 'both'
        } else {
          this.broadcastRaw({
            type: 'script_preference_prompt',
            lang_code: this.targetLang.code,
            lang_name: this.targetLang.name,
            romanization_system: langMeta.romanization.system,
            example_native: langMeta.romanization.example_native,
            example_roman: langMeta.romanization.example_roman,
          })
        }
      }
    }

    // W9/H2: Resume any in-progress widget sessions on reconnect.
    // Send ALL in-progress sessions (not just the most recent) so every
    // exercise type (flashcard, fill-blank, gender-pick, definition, quiz)
    // restores after a background/reload — mirrors C's index.ts resume path.
    if (this.conversationId) {
      try {
        const inProgressRes = await this.env.DB
          .prepare(
            `SELECT * FROM widget_sessions
             WHERE conversation_id = ? AND status = 'in_progress'
             ORDER BY position ASC`,
          )
          .bind(this.conversationId)
          .all<WidgetSessionRow>()
        if (inProgressRes.results && inProgressRes.results.length > 0) {
          const sessions = await Promise.all(
            inProgressRes.results.map(async (session) => {
              // Fetch stored answers so the client can resume at the right item.
              let answers: Array<{ item_index: number; answer: unknown; is_correct: boolean | null }> = []
              try {
                const answerRows = await this.env.DB
                  .prepare(
                    `SELECT item_index, answer, is_correct FROM widget_answers
                     WHERE widget_session_id = ? ORDER BY item_index ASC`,
                  )
                  .bind(session.id)
                  .all<{ item_index: number; answer: string; is_correct: number | null }>()
                answers = (answerRows.results ?? []).map((r) => ({
                  item_index: r.item_index,
                  answer: JSON.parse(r.answer) as unknown,
                  is_correct: r.is_correct === null ? null : Boolean(r.is_correct),
                }))
              } catch { /* non-critical — resume without answers */ }

              // Strip correct_map (server-side grading only) before sending to client.
              let widgetPayload: Record<string, unknown> | null = null
              try {
                const c = JSON.parse(session.content) as Record<string, unknown>
                const { correct_map: _, ...rest } = c
                widgetPayload = { ...rest, type: session.type, widget_id: session.id }
              } catch { /* malformed content — skip payload */ }

              return {
                widget_id: session.id,
                session_type: session.type,
                current_item: session.current_item,
                message_id: session.message_id,
                widget_payload: widgetPayload,
                answers,
              }
            }),
          )
          // Send widget_sessions (the T1 client's resume path: injectWidgetIntoTurn
          // + onWidgetSessions to seed quiz progress and inline exercise state).
          this.broadcastRaw({ type: 'widget_sessions', sessions })
        }

        // Send abandoned session IDs so the client can render them read-only.
        const abandonedRes = await this.env.DB
          .prepare(
            `SELECT id FROM widget_sessions
             WHERE conversation_id = ? AND status = 'abandoned'`,
          )
          .bind(this.conversationId)
          .all<{ id: string }>()
        if (abandonedRes.results && abandonedRes.results.length > 0) {
          this.broadcastRaw({
            type: 'widget_abandoned',
            widget_ids: abandonedRes.results.map((r) => r.id),
          })
        }
      } catch (err) {
        console.warn('[iris DO] onConnect: widget resume check failed:', err)
      }
    }

    // ---- Welcome turn (first-session tutorial) ----
    // Fire exactly once: on the very first initialization (not reconnects),
    // when history is empty and the tutorial has not been completed yet.
    // The turn is free (skipBilling) and the synthetic user transcript is
    // not broadcast (silent) or persisted to D1 (noPersistUser).
    if (!wasInitialized && this.history.length === 0 && this.tutorialComplete === 0) {
      this.runTurn('[welcome]', 'tutorial', {
        silent: true,
        skipBilling: true,
        noPersistUser: true,
      }).catch((err: unknown) => {
        console.error('[iris DO] welcome turn failed:', err)
      })
    }
  }

  // ---- Helpers ----

  private async loadStateFromD1(): Promise<void> {
    const userId = this.userId

    // Target language + tutorial state + tts_speed + email (for weblab evaluation).
    const savedLang = await this.env.DB
      .prepare(`SELECT target_lang_code AS code, target_lang_name AS name,
                       target_lang_english AS english,
                       tutorial_memory, tutorial_complete, tts_speed,
                       text_only_mode, email, ai_consent_version
                FROM users WHERE id = ?`)
      .bind(userId)
      .first<{
        code: string | null; name: string | null; english: string | null
        tutorial_memory: string | null; tutorial_complete: number | null
        tts_speed: number | null; text_only_mode: number | null
        email: string | null; ai_consent_version: number | null
      }>()
    this.userEmail = savedLang?.email ?? ''

    // Evaluate iris-multi-language weblab. When off (control): always German.
    const mlResult = await evaluateFeature(
      this.env.DB,
      'iris-multi-language',
      { userId, email: this.userEmail || undefined },
    )
    this.multiLangEnabled = mlResult.treatment === 'T1'

    // Evaluate every feature referenced by FEATURE_GATED_TOOLS so no gated
    // tool can be silently excluded because its feature was never evaluated.
    const uniqueFeatures = [...new Set(Object.values(FEATURE_GATED_TOOLS))]
    this.featureFlags.clear()
    for (const feat of uniqueFeatures) {
      const r = await evaluateFeature(
        this.env.DB,
        feat,
        { userId, email: this.userEmail || undefined },
      )
      this.featureFlags.set(feat, r.treatment === 'T1')
    }

    const storedLang = savedLang && savedLang.code && savedLang.name && savedLang.english
      ? { code: savedLang.code, name: savedLang.name, english: savedLang.english }
      : null
    // When multi-language is off: ignore stored language and use German.
    this.targetLang = this.multiLangEnabled ? storedLang : GERMAN
    this.nextLanguage = this.targetLang?.code
    this.tutorialMemory   = savedLang?.tutorial_memory   ?? null
    this.tutorialComplete = savedLang?.tutorial_complete ?? 1  // safe default: skip
    const speedResult = await evaluateFeature(
      this.env.DB,
      'iris-speaking-speed',
      { userId, email: this.userEmail || undefined },
    )
    this.speakingSpeedEnabled = speedResult.treatment === 'T1'
    this.userTtsSpeed = this.speakingSpeedEnabled ? savedLang?.tts_speed ?? 1.0 : 1.0
    this.textOnlyMode = savedLang?.text_only_mode === 1
    this.aiConsentVersion = savedLang?.ai_consent_version ?? 0

    // Character / quest state.
    const ss = await this.env.DB
      .prepare('SELECT active_character, active_quest, current_region, active_voice_id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .bind(userId)
      .first<{ active_character: string | null; active_quest: string | null; current_region: string | null; active_voice_id: string | null }>()

    this.activeCharacterId = ss?.active_character || 'iris'
    this.activeQuest = ss?.active_quest || null
    this.currentRegion = ss?.current_region || 'berlin'
    this.activeVoiceId = ss?.active_voice_id || DEFAULT_VOICE_ID
    this.activeCharacter = getCharacter(this.activeCharacterId) || getCharacter('iris')!

    // Heal inconsistent session state.
    let healedToIris = false
    if (!this.activeQuest && this.activeCharacterId !== 'iris') {
      this.activeCharacterId = 'iris'
      this.activeCharacter = getCharacter('iris')!
      this.activeVoiceId = DEFAULT_VOICE_ID
      healedToIris = true
    }

    // Sync voice ID with character.
    if (this.activeCharacter.voice_id !== this.activeVoiceId) {
      this.activeVoiceId = this.activeCharacter.voice_id
    }

    // Conversation.
    this.conversationId = await getOrCreateConversationForLanguage(
      this.env.DB, userId, this.targetLang?.code ?? null,
    )
    getOrCreateConversationState(this.conversationId, this.activeCharacterId, this.activeQuest || undefined)

    // History cap: 20 messages sent to Claude (§4.1).
    // Display history (loadHistoryForClient) is unaffected.
    const full = await loadHistory(this.env.DB, this.conversationId)
    this.history = full.slice(-20)

    // If session state was healed, inject a hidden user-side note so the model
    // knows Iris is now speaking. Not persisted to D1 — in-memory context only.
    if (healedToIris) {
      this.history.push({ role: 'user', content: 'Iris is now speaking.' })
    }
  }

  // ---- AI data-sharing consent guard (A3, Apple 5.1.2(i)) ----

  private aiConsentOk(): boolean {
    return this.aiConsentVersion >= AI_CONSENT_VERSION
  }

  /** Tell the page the current disclosure must be accepted first. */
  private rejectForConsent(): void {
    this.broadcastRaw({ type: 'consent_required', version: AI_CONSENT_VERSION })
  }

  // ---- onMessage() dispatcher ----

  protected async onMessage(
    _socket: WebSocket,
    userId: string,
    data: ArrayBuffer | string,
  ): Promise<void> {
    if (typeof data === 'string') {
      await this.connectReady
      await this.handleStringMessage(userId, data)
      return
    }

    // Binary frame: PCM chunk from either PTT blob or live mic stream.
    // A3: no audio reaches any third-party AI before the learner accepted
    // the current disclosure. Wait for the D1 load so a consenting user's
    // first chunk is not dropped on a connect race.
    await this.connectReady
    if (!this.aiConsentOk()) {
      this.rejectForConsent()
      return
    }
    try {
      const buf = data instanceof Blob
        ? await (data as Blob).arrayBuffer()
        : (data as ArrayBuffer)

      // iris-gemini-live T1: the mic stream goes to Gemini Live.
      if (this.geminiLive?.open) {
        this.geminiLive.sendPCM(buf)
        return
      }

      // Live mode: forward PCM to the ElevenLabs realtime STT session.
      if (this.liveSTT && !this.liveSTT.closed) {
        this.liveSTT.sendPCM(buf)
        return
      }

      // PTT caption mode: forward PCM chunk to caption-only realtime session.
      // ptt_caption_stop is guaranteed to arrive (via JSON) before the final
      // batch blob because WS messages are ordered — so by the time the blob
      // arrives, pttCaptionMode is already false and we fall through to batch.
      if (this.pttCaptionMode) {
        if (this.pttSTT && !this.pttSTT.closed) {
          this.pttSTT.sendPCM(buf)
        }
        return
      }

      const audio = new Uint8Array(buf)

      // Pronunciation check mode: score with Azure instead of running a chat turn.
      if (this.pronunciationCheckWidgetId && this.pronunciationCheckReferenceText) {
        await this.handlePronunciationAttempt(audio)
        return
      }

      // PTT mode: transcribe the full audio blob and run a turn.
      //
      // Guard: reject duplicate blobs while a turn is already in progress.
      // On iOS, touchstart synthesizes a mousedown event — both fire the PTT
      // button's handlers, so stopTalk() runs twice and two blobs arrive in
      // quick succession. Without this guard the second blob starts a concurrent
      // runTurn that interleaves with the first's response stream, shattering
      // Iris's reply mid-word and creating a duplicate user bubble.
      // The duplicate is silently dropped (no error/done sent) so the in-flight
      // response is unaffected.
      if (this.runTurnInProgress) {
        console.log(`[iris DO] ptt_blob_dropped_turn_in_progress: user_id=${this.userId} bytes=${buf.byteLength}`)
        return
      }
      this.runTurnInProgress = true
      try {
        console.log(`[iris DO] ptt_audio_recv: user_id=${this.userId} bytes=${buf.byteLength}`)
        const transcript = await transcribe(audio, this.nextLanguage, this.env,
          getQuestKeyterms(this.activeQuest))
        console.log(`[iris DO] ptt_transcript: user_id=${this.userId} len=${transcript.length} empty=${!transcript.trim()}`)
        if (!transcript.trim()) {
          this.broadcastRaw({ type: 'error', message: 'No speech detected' })
          this.broadcastRaw({ type: 'done' })
          return
        }
        if (/^\[.+\]$/.test(transcript.trim())) return
        // Track the promise so handleWidgetFinish can await it before starting
        // the debrief (prevents the "Per" fragment bug — see currentTurnPromise).
        const turnP = this.runTurn(transcript, 'scribe_v3')
        this.currentTurnPromise = turnP.catch(() => {})
        await turnP
      } finally {
        this.runTurnInProgress = false
      }
    } catch (err) {
      console.error('[iris DO] binary handler error:', err)
      const msg = err instanceof IrisProviderError
        ? friendlyMessage(err.kind, err.source)
        : friendlyMessage(classifyAnthropicError(err), 'ai')
      this.broadcastRaw({ type: 'error', message: msg })
      this.broadcastRaw({ type: 'done' })
    }
  }

  private async handleStringMessage(userId: string, raw: string): Promise<void> {
    let msg: Record<string, unknown>
    try { msg = JSON.parse(raw) as Record<string, unknown> }
    catch { return }

    if (msg.type === 'live_start') {
      if (!this.aiConsentOk()) { this.rejectForConsent(); return }
      await this.handleLiveStart()
    } else if (msg.type === 'live_stop') {
      this.handleLiveStop()
    } else if (
      msg.type === 'live_webrtc_correction' &&
      typeof msg.original === 'string' && typeof msg.corrected === 'string'
    ) {
      await this.handleLiveWebrtcCorrection(msg.original, msg.corrected)
    } else if (msg.type === 'ptt_caption_start') {
      if (!this.aiConsentOk()) { this.rejectForConsent(); return }
      await this.handlePttCaptionStart()
    } else if (msg.type === 'ptt_caption_stop') {
      this.handlePttCaptionStop()
    } else if (msg.type === 'activity_cancel') {
      this.activityCancelPending = true
      this.broadcastRaw({ type: 'activity_cancel_ack' })
    } else if (msg.type === 'text_input' && typeof msg.text === 'string' && msg.text.trim()) {
      // Typed turn: no speech was transcribed, so no STT is billed.
      // A3: typed text goes to Anthropic, so it needs the same consent.
      if (!this.aiConsentOk()) { this.rejectForConsent(); return }
      await this.runTurn(msg.text.trim(), TEXT_INPUT_SOURCE)
    } else if (msg.type === 'script_mode' && typeof msg.mode === 'string') {
      this.scriptMode = msg.mode as 'native' | 'romanized' | 'both'
      await this.env.DB
        .prepare('INSERT OR REPLACE INTO user_script_preferences (user_id, lang_code, script_mode) VALUES (?, ?, ?)')
        .bind(userId, this.targetLang?.code ?? '', msg.mode)
        .run()
    } else if (msg.type === 'language_change' && typeof msg.language_code === 'string') {
      // Gate: ignore language changes when multi-language is off.
      if (this.multiLangEnabled) {
        await this.handleLanguageChange(userId, msg.language_code as string)
      }
    } else if (msg.type === 'widget_answer') {
      try {
        await this.handleWidgetAnswer(msg)
      } catch (err) {
        // D1 write or grading threw after gradeWidgetItem returned — the
        // client is waiting and will hang until its 20s timer fires.
        // Send an error verdict immediately so the user gets "try again" now.
        const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
        const itemIndex = typeof msg.item_index === 'number' ? msg.item_index : null
        const clientAnswerId = typeof msg.client_answer_id === 'string' ? msg.client_answer_id : null
        console.error('[iris DO] handleWidgetAnswer threw:', err)
        if (widgetId !== null && itemIndex !== null && clientAnswerId !== null) {
          this.broadcastRaw({
            type: 'widget_item_graded',
            widget_id: widgetId,
            item_index: itemIndex,
            client_answer_id: clientAnswerId,
            is_correct: null,
            grading_data: { verdict: 'error', feedback: 'Server error; please try again.' },
          })
        }
      }
    } else if (msg.type === 'widget_finish') {
      await this.handleWidgetFinish(msg)
    } else if (msg.type === 'race_finish') {
      await this.handleRaceFinish(msg)
    } else if (msg.type === 'pronunciation_skip' && typeof msg.widget_id === 'string') {
      await this.handlePronunciationSkip(msg.widget_id as string)
    } else if (msg.type === 'pronunciation_check_start') {
      // Echoed from the tool executor via ctx.send(); sets routing state for the
      // next binary audio blob. The tool already created the DB row.
      if (typeof msg.widget_id === 'string' && typeof msg.reference_text === 'string') {
        this.pronunciationCheckWidgetId = msg.widget_id as string
        this.pronunciationCheckSessionId = msg.widget_id as string  // session_id == widget_id
        this.pronunciationCheckReferenceText = msg.reference_text as string
        this.pronunciationCheckAttemptIndex = 0
      }
    } else if (msg.type === 'timeout') {
      // C14: Client timer expired — increment strike; broadcast quest_failed when
      // max strikes reached (mirrors v1 timeout/strike logic).
      if (this.activeQuest) {
        const state = incrementStrike(this.conversationId)
        if (state?.ended) {
          this.broadcastRaw({ type: 'quest_failed', reason: 'timeout', strikes: state.strikes })
        }
      }
    } else if (msg.type === 'help_start' && typeof msg.slug === 'string' && typeof msg.title === 'string') {
      // The learner tapped Start on a help entry. Fire a silent system turn
      // so Iris begins the activity without showing a user message bubble.
      if (!this.runTurnInProgress) {
        const instruction = `The learner tapped Start on "${msg.title as string}" in Help; begin it now.`
        this.runTurn(instruction, 'widget', { silent: true }).catch((err: unknown) => {
          console.error('[iris DO] help_start runTurn error:', err)
        })
      }
    } else if (msg.type === 'tts_speed' && typeof msg.speed === 'number' && this.speakingSpeedEnabled) {
      // Live speed update from SettingsPage — clamp to valid range and cache.
      const speed = Math.max(0.7, Math.min(1.2, msg.speed))
      this.userTtsSpeed = speed
    } else if (msg.type === 'text_only_mode' && typeof msg.enabled === 'boolean') {
      // Live update from Settings / the mic gate. D1 is written by
      // POST /api/settings; this only refreshes the cached value.
      this.textOnlyMode = msg.enabled
    } else if (msg.type === 'ai_consent') {
      // The learner accepted on this page (POST /api/consent/ai wrote D1).
      // Re-read the stored version — the client's claim is not trusted.
      const row = await this.env.DB
        .prepare('SELECT ai_consent_version FROM users WHERE id = ?')
        .bind(userId)
        .first<{ ai_consent_version: number | null }>()
      this.aiConsentVersion = row?.ai_consent_version ?? 0
    } else if (msg.type === 'reset') {
      // Item 10: gate reset to E2E test accounts only.
      const allowedIds = (this.env.IRIS_E2E_USER_IDS ?? '')
        .split(',').map((s: string) => s.trim()).filter(Boolean)
      if (!allowedIds.includes(userId)) {
        console.warn(`[iris DO] reset rejected for userId=${userId} — not a test account`)
        return
      }
      await this.handleReset()
    }
    // widget_cancel is a no-op (non-blocking widgets; handled client-side).
  }

  private async handleReset(): Promise<void> {
    // Clear in-memory state.
    this.history.length = 0
    this.activeCharacterId = 'iris'
    this.activeCharacter = getCharacter('iris')!
    this.activeQuest = null
    this.activeVoiceId = DEFAULT_VOICE_ID
    clearConversationState(this.conversationId)
    // Clear D1 conversation data (order: widget_answers → widget_sessions → messages).
    await this.env.DB.batch([
      this.env.DB.prepare(
        `DELETE FROM widget_answers
         WHERE widget_session_id IN (
           SELECT id FROM widget_sessions WHERE conversation_id = ?
         )`
      ).bind(this.conversationId),
      this.env.DB.prepare(
        'DELETE FROM widget_sessions WHERE conversation_id = ?'
      ).bind(this.conversationId),
      this.env.DB.prepare(
        'DELETE FROM messages WHERE conversation_id = ?'
      ).bind(this.conversationId),
    ]).catch((err: unknown) => console.error('[iris DO] reset: DB delete failed:', err))
    this.broadcastRaw({ type: 'reset_ack', active_character: this.activeCharacterId })
    console.log(`[iris DO] reset complete: userId=${this.userId}`)
  }

  private async handleLiveStart(): Promise<void> {
    // If already live, ignore (idempotent).
    if ((this.liveSTT && !this.liveSTT.closed) || this.geminiLive?.open) {
      this.broadcastRaw({ type: 'live_started' })
      return
    }

    // iris-gemini-live: T1 learners go live on Gemini Live; control keeps
    // ElevenLabs speech to text, Claude and ElevenLabs text to speech.
    if (await isGeminiLiveEnabled(this.env.DB, this.userId, this.userEmail)) {
      await this.handleGeminiLiveStart()
      return
    }

    // Capture generation before the async ElevenLabs open.  If onConnect()
    // runs on a reconnect while we're awaiting, it will increment
    // liveSessionGeneration; we detect that and discard the stale handle.
    const myGen = this.liveSessionGeneration

    try {
      const stt = await openRealtimeSTT({
        env: this.env,
        language: this.nextLanguage,
        keyterms: getQuestKeyterms(this.activeQuest),
        onPartial: (text) => {
          this.broadcastRaw({ type: 'live_caption', text })
        },
        onCommitted: (text) => {
          // Committed utterance → run a turn (same path as PTT).
          // runTurnLive queues if a turn is already in progress, so Iris
          // finishes her current response before replying to the new input.
          console.log(`[iris DO] live_committed: user_id=${this.userId} len=${text.length}`)
          this.runTurnLive(text).catch((err: unknown) => {
            console.error('[iris DO] live onCommitted runTurn error:', err)
          })
        },
        onError: (msg) => {
          console.error('[iris DO] realtime STT error:', msg)
        },
        onClose: (info) => {
          if (this.liveSTT === stt) {
            this.liveSTT = null
          }
          console.log('[iris DO] realtime STT upstream close:', info)
          this.broadcastRaw({ type: 'live_closed', reason: 'stt_upstream_close', detail: info })
        },
      })
      // If a reconnect happened while we were opening the STT session, discard
      // the handle — the client's reconnect effect will re-send live_start and
      // a fresh handleLiveStart() call will open a new session on the new WS.
      if (this.liveSessionGeneration !== myGen) {
        try { stt.close() } catch { /* ignore */ }
        return
      }
      this.liveSTT = stt
      this.broadcastRaw({ type: 'live_started' })
    } catch (err) {
      if (this.liveSessionGeneration !== myGen) return // superseded; ignore error
      console.error('[iris DO] openRealtimeSTT failed:', err)
      this.broadcastRaw({ type: 'error', message: 'Could not start live mode' })
      this.broadcastRaw({ type: 'live_closed', reason: 'stt_open_failed', detail: { error: String(err) } })
    }
  }

  private async handleGeminiLiveStart(): Promise<void> {
    const myGen = this.liveSessionGeneration
    const runner = new GeminiLiveRunner(this as unknown as GeminiDoState, (reason, detail) => {
      if (this.geminiLive === runner) this.geminiLive = null
      console.log(`[iris DO] gemini live closed: reason=${reason}`)
      this.broadcastRaw({ type: 'live_closed', reason, detail })
    })
    try {
      await runner.start()
      if (this.liveSessionGeneration !== myGen) { runner.stop(); return }
      this.geminiLive = runner
      this.broadcastRaw({ type: 'live_started' })
    } catch (err) {
      if (this.liveSessionGeneration !== myGen) return
      const code = err instanceof Error ? err.message : String(err)
      console.error('[iris DO] gemini live start failed:', code)
      const reason = code === 'gemini_not_configured' || code === 'gemini_spend_cap' ? code : 'gemini_open_failed'
      this.broadcastRaw({ type: 'error', message: 'Could not start live mode' })
      this.broadcastRaw({ type: 'live_closed', reason, detail: { error: code } })
    }
  }

  private handleLiveStop(): void {
    if (this.geminiLive) {
      const g = this.geminiLive
      this.geminiLive = null
      g.stop()
      this.broadcastRaw({ type: 'live_closed', reason: 'stop_requested' })
      return
    }
    const stt = this.liveSTT
    if (!stt) {
      this.broadcastRaw({ type: 'live_closed', reason: 'stop_no_session' })
      return
    }
    this.liveSTT = null
    try { stt.close() } catch { /* ignore */ }
    this.broadcastRaw({ type: 'live_closed', reason: 'stop_requested' })
  }

  // ---- PTT caption handlers ----

  private async handlePttCaptionStart(): Promise<void> {
    // Idempotent: if a session is already open, just ack again.
    if (this.pttSTT && !this.pttSTT.closed) {
      this.broadcastRaw({ type: 'ptt_caption_started' })
      return
    }

    this.pttCaptionMode = true
    try {
      const stt = await openRealtimeSTT({
        env: this.env,
        language: this.nextLanguage,
        keyterms: getQuestKeyterms(this.activeQuest),
        onPartial: (text) => {
          // Forward partial transcripts as live_caption — same element as live mode.
          this.broadcastRaw({ type: 'live_caption', text })
        },
        onCommitted: (_text) => {
          // No-op: batch blob provides the final transcript.
          // We deliberately discard committed text here so the batch path
          // is the sole source of truth for the final turn.
        },
        onError: (msg) => {
          console.error('[iris DO] ptt realtime STT error:', msg)
        },
        onClose: (info) => {
          if (this.pttSTT === stt) {
            this.pttSTT = null
            this.pttCaptionMode = false
          }
          console.log('[iris DO] ptt realtime STT upstream close:', info)
        },
      })
      // If pttCaptionMode was cleared while we were opening (e.g. the user
      // released the button before the session opened), discard the handle.
      if (!this.pttCaptionMode) {
        try { stt.close() } catch { /* ignore */ }
        return
      }
      this.pttSTT = stt
      this.broadcastRaw({ type: 'ptt_caption_started' })
    } catch (err) {
      if (!this.pttCaptionMode) return // already stopped; ignore error
      this.pttCaptionMode = false
      console.error('[iris DO] openRealtimeSTT (ptt) failed:', err)
      // Non-fatal: PTT continues without captions; don't surface to the user.
    }
  }

  private handlePttCaptionStop(): void {
    this.pttCaptionMode = false
    if (this.pttSTT) {
      const stt = this.pttSTT
      this.pttSTT = null
      try { stt.close() } catch { /* ignore */ }
    }
    // Clear any displayed caption immediately on stop.
    this.broadcastRaw({ type: 'live_caption', text: '' })
  }

  private async handleWidgetAnswer(msg: Record<string, unknown>): Promise<void> {
    const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
    const itemIndex = typeof msg.item_index === 'number' ? msg.item_index : null
    const clientAnswerId = typeof msg.client_answer_id === 'string' ? msg.client_answer_id : null
    if (!widgetId || itemIndex === null || !clientAnswerId) return

    const session = await this.env.DB
      .prepare(`SELECT * FROM widget_sessions WHERE id = ? AND status = 'in_progress'`)
      .bind(widgetId)
      .first<WidgetSessionRow>()
    if (!session) return

    let content: Record<string, unknown>
    try { content = JSON.parse(session.content) as Record<string, unknown> }
    catch { content = {} }

    // A3: a typed answer that needs the AI grader is not sent before consent.
    // Nothing is stored; the client shows the disclosure and "Try again".
    if (session.type === 'generated-quiz' && !this.aiConsentOk()) {
      const spec = (content.specs as QuizItemSpec[] | undefined)?.[itemIndex]
      if (spec && needsAiGrading(spec, msg.answer as GeneratedQuizItemAnswer | undefined)) {
        this.rejectForConsent()
        this.broadcastRaw({
          type: 'widget_item_graded',
          widget_id: widgetId,
          item_index: itemIndex,
          client_answer_id: clientAnswerId,
          is_correct: null,
          grading_data: { verdict: 'error', feedback: 'Accept AI data sharing to have this checked.' },
        })
        return
      }
    }

    const { isCorrect, gradingData } = await gradeWidgetItem(
      session.type, content, itemIndex, msg.answer, this.anthropic,
    )

    const writeP: Promise<void> = this.env.DB.batch([
      this.env.DB
        .prepare(
          `INSERT INTO widget_answers
           (id, widget_session_id, item_index, client_answer_id, answer, is_correct, grading_data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT DO NOTHING`,
        )
        .bind(
          newId(), widgetId, itemIndex, clientAnswerId,
          JSON.stringify(msg.answer),
          isCorrect === null ? null : isCorrect ? 1 : 0,
          gradingData ? JSON.stringify(gradingData) : null,
          nowSec(),
        ),
      this.env.DB
        .prepare(
          `UPDATE widget_sessions
           SET current_item = COALESCE(
                 (SELECT MAX(item_index) + 1 FROM widget_answers
                  WHERE widget_session_id = ?1), 0),
               running_score = (
                 SELECT CAST(SUM(is_correct) AS REAL) /
                        NULLIF(COUNT(is_correct), 0)
                 FROM widget_answers WHERE widget_session_id = ?1)
           WHERE id = ?1 AND status = 'in_progress'`,
        )
        .bind(widgetId),
    ]).then(() => { /* void */ })

    if (!this.pendingAnswerWrites.has(widgetId)) this.pendingAnswerWrites.set(widgetId, [])
    this.pendingAnswerWrites.get(widgetId)!.push(writeP)
    await writeP

    if (session.type === 'generated-quiz' && gradingData) {
      this.broadcastRaw({
        type: 'widget_item_graded',
        widget_id: widgetId,
        item_index: itemIndex,
        client_answer_id: clientAnswerId,
        is_correct: isCorrect,
        grading_data: gradingData,
      })
    }
  }

  private async handleWidgetFinish(msg: Record<string, unknown>): Promise<void> {
    const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
    if (!widgetId) return

    // Wait for in-flight widget_answer writes before querying.
    const pending = this.pendingAnswerWrites.get(widgetId) ?? []
    if (pending.length > 0) {
      await Promise.allSettled(pending)
      this.pendingAnswerWrites.delete(widgetId)
    }

    const session = await this.env.DB
      .prepare(`SELECT * FROM widget_sessions WHERE id = ? AND conversation_id = ?`)
      .bind(widgetId, this.conversationId)
      .first<WidgetSessionRow>()
    if (!session || session.status !== 'in_progress') return

    const finalScore = await computeFinalScore(this.env.DB, widgetId)
    await this.env.DB
      .prepare(`UPDATE widget_sessions SET status = 'finished', score = ?, finished_at = ? WHERE id = ?`)
      .bind(finalScore, nowSec(), widgetId)
      .run()

    const widgetResult = await buildWidgetResult(this.env.DB, session, finalScore)

    // Award XP first (fast DB calls only — must precede broadcastRaw so the
    // level-up animation fires with the result).
    try {
      const wr = widgetResult as Record<string, unknown>
      const wScore = typeof wr.score === 'number' ? wr.score : 0
      const wTotal = typeof wr.total === 'number' ? wr.total : 0
      const isFirstAttempt = !widgetId.endsWith('-retake')
      const { breakdown: xpBreakdown } = computeActivityXp({ score: wScore, total: wTotal, isFirstAttempt })
      const xpResult = await awardActivityXp(this.env.DB, this.userId, widgetId, xpBreakdown)
      if (xpResult.earned > 0) {
        widgetResult.xp_award = {
          earned: xpResult.earned,
          breakdown: xpResult.breakdown,
          old_level: xpResult.oldLevel,
          new_level: xpResult.newLevel,
          old_xp: xpResult.oldXp,
          new_xp: xpResult.newXp,
          xp_to_next: xpResult.xpToNext,
          leveled_up: xpResult.leveledUp,
          levels_gained: xpResult.levelsGained,
          level_steps: xpResult.levelSteps,
        }
      }
    } catch (err) {
      console.warn('[iris DO] widget_finish: XP award failed:', err)
    }

    // For generated-quiz: generate "To work on" note from almost+wrong items.
    // This calls Claude Haiku and can be slow.  Cap at 10 s so the client's
    // 12-second save-timer doesn't fire before broadcastRaw is reached.
    if (session.type === 'generated-quiz' && widgetResult.items) {
      type ItemLike = { kind: string; correct: boolean; almost?: boolean; typed_answer?: string; expected?: string; sentence?: string; prompt?: string; reason?: string; replacement?: string; feedback?: string }
      const items = widgetResult.items as ItemLike[]
      const imperfect = items.filter((it) =>
        (it.kind === 'fill-blank' || it.kind === 'freeform') && (!it.correct || it.almost)
      )
      // A3: the note sends typed answers to Anthropic, so it needs consent.
      if (imperfect.length > 0 && this.aiConsentOk()) {
        await Promise.race([
          (async () => {
            try {
              const mistakeLines = imperfect.map((it) => {
                const verdict = it.almost ? 'almost' : 'wrong'
                // Include the full question context so the note generator can
                // identify the actual grammar point without guessing.
                const context = it.sentence
                  ? `sentence: "${it.sentence}"`
                  : it.prompt ? `question: "${it.prompt}"` : ''
                const detail = it.reason
                  ? `reason: "${it.reason}"`
                  : it.feedback ? `feedback: "${it.feedback}"` : ''
                const correction = it.replacement
                  ? `typed "${it.typed_answer}", correct "${it.replacement}"`
                  : `typed "${it.typed_answer}", expected "${it.expected}"`
                return `- ${verdict}: ${correction}${context ? '; ' + context : ''}${detail ? '; ' + detail : ''}`
              }).join('\n')
              const workOnPrompt = `A German learner just finished a quiz with these mistakes:\n\n${mistakeLines}\n\nWrite a short "to work on" note for the learner.\nRules:\n- If there are 2+ distinct error types: use a bulleted list (max 3 bullets, start each with "- ").\n- If only one error type or one item: write a single plain sentence (no bullet).\n- Each point is concrete with the corrected example in quotes.\n- Write in English.\n- Be brief and actionable. No praise. No "you should".\n- GRAMMAR RULE ACCURACY: Only name a grammatical rule if it is directly and clearly demonstrated by the given sentence and answer pair. Do not invent rules. If a sentence contains no preposition, do not say the error is about "prepositions". If you are not sure which rule applies, describe the correction concretely (e.g. "Use \\"dir\\" not \\"du\\" in \\"Wie geht\\'s dir?\\"") without naming a rule.\n- For vocabulary substitution errors, focus on what the correct word is, not on a grammar rule.\n\nReturn JSON only: {"work_on": "..."}\nNo prose, no markdown fences.`
              const workOnResp = await this.anthropic.messages.create({
                model: 'claude-haiku-4-5',
                max_tokens: 300,
                messages: [{ role: 'user', content: workOnPrompt }],
              })
              const workOnText = workOnResp.content
                .filter((b): b is Anthropic.TextBlock => b.type === 'text')
                .map((b) => b.text).join('').trim()
                .replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
              const parsed = JSON.parse(workOnText) as { work_on?: string }
              if (typeof parsed.work_on === 'string' && parsed.work_on.trim()) {
                widgetResult.work_on = parsed.work_on.trim()
              }
            } catch (err) {
              console.warn('[iris DO] work_on generation failed:', err)
            }
          })(),
          new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
        ])
      }
    }

    this.broadcastRaw(widgetResult)

    // Persist quiz attempt to quiz_attempts for Progress page history.
    if (session.type === 'generated-quiz' && this.targetLang) {
      try {
        const quizContent = JSON.parse(session.content) as {
          title?: string
          topic_hint?: string
          cefr_level?: string
          specs?: QuizItemSpec[]
        }
        const quizItems = widgetResult.items as GeneratedQuizItemResult[] | undefined
        if (quizContent.specs && quizItems && quizItems.length > 0) {
          storeQuizAttempt(
            this.env.DB,
            this.userId,
            this.targetLang.code,
            quizContent.topic_hint,
            quizContent.cefr_level ?? 'A2',
            session.created_at,
            quizContent.specs,
            quizItems,
            quizContent.title,
            widgetId,
          ).catch((err) => {
            console.warn('[iris DO] widget_finish: storeQuizAttempt failed:', err)
          })
        }
      } catch (err) {
        console.warn('[iris DO] widget_finish: failed to parse session content for quiz storage:', err)
      }
    }

    // Persist result into message content_blocks so it survives reload.
    try {
      const msgRow = await this.env.DB
        .prepare(`SELECT content FROM messages WHERE id = ?`)
        .bind(session.message_id)
        .first<{ content: string }>()
      if (msgRow?.content?.startsWith('[')) {
        const blocks = JSON.parse(msgRow.content) as ContentBlock[]
        const updated = blocks.map((b) => {
          if (b.type === 'widget' && (b as WidgetContentBlock).widget_id === widgetId) {
            return { ...b, result: widgetResult, status: 'completed' } as unknown as WidgetContentBlock
          }
          return b
        })
        await this.env.DB
          .prepare(`UPDATE messages SET content = ?, updated_at = ? WHERE id = ?`)
          .bind(JSON.stringify(updated), nowSec(), session.message_id)
          .run()
      }
    } catch (err) {
      console.warn('[iris DO] widget_finish: failed to update message content_blocks:', err)
    }

    // Debrief turn.
    // Await any in-progress PTT/live turn (including its TTS phase) before
    // starting the debrief.  Without this, if the user finishes the widget
    // quickly (while Iris's launch-turn TTS is still streaming), the launch
    // turn's `done` event fires mid-debrief and the client commits the first
    // partial text chunk ("Per" from "Perfect!") as a separate bubble.
    await this.currentTurnPromise
    const debriefScore = (widgetResult as Record<string, unknown>).score as number ?? 0
    const debriefTotal = (widgetResult as Record<string, unknown>).total as number ?? 0
    const debriefText = `[widget_finished: ${JSON.stringify({ widget_id: widgetId, score: debriefScore, total: debriefTotal })}]`
    // quiet: the client is closing out a quiz that was answered in an earlier
    // visit; store the result without Iris speaking about it.
    if (msg.quiet === true) return
    await this.runTurn(debriefText, 'widget', { silent: true, msgCharacter: '__widget_finish__' })
  }

  /** Handle race_finish: save run, update session, broadcast result + debrief. */
  private async handleRaceFinish(msg: Record<string, unknown>): Promise<void> {
    const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
    const score = typeof msg.score === 'number' ? msg.score : 0
    const finished = msg.finished === true
    const time_ms = typeof msg.time_ms === 'number' ? msg.time_ms : null
    if (!widgetId) return

    const session = await this.env.DB
      .prepare(`SELECT * FROM widget_sessions WHERE id = ? AND conversation_id = ?`)
      .bind(widgetId, this.conversationId)
      .first<{ id: string; type: string; status: string; content: string | null }>()
    if (!session || session.status !== 'in_progress' || session.type !== 'race') return

    // Mark session finished.
    await this.env.DB
      .prepare(`UPDATE widget_sessions SET status = 'finished', score = ?, finished_at = ? WHERE id = ?`)
      .bind(score, nowSec(), widgetId)
      .run()

    // Load the race_id from session content (set when the widget was sent).
    // Fall back to scanning race_questions via widget_id; for now we store it
    // as a simple JSON blob in the widget_sessions content column.
    let raceId = 'race-de-001'
    try {
      if (session.content) {
        const c = JSON.parse(session.content) as Record<string, unknown>
        if (typeof c.race_id === 'string') raceId = c.race_id
      }
    } catch { /* use default */ }

    // Save the run record.
    const runId = `run-${widgetId}`
    await this.env.DB
      .prepare(
        `INSERT OR IGNORE INTO race_runs (id, race_id, user_id, score, finished, time_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(runId, raceId, this.userId, score, finished ? 1 : 0, time_ms, nowSec())
      .run()

    // Load new personal best.
    const pbRow = await this.env.DB
      .prepare(`SELECT MAX(score) AS best FROM race_runs WHERE race_id = ? AND user_id = ?`)
      .bind(raceId, this.userId)
      .first<{ best: number | null }>()

    const result = {
      type: 'widget_result',
      widget_id: widgetId,
      widget_type: 'race',
      run: { race_id: raceId, score, finished, time_ms },
      personal_best: pbRow?.best ?? score,
    }
    this.broadcastRaw(result)

    // Same guard as handleWidgetFinish: wait for any in-progress PTT turn's
    // TTS to finish so the previous done doesn't split the debrief.
    await this.currentTurnPromise
    const debriefText = `[race_finished: ${JSON.stringify({ widget_id: widgetId, score, finished, time_ms })}]`
    await this.runTurn(debriefText, 'widget', { silent: true, msgCharacter: '__widget_finish__' })
  }

  private async handleLanguageChange(userId: string, langCode: string): Promise<void> {
    const { findLanguage } = await import('../../client/languages')
    const langMeta = findLanguage(langCode)
    if (!langMeta) return

    this.targetLang = { code: langMeta.code, name: langMeta.name, english: langMeta.english }
    this.nextLanguage = langCode
    this.conversationId = await getOrCreateConversationForLanguage(this.env.DB, this.userId, langCode)

    const full = await loadHistory(this.env.DB, this.conversationId)
    this.history = full.slice(-20)

    await this.env.DB
      .prepare('UPDATE users SET target_lang_code = ?, target_lang_name = ?, target_lang_english = ? WHERE id = ?')
      .bind(langMeta.code, langMeta.name, langMeta.english, userId)
      .run()

    this.broadcastRaw({ type: 'language_changed', language_code: langCode, language_name: langMeta.name })
    await sendUserChats(this.env.DB, userId, {
      send: (data: string) => this.broadcastRaw(JSON.parse(data) as Record<string, unknown>),
    } as unknown as WebSocket)
  }

  // ---- Broadcast WebSocket shim ----

  /**
   * Returns a fake WebSocket whose `.send(data)` fans out to all connected
   * sessions. Used to pass a single WS to openStreamingTTS / streamTTSBatch
   * when the DO may have multiple connected clients (e.g. two tabs).
   */
  private makeBroadcastWS(): WebSocket {
    const self = this
    return {
      send(data: ArrayBuffer | string) {
        for (const ws of self.sessions.keys()) {
          try { ws.send(data) } catch { /* socket closed */ }
        }
      },
    } as unknown as WebSocket
  }

  // ---- runTurnLive: live-mode turn with pending-transcript queue ----
  //
  // Called only from the live-STT onCommitted callback.  If a turn is already
  // in progress, the new transcript is held in pendingLiveTranscript; the
  // in-progress turn drains it when it completes.  This prevents concurrent
  // runTurn() calls from interleaving TTS audio streams.
  private async runTurnLive(text: string): Promise<void> {
    if (this.runTurnInProgress) {
      // Queue for after current turn; last committed transcript wins.
      this.pendingLiveTranscript = text
      return
    }
    this.runTurnInProgress = true
    try {
      await this.runTurn(text, 'scribe_v2_realtime')
    } finally {
      this.runTurnInProgress = false
      if (this.pendingLiveTranscript) {
        const queued = this.pendingLiveTranscript
        this.pendingLiveTranscript = null
        // Fire-and-forget: the outer caller already returned.
        this.runTurnLive(queued).catch((err: unknown) => {
          console.error('[iris DO] queued live runTurn error:', err)
        })
      }
    }
  }

  // ---- iris-live-webrtc: custom-LLM turn (ElevenLabs owns audio) ----
  //
  // The Worker has already verified the ElevenLabs Bearer secret and the
  // signed session token, and passes the verified user id in a header.
  // Runs a normal Iris turn (history, tools, widgets, billing) with TTS
  // off; spoken text streams back to ElevenLabs as OpenAI SSE. The open
  // WebSocket (if any) still gets transcript / response_text / widgets,
  // so the page shows captions and activities as usual.
  private async handleLiveWebrtcTurn(request: Request): Promise<Response> {
    const userId = request.headers.get('X-Iris-Live-User') ?? ''
    if (!userId) return new Response('missing user', { status: 400 })
    let text = ''
    let prevReply = ''
    let session = ''
    try {
      const body = await request.json() as { text?: unknown; prev_reply?: unknown; session?: unknown }
      text = typeof body.text === 'string' ? body.text.trim() : ''
      prevReply = typeof body.prev_reply === 'string' ? body.prev_reply : ''
      session = typeof body.session === 'string' ? body.session : ''
    } catch { /* fall through */ }
    if (!text) return new Response('missing text', { status: 400 })

    if (!this.initialized || this.userId !== userId) {
      this.userId = userId
      await ensureUserProgress(this.env.DB, userId)
      await this.loadStateFromD1()
      this.initialized = true
    }

    // Unit 1 (design.iris-live-webrtc~dd89c0cf): ElevenLabs cancels the
    // stream for speculative requests and on barge-in. The guard aborts the
    // Claude call; runTurn drops a turn cancelled before any text, and the
    // next request's history settles the rest (reconcileLiveReply).
    const guard = new LiveTurnGuard()
    guard.session = session
    const sse = openAiSseStream('iris', () => {
      guard.cancel()
      console.log(`[iris DO] live_webrtc_stream_cancelled: committed=${guard.committed} sent_len=${guard.sent.length}`)
    })
    const run = async (): Promise<void> => {
      // A cancelled turn stops quickly, but wait (bounded) so turns never
      // interleave.
      const deadline = Date.now() + 30_000
      while (this.runTurnInProgress && !guard.aborted && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100))
      }
      if (guard.aborted) {
        console.log('[iris DO] live_webrtc_speculative_dropped: stage=queued')
        sse.close()
        return
      }
      this.runTurnInProgress = true
      this.liveWebrtcTurnActive = true
      try {
        // ElevenLabs' history on this request says whether the last reply
        // was heard; settle it before Claude sees the history.
        await this.reconcileLiveReply(prevReply, text, session)
        await this.runTurn(text, 'elevenlabs_convai_webrtc', {
          textSink: (d) => { guard.sent += d; sse.write(d) },
          textPause: () => {
            const b = speechBreak(guard.sent)
            if (b) { guard.sent += b; sse.write(b) }
          },
          liveGuard: guard,
        })
      } catch (err) {
        console.error('[iris DO] live-webrtc turn error:', err)
      } finally {
        this.runTurnInProgress = false
        this.liveWebrtcTurnActive = false
        sse.close()
      }
      // A barge-in correction can reach the DO (page WebSocket) before the
      // cut-off turn finished saving (ElevenLabs request). Apply it now.
      const pending = this.liveWebrtcPendingCorrection
      this.liveWebrtcPendingCorrection = null
      if (pending) await this.handleLiveWebrtcCorrection(pending.original, pending.corrected)
    }
    this.state.waitUntil(run())
    return new Response(sse.readable, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
    })
  }

  // iris-live-webrtc unit 1: the last live-webrtc reply, kept until it is
  // settled (heard, cut off, or dropped as unheard). Only live-webrtc turns
  // set it, so a correction on the control arm is ignored.
  private liveWebrtcLastReply: LiveLastReply | null = null
  private liveWebrtcTurnActive = false
  private liveWebrtcPendingCorrection: { original: string; corrected: string } | null = null

  /** Run (heard) or discard (unheard) the reply's deferred debit. Idempotent. */
  private settleLiveDebit(last: LiveLastReply, charge: boolean): void {
    if (last.backstop) clearTimeout(last.backstop)
    last.backstop = null
    const debit = last.debit
    last.debit = null
    if (charge && debit) debit()
  }

  /**
   * Settle the last live reply from ElevenLabs' own history on the next
   * request: heard in full, cut off (keep the spoken part), or never heard
   * (speculative reply ElevenLabs threw away after its first tokens: no
   * bubble, no rows, no charge).
   */
  private async reconcileLiveReply(elPrevReply: string, newUserText: string, session: string): Promise<void> {
    const last = this.liveWebrtcLastReply
    if (!last) return
    this.liveWebrtcLastReply = null
    const v = heardVerdict(last.sentText, elPrevReply, last.session, session)
    console.log(`[iris DO] live_webrtc_reconcile: msg_id=${last.msgId} verdict=${v.kind} tools_ran=${last.toolsRan} sent_len=${last.sentText.length} el_prev_len=${elPrevReply.length}`)
    if (v.kind === 'heard' || v.kind === 'other_session' || (v.kind === 'unheard' && last.toolsRan)) {
      this.settleLiveDebit(last, true)
      return
    }
    if (v.kind === 'cut') {
      const plan = planCorrection(last, false, last.sentText, v.spoken)
      if (plan.action === 'apply') await this.applyLiveCut(last, plan, v.spoken)
      else this.settleLiveDebit(last, true)
      return
    }
    const dropUser = userTextContinues(last.userText, newUserText)
    await dropSpeculativeTurn(this.env.DB, { userMsgId: dropUser ? last.userMsgId : null, assistantMsgId: last.msgId })
      .catch((err) => console.warn('[iris DO] unheard reply drop failed:', err))
    this.history = this.history.filter((e) => e !== last.entry && (!dropUser || e !== last.userEntry))
    this.settleLiveDebit(last, false)
    this.broadcastRaw({ type: 'live_turn_dropped', id: last.msgId, user_text: dropUser ? last.userText : null })
    console.log(`[iris DO] live_webrtc_unheard_dropped: msg_id=${last.msgId} drop_user=${dropUser}`)
  }

  /**
   * The page relays ElevenLabs' agent_response_correction (barge-in).
   * Replace the saved reply with the spoken part, mark it cut off, tell
   * Claude the rest was not heard, and trim the bubble.
   */
  private async handleLiveWebrtcCorrection(original: string, corrected: string): Promise<void> {
    const last = this.liveWebrtcLastReply
    const plan = planCorrection(last, this.liveWebrtcTurnActive, original, corrected)
    console.log(`[iris DO] live_webrtc_correction: action=${plan.action}${plan.action === 'ignore' ? ` reason=${plan.reason}` : ''}${plan.action === 'apply' ? ` aligned=${plan.aligned} empty=${plan.empty} original_len=${original.length} corrected_len=${corrected.length}` : ''}`)
    if (plan.action === 'defer') {
      this.liveWebrtcPendingCorrection = { original, corrected }
      return
    }
    if (plan.action !== 'apply' || !last) return
    this.liveWebrtcLastReply = null
    await this.applyLiveCut(last, plan, corrected)
  }

  /** Save only the spoken part of a cut-off reply (nothing spoken: drop it, no charge). */
  private async applyLiveCut(
    last: LiveLastReply, plan: Extract<CorrectionPlan, { action: 'apply' }>, corrected: string,
  ): Promise<void> {
    const t = nowSec()
    if (plan.empty) {
      await this.env.DB
        .prepare(`UPDATE messages SET status = 'abandoned', cut_off = 1, updated_at = ? WHERE id = ?`)
        .bind(t, plan.msgId).run()
    } else {
      const serialized = typeof plan.content === 'string' ? plan.content : JSON.stringify(plan.content)
      await this.env.DB
        .prepare(`UPDATE messages SET content = ?, cut_off = 1, updated_at = ? WHERE id = ?`)
        .bind(serialized, t, plan.msgId).run()
    }
    last.entry.content = plan.spoken.trim() ? `${plan.spoken}\n\n${CUT_OFF_NOTE}` : CUT_OFF_NOTE
    // Cut off after Iris spoke: charged as today (unit 2 decides). Nothing
    // spoken counts as speculative: no charge.
    this.settleLiveDebit(last, !plan.empty)
    this.broadcastRaw({ type: 'live_reply_cut', id: plan.msgId, corrected, empty: plan.empty })
  }

  // ---- runTurn: LLM + TTS + tools pipeline ----

  private async runTurn(
    transcript: string,
    sttModel = 'scribe_v2_realtime',
    opts: {
      silent?: boolean
      msgCharacter?: string
      /** Skip the billing preflight and debit (used for the free welcome turn). */
      skipBilling?: boolean
      /**
       * Do not persist the user message to D1 (but do push it to in-memory
       * history so Claude has the right context).  Used for the hidden
       * synthetic [welcome] trigger so it never appears in displayed history.
       */
      noPersistUser?: boolean
      /**
       * iris-live-webrtc: speech is produced by ElevenLabs, not here. Spoken
       * text deltas go to this sink and the DO opens no TTS stream.
       */
      textSink?: (delta: string) => void
      /**
       * iris-live-webrtc: called before a tool run, when the text stream
       * goes quiet. Ends the sent text with a space (speechBreak) so
       * ElevenLabs speaks it now rather than holding it.
       */
      textPause?: () => void
      /**
       * iris-live-webrtc unit 1: aborted when ElevenLabs cancels the
       * request. Cancelled before the first text or tool run (speculative):
       * no bubble, no history rows, no debit. After: the reply is kept and
       * may later be cut to its spoken part (handleLiveWebrtcCorrection).
       */
      liveGuard?: LiveTurnGuard
    } = {},
  ): Promise<void> {
    // iris-gemini-live T1: while a Gemini call is open, typed lines and the
    // app's silent instructions (widget debriefs, help starts) go to Gemini.
    if (this.geminiLive?.open) {
      this.geminiLive.sendLine(transcript, !!opts.silent)
      return
    }
    const { env, userId, conversationId, targetLang } = this
    const turnId = newId()
    const guard = opts.liveGuard
    // Text-only mode: Iris's reply is shown, not spoken. Live-webrtc turns
    // (textSink) are spoken by ElevenLabs and never reach this branch.
    const autoSpeak = !this.textOnlyMode
    // Live-webrtc turns show the learner's words only once Iris answers,
    // so a speculative request that ElevenLabs cancels leaves no bubble.
    let transcriptShown = !!opts.silent || !guard
    const commitLiveTurn = (): void => {
      if (!guard || guard.aborted) return
      guard.commit()
      if (!transcriptShown) {
        transcriptShown = true
        this.broadcastRaw({ type: 'transcript', text: transcript })
      }
    }

    // Billing preflight — block the turn if user has insufficient credits.
    // Skipped for free turns (e.g., the tutorial welcome turn).
    if (!opts.skipBilling) {
      // iris-live-webrtc unit 2: an open call's unsettled minutes count
      // against the balance (worst case), so a call cannot outrun it.
      const preflight = guard
        ? await liveCallPreflight(env.DB, userId)
        : await preflightCheck(env.DB, userId)
      console.log(`[iris DO] preflight: turn_id=${turnId} ok=${preflight.ok} balance=${preflight.balance}${guard ? ` held=${(preflight as { held?: number }).held ?? 0}` : ''}`)
      if (!preflight.ok) {
        if (guard) {
          // Iris says why, then the page ends the call.
          opts.textSink?.(LIVE_OUT_OF_CREDITS_LINE)
          this.broadcastRaw({ type: 'live_webrtc_end', reason: 'billing_blocked', after_ms: LIVE_END_AFTER_MS })
        }
        this.broadcastRaw({ type: 'billing_blocked', balance: preflight.balance })
        this.broadcastRaw({ type: 'done' })
        return
      }
    }

    // (live-webrtc: deferred to commitLiveTurn)
    if (transcriptShown && !opts.silent) {
      this.broadcastRaw({ type: 'transcript', text: transcript })
    }
    const userEntry: Anthropic.MessageParam = { role: 'user', content: transcript }
    this.history.push(userEntry)
    let userMsgId: string | null = null
    if (!opts.noPersistUser) {
      userMsgId = await persistMessage(
        env.DB, conversationId, 'user', transcript,
        opts.msgCharacter ?? 'user',
      )
    }

    // Abandon any streaming rows left by a prior crashed turn before
    // opening a new one. loadHistory abandons rows > 5 min old; this
    // catches rows < 5 min old (e.g. a turn that crashed during TTS).
    await env.DB
      .prepare(`UPDATE messages SET status = 'abandoned', updated_at = ?
                WHERE conversation_id = ? AND status = 'streaming'`)
      .bind(nowSec(), conversationId)
      .run()
      .catch(() => {})

    // Open a streaming assistant row; heartbeat keeps updated_at fresh.
    let currentAssistantMsgId = newId()
    {
      const t = nowSec()
      await env.DB
        .prepare(
          `INSERT INTO messages
             (id, conversation_id, role, content, character, status, created_at, updated_at)
           VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`,
        )
        .bind(currentAssistantMsgId, conversationId, this.activeCharacterId, t, t)
        .run()
    }
    let heartbeatTimer: ReturnType<typeof setInterval> | null = setInterval(() => {
      env.DB
        .prepare(`UPDATE messages SET updated_at = ? WHERE id = ? AND status = 'streaming'`)
        .bind(nowSec(), currentAssistantMsgId)
        .run().catch(() => {})
    }, 30_000)
    const stopHeartbeat = () => {
      if (heartbeatTimer !== null) { clearInterval(heartbeatTimer); heartbeatTimer = null }
    }

    recordUserResponse(conversationId)
    const turnStartMs    = Date.now()
    console.log(`[iris DO] turn_start: turn_id=${turnId} user_id=${userId} build_id=${this.buildId} source=${sttModel} conversation_id=${conversationId}`)
    let turnInputTokens  = 0
    let turnOutputTokens = 0
    let turnCacheRead    = 0
    let turnCacheWrite   = 0

    if (characterUsesTimer(this.activeCharacterId)) {
      this.broadcastRaw({ type: 'timer_stop' })
    }

    const vocab = targetLang
      ? await pickVocab(env.DB, userId, targetLang.code, 5)
      : []

    // §3: Load user facts for injection (recency + FTS, N≤10).
    // Skip when memories_enabled = 0 — no facts loaded, no extraction fires.
    const memoriesEnabled = await getMemoriesEnabled(env.DB, userId)
    const selectedFacts = memoriesEnabled
      ? await loadUserFacts(env.DB, userId, transcript)
      : []
    this.lastSelectedFacts = selectedFacts
    const factsBlock = buildFactsBlock(selectedFacts)

    // §4.2: Chunked-trim — when history accumulates 30 messages, drop oldest 10.
    // Keeps the system block prefix stable across ~10 turns for prompt caching.
    if (this.history.length > 30) {
      this.history = this.history.slice(-20)
    }

    // Build enabledFeatures from featureFlags for every FEATURE_GATED_TOOLS entry.
    // This is correct by construction: featureFlags was populated from the same
    // FEATURE_GATED_TOOLS map, so every gated tool's feature is present.
    const enabledFeatures = new Set<string>(
      Object.values(FEATURE_GATED_TOOLS).filter((f) => this.featureFlags.get(f)),
    )
    const tools = getTools(targetLang, enabledFeatures)
    let fullAssistantText = ''
    const turnWidgetBlocks: WidgetContentBlock[] = []

    let contentBlocks: ContentBlock[] = []
    let contentBlockText = ''
    let voiceSegmentText = ''
    const voiceSegments: { text: string; voiceId: string }[] = []

    // ---- Streaming TTS state ----
    let streamingTTSHandle: StreamingTTSHandle | null = null
    let streamingTTSBuffer = ''
    let streamingTTSOpenPromise: Promise<StreamingTTSHandle | null> | null = null
    let streamingTTSFailed = false
    const ttsStartedAt = Date.now()
    const broadcastWS = this.makeBroadcastWS()

    const openSTTS = (voiceId: string): void => {
      if (streamingTTSFailed || streamingTTSHandle || streamingTTSOpenPromise) return
      console.log(`[iris DO] tts_start: turn_id=${turnId} voice_id=${voiceId} streaming=true`)
      streamingTTSOpenPromise = openStreamingTTS(broadcastWS, voiceId, env, 'eleven_v4_turbo', this.userTtsSpeed)
        .then((handle) => {
          streamingTTSHandle = handle
          if (streamingTTSBuffer) { handle.sendText(streamingTTSBuffer); streamingTTSBuffer = '' }
          return handle
        })
        .catch((err) => {
          console.warn('[iris DO] streaming TTS unavailable:', err?.message ?? err)
          streamingTTSFailed = true
          streamingTTSBuffer = ''
          return null
        })
    }

    const FLUSH_TIMEOUT_MS = 15_000
    const flushSTTS = async (): Promise<void> => {
      const withTimeout = (p: Promise<void>): Promise<void> =>
        Promise.race([p, new Promise<void>((_, rej) =>
          setTimeout(() => rej(new Error('flushSTTS timeout')), FLUSH_TIMEOUT_MS),
        )])
      try {
        if (streamingTTSOpenPromise) {
          const h = await streamingTTSOpenPromise
          streamingTTSOpenPromise = null
          if (h) await withTimeout(h.finish())
          streamingTTSHandle = null
        } else if (streamingTTSHandle) {
          const h = streamingTTSHandle
          streamingTTSHandle = null
          await withTimeout(h.finish())
        }
      } catch (err) {
        console.warn('[iris DO] flushSTTS:', err instanceof Error ? err.message : err)
        streamingTTSHandle?.abort(); streamingTTSHandle = null; streamingTTSOpenPromise = null
      }
    }

    const flushTextBlock = () => {
      if (contentBlockText.trim()) {
        // Deduplicate before storing to D1 — prevents "X\n\nX" cascade
        // where a repeated LLM output is stored and fed back, amplifying.
        const deduped = deduplicateRepeatedText(contentBlockText)
        contentBlocks.push({ type: 'text', text: deduped })
        contentBlockText = ''
      }
    }

    // Build a tool_badge content block from a tool result, or null for internal tools.
    const makeBadge = makeToolBadge

    const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

    // ---- Claude tool loop ----
    let liveAborted = false
    let liveToolsRan = false
    let liveReply: LiveLastReply | null = null
    for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
      if (guard?.aborted) { liveAborted = true; break }
      let iterText = ''
      let iterHasBadge = false  // set when any tool this iteration produces a visible badge
      const emojiStrip = new EmojiStripBuffer()
      // §4.3: Build system prompt with facts + tutorial blocks injected.
      // Both are computed once per turn above the loop — stable per turn.
      // tutorialBlock is '' when tutorialComplete = 1 (most users).
      // For users who declined the quest and haven't been re-offered it,
      // buildReofferBlock() returns a one-time injection instead.
      const tutorialBlock = this.tutorialComplete === 0
        ? buildTutorialBlock(this.targetLang, this.tutorialMemory)
        : buildReofferBlock(this.targetLang, this.tutorialMemory)
      const sysprompt = await buildSystemPromptAsync(
        targetLang, vocab, this.activeCharacter, env.DB, userId,
        this.activeCharacterId, this.activeQuest || undefined, this.currentRegion,
        factsBlock, tutorialBlock,
        this.featureFlags.get('iris-character-scenes') ?? false,
        this.featureFlags.get('iris-grammar-lessons') ?? false,
      )
      // §4.3: Annotate system block with cache_control so the prefix is cached.
      // This is only effective when the system block text is stable across turns,
      // which the chunked-trim scheme above ensures for ~10 turns between trims.
      // Type cast needed because @anthropic-ai/sdk types may not expose cache_control
      // at the top-level system block level in all SDK versions.
      const systemBlock = [
        {
          type: 'text' as const,
          text: sysprompt,
          cache_control: { type: 'ephemeral' as const },
        },
      ]
      // §4.5: Tool-result view trimming — trim large acknowledged tool_results.
      const trimmedMessages = trimToolResultsForContext(
        sanitizeToolMessages(this.history),
      )
      console.log(`[iris DO] anthropic_start: turn_id=${turnId} model=${MODEL} iter=${iter}`)
      const stream = anthropic.messages.stream({
        model: MODEL,
        max_tokens: 1024,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        system: systemBlock as any,
        messages: trimmedMessages,
        ...(tools.length > 0 ? { tools } : {}),
      }, guard ? { signal: guard.signal } : undefined)
      stream.on('error', (err) => { if (!guard?.aborted) console.error('[iris DO] stream error:', err) })
      stream.on('text', (rawDelta) => {
        if (guard?.aborted) return
        // Strip emoji first (streaming-safe), then inline markdown (* and **).
        const emojiStripped = emojiStrip.push(rawDelta)
        if (!emojiStripped) return  // entire delta held as partial sequence tail
        const stripped = stripInlineMarkdown(emojiStripped)
        if (stripped.trim()) commitLiveTurn()
        iterText += stripped; fullAssistantText += stripped; contentBlockText += stripped; voiceSegmentText += stripped
        if (stripped) this.broadcastRaw({ type: 'response_text', delta: stripped })
        if (opts.textSink) {
          if (stripped && !stripped.trimStart().startsWith('[') && !stripped.trimStart().startsWith('{')) opts.textSink(stripped)
        } else if (autoSpeak && stripped && !streamingTTSFailed && !stripped.trimStart().startsWith('[') && !stripped.trimStart().startsWith('{')) {
          if (streamingTTSHandle) { streamingTTSHandle.sendText(stripped) }
          else { streamingTTSBuffer += stripped; openSTTS(opts.msgCharacter === '__widget_finish__' ? DEFAULT_VOICE_ID : this.activeVoiceId) }
        }
      })

      let finalMsg: Anthropic.Message
      try {
        finalMsg = await stream.finalMessage()
      } catch (err) {
        if (!guard?.aborted) throw err
        // ElevenLabs cancelled mid-reply. Count what Claude already used so
        // a cut-off reply is billed as before (billing changes are unit 2).
        liveAborted = true
        const snap = stream.currentMessage
        turnInputTokens  += snap?.usage?.input_tokens ?? 0
        turnOutputTokens += Math.ceil(iterText.length / 4)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const su = snap?.usage as any
        turnCacheRead  += su?.cache_read_input_tokens    ?? 0
        turnCacheWrite += su?.cache_creation_input_tokens ?? 0
        console.log(`[iris DO] live_webrtc_claude_aborted: turn_id=${turnId} iter=${iter} committed=${guard.committed} text_len=${iterText.length}`)
        break
      }
      // Flush any held partial sequence from the streaming buffer.
      {
        const tail = emojiStrip.flush()
        if (tail) {
          if (tail.trim()) commitLiveTurn()
          iterText += tail; fullAssistantText += tail; contentBlockText += tail; voiceSegmentText += tail
          this.broadcastRaw({ type: 'response_text', delta: tail })
          opts.textSink?.(tail)
        }
      }
      turnInputTokens  += finalMsg.usage?.input_tokens  ?? 0
      turnOutputTokens += finalMsg.usage?.output_tokens ?? 0
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const u = finalMsg.usage as any
      turnCacheRead  += u?.cache_read_input_tokens    ?? 0
      turnCacheWrite += u?.cache_creation_input_tokens ?? 0
      console.log(`[iris DO] anthropic_done: turn_id=${turnId} in=${finalMsg.usage?.input_tokens ?? 0} out=${finalMsg.usage?.output_tokens ?? 0} stop=${finalMsg.stop_reason} iter=${iter}`)
      const textBlocks = stripEmoji(finalMsg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join(''))
      if (textBlocks && !iterText) {
        commitLiveTurn()
        fullAssistantText += textBlocks; contentBlockText += textBlocks; voiceSegmentText += textBlocks
        opts.textSink?.(textBlocks)
      }

      const toolUseBlocks = finalMsg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')
      if (finalMsg.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) break
      // live-webrtc: never start tools for a cancelled request; running a
      // tool commits the turn (its side effects are visible).
      if (guard?.aborted) { liveAborted = true; break }
      commitLiveTurn()
      liveToolsRan = !!guard
      // live-webrtc: the stream goes quiet while tools run. End what was
      // sent with a space so ElevenLabs speaks it now (e.g. a character's
      // last quest line before the quest-end switch) instead of holding it
      // until the next iteration's text arrives.
      opts.textPause?.()

      flushTextBlock()
      for (const sb of toolUseBlocks) {
        if (isActivityTool(sb.name))
          this.broadcastRaw({ type: 'tool_start', label: activityLabel(sb.name), icon: activityIcon(sb.name) })
      }
      // Do NOT flush TTS here. Letting TTS run in parallel with tool execution
      // allows sentence-1 audio to start streaming before the tool call and
      // segment-2 text complete. The same handle stays open; subsequent
      // sendText() calls for segment 2 chain onto the same _flushChain.
      // The post-loop flushSTTS() handles the final drain.

      this.history.push({ role: 'assistant', content: finalMsg.content })
      await persistMessage(env.DB, conversationId, 'assistant',
        JSON.stringify(finalMsg.content) as unknown as ContentBlock[], '__tool_use__')

      // Save character ID before the char-switch handler so we can tell
      // whether a NEW bubble was opened (different char) or the same one
      // continued (same char, only voice/quest changed).
      const prevCharacterId = this.activeCharacterId

      // Intercept character_state events emitted by tools so local state
      // updates immediately without a stale D1 re-read.
      let interceptedCharSwitch: { characterId: string; voiceId: string; questId: string | null; region: string } | null = null
      const interceptSend = (payload: Record<string, unknown>) => {
        if (payload.type === 'character_state') {
          interceptedCharSwitch = {
            characterId: (payload.character_id as string) || this.activeCharacterId,
            voiceId:     (payload.voice_id as string)     || this.activeVoiceId,
            questId:     (payload.quest_id as string | null) ?? null,
            region:      (payload.region as string)       || this.currentRegion,
          }
        }
        // lesson-card: capture as a content block so it persists in D1,
        // then fall through to broadcast it to live clients.
        if (payload.type === 'lesson-card') {
          contentBlocks.push({
            type: 'lesson-card',
            topic_slug:     payload.topic_slug     as string,
            title_en:       payload.title_en       as string,
            explanation_en: payload.explanation_en as string,
            examples:       payload.examples       as Array<{ de: string; en: string }>,
          } satisfies LessonCardContentBlock)
        }
        // pronunciation_check_start: set DO routing state; do NOT forward to clients.
        if (payload.type === 'pronunciation_check_start') {
          if (typeof payload.widget_id === 'string' && typeof payload.reference_text === 'string') {
            this.pronunciationCheckWidgetId = payload.widget_id as string
            this.pronunciationCheckSessionId = payload.widget_id as string
            this.pronunciationCheckReferenceText = payload.reference_text as string
            this.pronunciationCheckAttemptIndex = 0
          }
          return
        }
        if (this.activityCancelPending && payload.type === 'widget') return
        this.broadcastRaw(payload)
      }

      const toolResults: Anthropic.ToolResultBlockParam[] = []
      let activityCancelled = false
      for (const block of toolUseBlocks) {
        const result = await executeToolCall(
          block.name, block.input as Record<string, unknown>,
          { env, userId, email: this.userEmail || undefined,
            server: {} as unknown as WebSocket, send: interceptSend,
            targetLang, turnWidgetBlocks, conversationId, currentAssistantMsgId,
            conversationHistory: this.history, ttsSpeed: this.userTtsSpeed },
        )
        if (this.activityCancelPending && isActivityTool(block.name)) {
          this.activityCancelPending = false; activityCancelled = true
          const cb: ToolBadgeContentBlock = { type: 'tool_badge', label: activityLabel(block.name) + ' · cancelled', status: 'cancelled', icon: activityIcon(block.name) }
          this.broadcastRaw({ type: 'tool_badge', label: cb.label, status: cb.status, icon: cb.icon })
          contentBlocks.push(cb); continue
        }
        // ---- Tutorial state sync ----
        // Sync local DO state from tutorial tool results so the system prompt
        // reflects the new state on the very next iteration (no D1 re-read).
        if (block.name === 'update_tutorial_memory') {
          try {
            const r = JSON.parse(result) as { tutorial_memory?: string }
            if (typeof r.tutorial_memory === 'string') this.tutorialMemory = r.tutorial_memory
          } catch { /* ignore parse error */ }
        } else if (block.name === 'complete_tutorial') {
          try {
            const r = JSON.parse(result) as { tutorial_complete?: boolean }
            if (r.tutorial_complete) this.tutorialComplete = 1
          } catch { /* ignore parse error */ }
        }

        const badge = makeBadge(block.name, block.input as Record<string, unknown>, result)
        if (badge) {
          this.broadcastRaw({ type: 'tool_badge', label: badge.label, status: badge.status, icon: badge.icon,
            ...(badge.error_detail  !== undefined && { error_detail:  badge.error_detail  }),
            ...(badge.error_heading !== undefined && { error_heading: badge.error_heading }),
            ...(badge.tool_name     !== undefined && { tool_name:     badge.tool_name     }),
            ...(badge.tool_input    !== undefined && { tool_input:    badge.tool_input    }),
          })
          contentBlocks.push(badge)
          iterHasBadge = true  // badge provides visual separation; separator not needed
          if (badge.status === 'error' && isActivityTool(block.name)) this.lastFailedActivityTool = block.name
        }
        toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: result })
      }

      if (activityCancelled) break

      this.history.push({ role: 'user', content: toolResults })
      await persistMessage(env.DB, conversationId, 'user',
        JSON.stringify(toolResults) as unknown as ContentBlock[], '__tool_result__')

      // ---- Character switch (or D1 state refresh) ----
      if (interceptedCharSwitch) {
        const { characterId, voiceId, questId, region } = interceptedCharSwitch

        // C14: Capture quest completion info BEFORE state update.
        // Quest completed when activeQuest transitions from non-null to null.
        const questJustCompleted = !questId && !!this.activeQuest
        const completedQuestCharName = questJustCompleted ? this.activeCharacter.name : null

        // Persist outgoing speaker's accumulated content blocks before the switch.
        if (contentBlocks.length > 0) {
          const hasSpecial = contentBlocks.some((b) => b.type !== 'text')
          const spkrText = contentBlocks
            .filter((b): b is import('../../shared/types/widgets').TextContentBlock => b.type === 'text')
            .map((b) => b.text).join('')
          if (spkrText.trim() || hasSpecial) {
            const spkrContent: ContentBlock[] | string = hasSpecial ? contentBlocks : spkrText
            if (characterId !== this.activeCharacterId) {
              await completeMessage(env.DB, conversationId, currentAssistantMsgId, spkrContent)
              this.broadcastRaw({ type: 'bubble_message_id', id: currentAssistantMsgId })
              currentAssistantMsgId = newId()
              const t2 = nowSec()
              await env.DB
                .prepare(
                  `INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
                   VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`,
                )
                .bind(currentAssistantMsgId, conversationId, characterId, t2, t2).run()
            } else {
              await appendMessageContent(env.DB, currentAssistantMsgId, spkrContent)
            }
          }
          contentBlocks = []
        }
        // Push current voice segment with outgoing speaker's voice.
        if (voiceSegmentText.trim()) voiceSegments.push({ text: voiceSegmentText, voiceId: this.activeVoiceId })
        voiceSegmentText = ''
        // Flush streaming TTS audio for outgoing speaker.
        await flushSTTS()
        if (!streamingTTSFailed) this.broadcastRaw({ type: 'bubble_audio_flush' })
        streamingTTSFailed = false; streamingTTSOpenPromise = null
        // Update quest state.
        if (questId && questId !== this.activeQuest) resetStrikes(conversationId)
        if (!questId && this.activeQuest) { clearConversationState(conversationId); getOrCreateConversationState(conversationId, characterId, undefined) }
        // Update character state.
        if (characterId !== this.activeCharacterId) {
          this.activeCharacter = getCharacter(characterId) || getCharacter('iris')!
          this.activeCharacterId = characterId; this.activeVoiceId = voiceId
        } else if (voiceId !== this.activeVoiceId) { this.activeVoiceId = voiceId }
        this.activeQuest = questId; this.currentRegion = region

        // C14: Broadcast quest_completion notice after state is updated.
        if (questJustCompleted && completedQuestCharName) {
          this.broadcastRaw({ type: 'quest_completion', quest_name: completedQuestCharName })
        }
      } else {
        // No character_state event: re-read D1 for region/quest updates that
        // tools may have committed without sending a character_state event.
        const refreshed = await env.DB
          .prepare('SELECT active_character, active_quest, current_region, active_voice_id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
          .bind(userId)
          .first<{ active_character: string | null; active_quest: string | null; current_region: string | null; active_voice_id: string | null }>()
        if (refreshed) {
          const nextCid = refreshed.active_character || 'iris'
          const nextQ   = refreshed.active_quest
          const nextR   = refreshed.current_region || this.currentRegion
          if (nextQ && nextQ !== this.activeQuest) resetStrikes(conversationId)
          if (!nextQ && this.activeQuest) { clearConversationState(conversationId); getOrCreateConversationState(conversationId, nextCid, undefined) }
          if (nextCid !== this.activeCharacterId) {
            this.activeCharacter = getCharacter(nextCid) || getCharacter('iris')!
            this.activeCharacterId = nextCid
            this.activeVoiceId = refreshed.active_voice_id || this.activeCharacter.voice_id
          } else if (refreshed.active_voice_id && refreshed.active_voice_id !== this.activeVoiceId) {
            this.activeVoiceId = refreshed.active_voice_id
          }
          this.activeQuest = nextQ; this.currentRegion = nextR
        }
      }

      // ---- Paragraph separator between iterations ----
      // When a tool call separates two text segments, the client's appendDelta
      // will concatenate the segments directly, producing "...first.Let's start
      // with..." or "...practice them.Great! Let's do some flashcards". Inject
      // '\n\n' so each iteration's text begins on its own paragraph.
      //
      // Skip when a DIFFERENT-character switch opens a new bubble (the
      // new-bubble path already provides visual separation). A SAME-character
      // switch (voice or quest change only) stays in the same bubble and needs
      // the '\'\\n\\n\'' separator so text from the previous iteration doesn't
      // glue onto the next, e.g. "start.Super!".
      //
      // No longer skip when a badge was produced: the badge is a separate
      // block-level element; the '\n\n' goes into the text stream and
      // creates a visual paragraph break before the next text segment.
      const charSwitchOpenedNewBubble =
        interceptedCharSwitch != null &&
        interceptedCharSwitch.characterId !== prevCharacterId
      if (!charSwitchOpenedNewBubble && iterText.trim()) {
        const sep = '\n\n'
        fullAssistantText += sep
        contentBlockText += sep
        voiceSegmentText += sep
        this.broadcastRaw({ type: 'response_text', delta: sep })
        // live-webrtc: the space before the tool run (textPause) already
        // separates the two iterations for ElevenLabs; adds one only if not.
        opts.textPause?.()
      }
    } // end tool loop

    // ---- Post-loop: flush text, finalize history & D1 ----

    // iris-live-webrtc unit 1: ElevenLabs cancelled before Iris produced
    // anything (speculative request). Leave no bubble, no history rows, no
    // debit: undo the user row and the streaming reply row.
    if (guard?.speculative) {
      stopHeartbeat()
      await dropSpeculativeTurn(env.DB, { userMsgId, assistantMsgId: currentAssistantMsgId })
        .catch((err) => console.warn('[iris DO] speculative drop failed:', err))
      this.history = this.history.filter((e) => e !== userEntry)
      console.log(`[iris DO] live_webrtc_speculative_dropped: turn_id=${turnId} stage=llm aborted=${liveAborted} elapsed_ms=${Date.now() - turnStartMs}`)
      return
    }

    flushTextBlock()
    if (voiceSegmentText.trim()) {
      voiceSegments.push({
        text: voiceSegmentText,
        voiceId: opts.msgCharacter === '__widget_finish__' ? DEFAULT_VOICE_ID : this.activeVoiceId,
      })
    }
    stopHeartbeat()
    console.log(`[iris DO] turn_done: turn_id=${turnId} user_id=${userId} build_id=${this.buildId} text_len=${fullAssistantText.length} tts_started_ms=${Date.now() - ttsStartedAt} elapsed_ms=${Date.now() - turnStartMs}`)

    if (fullAssistantText.trim() || turnWidgetBlocks.length > 0) {
      const assistantEntry: Anthropic.MessageParam = {
        role: 'assistant',
        content: deduplicateRepeatedText(fullAssistantText) || '(widget interaction)',
      }
      this.history.push(assistantEntry)
      const persistBlocks: ContentBlock[] = [...contentBlocks, ...turnWidgetBlocks]
      if (persistBlocks.length > 0) {
        const hasSpecialBlocks = persistBlocks.some((b) => b.type !== 'text')
        // Join text blocks with '\n\n' so a silent-tool separator between
        // iterations is preserved in D1. Single-block messages are unaffected
        // (single-element join adds no separator). The join must match the
        // separator broadcast in the per-iteration separator injection above.
        const finalText = persistBlocks
          .filter((b): b is import('../../shared/types/widgets').TextContentBlock => b.type === 'text')
          .map((b) => b.text).join('\n\n')
        if (finalText.trim() || hasSpecialBlocks) {
          const finalContent: ContentBlock[] | string = hasSpecialBlocks ? persistBlocks : finalText
          await completeMessage(env.DB, conversationId, currentAssistantMsgId, finalContent)
          this.broadcastRaw({ type: 'bubble_message_id', id: currentAssistantMsgId })
          // live-webrtc: keep the reply so a barge-in correction can cut it.
          if (guard) {
            liveReply = {
              msgId: currentAssistantMsgId, content: finalContent, entry: assistantEntry,
              userEntry, userMsgId, userText: transcript, sentText: guard.sent, session: guard.session,
              toolsRan: liveToolsRan, debit: null, backstop: null,
            }
            this.liveWebrtcLastReply = liveReply
          }
        } else {
          await abandonMessage(env.DB, currentAssistantMsgId)
        }
      } else {
        await abandonMessage(env.DB, currentAssistantMsgId)
      }
    } else {
      await abandonMessage(env.DB, currentAssistantMsgId)
    }

    // ---- TTS path ----
    if (!autoSpeak) {
      // Text-only mode: no auto-spoken reply (the play button replays on demand).
    } else if (!streamingTTSFailed) {
      try {
        await flushSTTS()
      } catch (ttsErr) {
        console.error('[iris DO] streaming TTS flush failed:', ttsErr)
        const kind = ttsErr instanceof IrisProviderError ? ttsErr.kind : 'temporary'
        this.broadcastRaw({ type: 'error', message: friendlyMessage(kind, 'tts') })
      }
    } else if (voiceSegments.length > 0) {
      for (let i = 0; i < voiceSegments.length; i++) {
        const seg = voiceSegments[i]
        if (!seg.text.trim()) continue
        if (seg.text.trimStart().startsWith('[') || seg.text.trimStart().startsWith('{')) continue
        try {
          await streamTTSBatch(seg.text, broadcastWS, env, seg.voiceId, this.userTtsSpeed)
        } catch (ttsErr) {
          console.error('[iris DO] TTS batch failed:', ttsErr)
          const kind = ttsErr instanceof IrisProviderError ? ttsErr.kind : 'temporary'
          this.broadcastRaw({ type: 'error', message: friendlyMessage(kind, 'tts') })
        }
        if (i < voiceSegments.length - 1) this.broadcastRaw({ type: 'bubble_audio_flush' })
      }
    }

    // ---- Billing ----
    // Free turns (e.g., the tutorial welcome turn) skip the debit entirely;
    // speculative live-webrtc turns returned above (shouldDebitTurn).
    if (shouldDebitTurn({ skipBilling: opts.skipBilling, guard })) {
      const typed          = sttModel === TEXT_INPUT_SOURCE
      const sttSecondsEst  = typed ? 0 : (transcript.trim().split(/\s+/).length / 150) * 60
      const irisSpeechSec  = autoSpeak ? fullAssistantText.length / 15.0 : 0  // ~15 chars/sec TTS estimate
      const turnWallSec    = (Date.now() - turnStartMs) / 1000

      if (turnCacheRead > 0 || turnCacheWrite > 0) {
        console.info(
          `[iris DO] cache tokens: read=${turnCacheRead} write=${turnCacheWrite} ` +
          `input=${turnInputTokens} output=${turnOutputTokens}`,
        )
      }

      // Live-webrtc replies are Claude-only: ElevenLabs' call minutes
      // cover listening and speaking (unit 2). Other paths unchanged.
      const audio = turnAudioUsage(sttModel, autoSpeak ? fullAssistantText.length : 0, sttSecondsEst)
      const runDebit = (): void => {
        debitTurn(env.DB, userId, conversationId, targetLang?.code, {
          claudeModel:              MODEL,
          claudeInputTokens:        turnInputTokens,
          claudeOutputTokens:       turnOutputTokens,
          cacheReadInputTokens:     turnCacheRead,
          cacheCreationInputTokens: turnCacheWrite,
          ttsChars:                 audio.ttsChars,
          ttsModel:                 'eleven_v4_turbo',
          sttSeconds:               audio.sttSeconds,
          sttModel,
          userSpeechSeconds:        sttSecondsEst,
          irisSpeechSeconds:        irisSpeechSec,
          turnWallSeconds:          turnWallSec,
          treatment:                'T1',
        })
          .then(async (credits) => {
            if (guard) {
              await recordLiveReply(env.DB, guard.session, credits).catch((err) =>
                console.warn('[iris DO] live reply count failed:', err),
              )
            }
            return getBalance(env.DB, userId)
          })
          .then((newBalance) => {
            // Notify the client so the credit notice updates without a reload.
            this.broadcastRaw({ type: 'balance_update', balance: newBalance })
          })
          .catch((err) => console.warn('[iris DO] billing debit failed:', err))
        // §4.6: Auto comp top-up — mirrors the C/T0 path in worker/index.ts.
        // Fire-and-forget; a failure here is not fatal to the turn.
        maybeGrantCompTopUp(env.DB, userId).catch((err) =>
          console.warn('[iris DO] auto comp topup failed:', err),
        )
      }
      if (guard && liveReply) {
        // iris-live-webrtc: charge once the reply is known to be heard
        // (reconcileLiveReply / applyLiveCut); a reply ElevenLabs threw
        // away is never charged. Backstop: no next request (call ended).
        const reply = liveReply
        reply.debit = runDebit
        reply.backstop = setTimeout(() => {
          console.log(`[iris DO] live_webrtc_debit_backstop: msg_id=${reply.msgId}`)
          this.settleLiveDebit(reply, true)
        }, 120_000)
      } else {
        runDebit()
      }
    }

    if (characterUsesTimer(this.activeCharacterId)) this.broadcastRaw({ type: 'timer_start' })

    if (vocab.length > 0) {
      await markVocabSeen(env.DB, userId, vocab).catch((err) =>
        console.warn('[iris DO] markVocabSeen failed:', err),
      )
    }

    // C11: Post-turn romanization sidecar.
    // If the user has 'romanized' or 'both' script mode for a romanization language,
    // generate a Latin-script transliteration of the assistant's text and send it
    // to the client so it can display it as a second line under the native text.
    if (
      fullAssistantText.trim() &&
      this.targetLang &&
      (this.scriptMode === 'romanized' || this.scriptMode === 'both')
    ) {
      const langMeta = findLanguage(this.targetLang.code)
      if (langMeta?.romanization) {
        try {
          const romanSystem = langMeta.romanization.system
          const romanResp = await anthropic.messages.create({
            model: 'claude-haiku-4-5',
            max_tokens: 2048,
            system: `Romanize the following ${this.targetLang.english} text into Latin script using ${romanSystem}. Output only the romanized text. No explanations, no native script, no extra formatting.`,
            messages: [{ role: 'user', content: fullAssistantText.trim() }],
          })
          const romanText = romanResp.content
            .filter((b): b is Anthropic.TextBlock => b.type === 'text')
            .map((b) => b.text).join('').trim()
          if (romanText) {
            this.broadcastRaw({ type: 'romanization', text: romanText })
          }
        } catch (err) {
          console.warn('[iris DO] romanization sidecar failed:', err)
        }
      }
    }

    // ---- §3.3 + §2.1: Post-turn fact usage tracking + Haiku extraction ----
    // Both gated on memoriesEnabled — skip entirely when memories are off.
    if (memoriesEnabled && fullAssistantText.trim()) {
      const nowIso = new Date().toISOString()
      // Update usage counters for injected facts that the assistant referenced.
      if (this.lastSelectedFacts.length > 0) {
        this.state.waitUntil(
          updateFactUsage(
            env.DB, userId, this.lastSelectedFacts, fullAssistantText, nowIso,
          ).catch((err) => console.warn('[iris DO] updateFactUsage failed:', err)),
        )
      }

      // Every 2nd completed turn: run Haiku extraction to add/update facts.
      this.turnCounter++
      if (this.turnCounter % 2 === 0) {
        const anthropicForExtraction = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
        this.state.waitUntil(
          runFactExtraction(
            env.DB, userId, fullAssistantText, anthropicForExtraction, nowIso,
          ).catch((err) => console.warn('[iris DO] runFactExtraction failed:', err)),
        )
      }
    }

    this.broadcastRaw({ type: 'done' })
  }

  // ---- Pronunciation Assessment helpers ----

  /** Detect audio content type from magic bytes for Azure REST API. */
  private detectAudioContentType(buf: Uint8Array): string {
    if (buf.length < 4) return 'audio/webm;codecs=opus'
    // WebM: EBML magic 0x1A 0x45 0xDF 0xA3
    if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) {
      return 'audio/webm;codecs=opus'
    }
    // OGG: OggS
    if (buf[0] === 0x4F && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
      return 'audio/ogg;codecs=opus'
    }
    // WAV/RIFF
    if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
      return 'audio/wav;codecs=audio/pcm;samplerate=16000'
    }
    // MP4: ftyp at offset 4
    if (buf.length > 8 &&
        buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
      return 'audio/mp4'
    }
    return 'audio/webm;codecs=opus'
  }

  /** Call Azure Speech Pronunciation Assessment and return scored units. */
  private async scoreWithAzure(
    audio: Uint8Array,
    referenceText: string,
  ): Promise<{ units: PronunciationUnit[]; overallScore: number }> {
    const key = this.env.AZURE_SPEECH_KEY
    const region = this.env.AZURE_SPEECH_REGION
    if (!key || !region) {
      throw new Error('Azure speech credentials not configured (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION)')
    }

    const isSingleWord = !referenceText.includes(' ')
    const paConfig = {
      ReferenceText: referenceText,
      GradingSystem: 'HundredMark',
      Granularity: isSingleWord ? 'Phoneme' : 'Word',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
    }
    const paBase64 = btoa(JSON.stringify(paConfig))
    const contentType = this.detectAudioContentType(audio)

    const url =
      `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/` +
      `cognitiveservices/v1?language=de-DE&format=detailed`

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': contentType,
        'Pronunciation-Assessment': paBase64,
      },
      body: audio,
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`Azure PA ${response.status}: ${errText.slice(0, 200)}`)
    }

    interface AzureWordResult {
      Word: string
      PronunciationAssessment: {
        AccuracyScore: number
        ErrorType: 'None' | 'Mispronunciation' | 'Omission' | 'Insertion'
      }
      Syllables?: Array<{
        Syllable: string
        PronunciationAssessment: { AccuracyScore: number }
      }>
    }
    interface AzureResponse {
      RecognitionStatus: string
      NBest?: Array<{
        PronunciationAssessment?: { AccuracyScore: number; PronScore: number }
        Words?: AzureWordResult[]
      }>
    }

    const data: AzureResponse = await response.json()
    const best = data.NBest?.[0]

    if (!best?.Words?.length) {
      // No recognition → all units failed
      const words = referenceText.trim().split(/\s+/)
      return {
        units: words.map((w) => ({
          grapheme: w, score: 0, errorType: 'Omission' as const,
        })),
        overallScore: 0,
      }
    }

    const overallScore = best.PronunciationAssessment?.PronScore ?? 0

    let units: PronunciationUnit[]
    if (isSingleWord && best.Words[0]?.Syllables?.length) {
      // Single word with syllable data
      units = best.Words[0].Syllables.map((syl) => ({
        grapheme: syl.Syllable,
        score: syl.PronunciationAssessment.AccuracyScore,
        errorType: 'None' as const,
      }))
    } else {
      // Phrase or no syllable data: word-level
      units = best.Words.map((w) => ({
        grapheme: w.Word,
        score: w.PronunciationAssessment.AccuracyScore,
        errorType: w.PronunciationAssessment.ErrorType,
      }))
    }

    return { units, overallScore }
  }

  /** Generate a short in-card Iris reply for the attempt. */
  private async generateIrisReply(
    units: PronunciationUnit[],
    overallScore: number,
    referenceText: string,
    attemptIndex: number,
  ): Promise<string> {
    const missed = units.filter((u) => u.score < 60 || u.errorType !== 'None')
    const almost = units.filter((u) => u.score >= 60 && u.score < 80 && u.errorType === 'None')
    const allGood = missed.length === 0 && almost.length === 0
    const charName = this.activeCharacter.name

    let prompt: string
    if (allGood) {
      prompt =
        `The student scored ${overallScore.toFixed(0)}/100 on "${referenceText}" — excellent, all units ≥ 80. ` +
        `Give ONE brief warm German-teacher response (1 sentence). Stay in character as ${charName}. ` +
        `Plain text, no formatting, no stars.`
    } else {
      const missedList = missed.map((u) => u.grapheme).join(', ')
      const almostList = almost.map((u) => `${u.grapheme} (${u.score.toFixed(0)})`).join(', ')
      const details = [
        missedList ? `needs work: ${missedList}` : '',
        almostList ? `almost: ${almostList}` : '',
      ].filter(Boolean).join('; ')
      prompt =
        `The student scored ${overallScore.toFixed(0)}/100 on "${referenceText}" (attempt ${attemptIndex + 1}). ` +
        `${details}. Give ONE brief encouraging German-teacher response (1 sentence). ` +
        `Stay in character as ${charName}. Mention the specific sounds to focus on. ` +
        `Plain text, no formatting, no stars.`
    }

    try {
      const resp = await this.anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 128,
        messages: [{ role: 'user', content: prompt }],
      })
      const text = resp.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim()
      return text || (allGood ? 'Perfekt! Deine Aussprache klingt sehr natürlich.' : 'Gut gemacht! Versuch es noch einmal.')
    } catch {
      return allGood ? 'Sehr gut!' : 'Versuch es noch einmal!'
    }
  }

  /** Handle a PTT audio blob when in pronunciation-check mode. */
  private async handlePronunciationAttempt(audio: Uint8Array): Promise<void> {
    const widgetId = this.pronunciationCheckWidgetId
    const sessionId = this.pronunciationCheckSessionId
    const referenceText = this.pronunciationCheckReferenceText
    const attemptIndex = this.pronunciationCheckAttemptIndex

    if (!widgetId || !sessionId || !referenceText) return

    try {
      const { units, overallScore } = await this.scoreWithAzure(audio, referenceText)
      const irisReply = await this.generateIrisReply(units, overallScore, referenceText, attemptIndex)
      const allGood = units.every((u) => u.score >= 80 && u.errorType === 'None')

      const attempt: PronunciationAttempt = {
        attempt_index: attemptIndex,
        units,
        overall_score: overallScore,
        iris_reply: irisReply,
        all_good: allGood,
      }

      // Persist to D1
      await this.env.DB
        .prepare(
          `INSERT INTO pronunciation_check_attempts
           (id, session_id, attempt_index, scores_json, overall_score, iris_reply, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId(), sessionId, attemptIndex, JSON.stringify(units), overallScore, irisReply, nowSec())
        .run()

      // Broadcast result to client
      this.broadcastRaw({ type: 'pronunciation_result', widget_id: widgetId, attempt })

      if (allGood) {
        // Mark session complete and clear routing state
        await this.env.DB
          .prepare(`UPDATE pronunciation_check_sessions SET status = 'finished' WHERE id = ?`)
          .bind(sessionId)
          .run()
        this.broadcastRaw({ type: 'pronunciation_check_complete', widget_id: widgetId })
        this.pronunciationCheckWidgetId = null
        this.pronunciationCheckSessionId = null
        this.pronunciationCheckReferenceText = ''
        this.pronunciationCheckAttemptIndex = 0
      } else {
        this.pronunciationCheckAttemptIndex++
      }
    } catch (err) {
      console.error('[iris DO] pronunciation scoring error:', err)
      this.broadcastRaw({
        type: 'pronunciation_result',
        widget_id: widgetId,
        error: err instanceof Error ? err.message : 'Scoring failed',
      })
    }
  }

  /** Handle a pronunciation_skip message from the client. */
  private async handlePronunciationSkip(widgetId: string): Promise<void> {
    // Clear routing state if this widget is active
    if (this.pronunciationCheckWidgetId === widgetId) {
      this.pronunciationCheckWidgetId = null
      this.pronunciationCheckSessionId = null
      this.pronunciationCheckReferenceText = ''
      this.pronunciationCheckAttemptIndex = 0
    }

    await this.env.DB
      .prepare(`UPDATE pronunciation_check_sessions SET status = 'skipped' WHERE id = ?`)
      .bind(widgetId)
      .run()

    this.broadcastRaw({ type: 'pronunciation_check_skipped', widget_id: widgetId })
  }
}
