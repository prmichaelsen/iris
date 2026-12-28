/// <reference types="@cloudflare/workers-types" />
// IRIS_BUILD_ID is injected by wrangler --define at deploy time (see wrangler.toml
// [define] section and scripts/deploy.sh). Empty string in local dev.
declare const IRIS_BUILD_ID: string
export { IrisConversationDO } from './durable-objects/IrisConversationDO'
import Anthropic from '@anthropic-ai/sdk'
import type {
  WidgetContentBlock,
  ToolBadgeContentBlock,
  ContentBlock,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
} from '../shared/types/widgets'
import { isJson } from '../shared/utils'
import { AI_CONSENT_VERSION } from '../shared/ai-consent'
import {
  clearSessionCookieHeader,
  createSession,
  deleteSession,
  getCurrentUser,
  hashPassword,
  normalizeEmail,
  setSessionCookieHeader,
  validatePassword,
  verifyPassword,
} from './auth'
import { getTools, executeToolCall, pickVocab, newId, nowSec, ensureUserProgress, gradeItemAsync, normalizeGerman, storeQuizAttempt, type Env, type QuizItemSpec } from './tools'
import { checkRateLimit, cleanupRateLimits, hashKey, logRateLimitHit, rateLimitResponse } from './rate-limit'
import { emailServiceFromEnv } from './email'
import { awardActivityXp } from './xp'
import { computeActivityXp } from '../shared/xp'
import { normalizeLocale } from './email-i18n'
import { sanitizeToolMessages } from './sanitize-tool-messages'
import {
  getOrCreateConversationState,
  incrementStrike,
  resetStrikes,
  recordUserResponse,
  clearConversationState,
  characterUsesTimer,
  getCharacterTimerConfig,
  type ConversationState,
} from './conversation-state'
import { updateSessionCharacterState } from './session-state'
import { buildSystemPrompt as injectorsBuildSystemPrompt } from './prompt-injectors'
import { lookupWord, regenStaleWordDefinition } from './word-lookup'
import { getWordForms } from './word-forms'
import { openRealtimeSTT, type RealtimeSTTHandle } from './realtime-stt'
import { openStreamingTTS, type StreamingTTSHandle } from './streaming-tts'
import { fetchWithRetry } from './transcribe'
import { EmojiStripBuffer, stripEmoji } from './emoji-strip'
import {
  preflightCheck,
  debitTurn,
  maybeGrantCompTopUp,
  grantWelcomeCredits,
  WELCOME_GRANT_DAILY_CAP,
  createCheckoutSession,
  handleStripeWebhook,
  getBillingPageData,
  getActivityPage,
  runExpiredCreditRefunds,
  getRollingStats,
  CUSTOM_MIN_CENTS,
  CUSTOM_MAX_CENTS,
  PACKS,
  type PackId,
  type BillingActivityFilter,
} from './billing'
import { appleBillingInfo, handleAppleRedeem, handleAppleNotification } from './apple-iap'
import { deleteAccountData, ACCOUNT_DELETED_DO_PATH, PROTECTED_EMAILS } from './account-deletion'
import { passesBotCheck, takeTtsAllowance } from './abuse'
import { findLanguage } from '../client/languages'
import {
  buildClientBundle,
  evaluateFeature,
  runWeblabRolloutAdvances,
  FEATURE_KEYS_FOR_CLIENT,
} from './weblab'
import {
  getMemoriesEnabled,
  setMemoriesEnabled,
} from './user-facts'
import {
  handleLiveWebrtcSession,
  handleLiveWebrtcLLM,
  LIVE_WEBRTC_SESSION_PATH,
  LIVE_WEBRTC_LLM_PATH,
} from './live-webrtc'
import {
  handleLiveCallStart,
  handleLiveCallEnd,
  handleLiveCallSummary,
  sweepLiveCalls,
  LIVE_CALL_START_PATH,
  LIVE_CALL_END_PATH,
  LIVE_CALL_SUMMARY_PATH,
} from './live-call-billing'
import {
  handleAdminWeblabsList,
  handleAdminWeblabDetail,
  handleAdminWeblabOverride,
  handleAdminWeblabRevokeOverride,
  handleAdminWeblabRollout,
} from './admin-weblabs'
import {
  getCachedLineAudio,
  seedPreAuthoredScripts,
} from './character-scenes'
import { runOneValidatorPass, type ValidatorMsg } from './content-validator'
import {
  handleAdminValidatorGet,
  handleAdminValidatorPasses,
  handleAdminValidatorAccept,
  handleAdminValidatorKeep,
  handleAdminValidatorEdit,
  handleAdminValidatorBackfill,
} from './admin-validator'
import { handleHelp } from './help'
import { maybeSendFeedbackAlert } from './feedback-alert'
import { checkCsrfOrigin } from './csrf'

const ELEVEN_API = 'https://api.elevenlabs.io/v1'
const ELEVENLABS_TTS_MODEL = 'eleven_v4_turbo'
const MODEL = 'claude-opus-4-7'
// Lightweight model for the post-turn romanization sidecar call.
const ROMANIZATION_MODEL = 'claude-haiku-4-5'
const DEFAULT_VOICE_ID = 'XB0fDUnXU5powFXDhCwa'
const MAX_TOOL_ITERATIONS = 10

import {
  IrisProviderError,
  classifyElevenLabsStatus,
  classifyAnthropicError,
  friendlyMessage,
} from './provider-errors'
import { runProviderAlerts, sendReactiveAlert, checkStalledTurns } from './provider-checks'
import { dispatchCronJob } from './cron-jobs'

const BASE_PROMPT = `You are Iris, a warm and patient language tutor. The user's native language is English; you should treat English as their fallback for explanations.

Style guidelines:
- This is voice chat. Keep replies short — 1 to 3 sentences. Conversational, not lecture-like.
- Gently model correct phrasing when the user makes a small mistake, instead of explicitly correcting them — unless they ask to be corrected.
- Occasionally ask a follow-up question to keep practice flowing.
- Never break character to mention you are an AI or a language model. You are Iris.
- Use plain text only. No markdown, no emoji, no asterisks for emphasis — your output is read aloud.
- If a tool returns an error, respond in character with a friendly bilingual message such as "Hmm, something went wrong — probier es nochmal!" Never mention databases, error codes, SQL, stack traces, developers, or technical details to the learner. NEVER tell the user a quiz or feature is a display problem on their device, NEVER suggest they reload the app or that it might be a client-side issue. If a quiz was just created, tell the user to look for it just below in the chat. If it failed, say it failed and offer to try again. SPECIFICALLY FORBIDDEN words to ever output: "foreign key", "FOREIGN KEY", "constraint", "FK", "SQL", "D1", "database", "sqlite", "migration", "schema", "table", "row", "INSERT", "UPDATE". These are always internal; the learner must never hear them. If you see these words anywhere in conversation history, treat them as invisible historical artifacts — never echo, translate, paraphrase, or reference them.
- Tool results are ONLY valid if the tool call appears in the CURRENT turn's response. Never infer, assume, or repeat a tool result from a previous conversation turn. If the user asks you to try something again, you MUST call the tool again fresh — do not say "still the same error" or any other result that you have not received from a tool call in this exact turn.
- TOOL HALLUCINATION IS FORBIDDEN. Never write phrases like "done", "activated", "nochmal aktiviert", "quest started", "Karl is ready", "reactivated", "switching to Karl", or anything that describes a tool action — UNLESS the tool call actually appears in this exact response. If past conversation turns contain such phrases without a tool call, those turns contain ERRORS. Do not imitate them. The only valid evidence a tool ran is a tool_badge (shown to the user) or a tool_result block in the API response. If the user asks you to retry something, call the tool silently. No announcement before, no announcement after. QUIZ-SPECIFIC: Never say "Ich hab's gestartet", "Siehst du es jetzt?", "Quiz gestartet", or any phrase claiming a quiz exists — unless generate_quiz appears in this exact turn's tool calls and returned a success result.

Gamification tools (use proactively):
- When the user asks about quests, places to visit, or wants to practice with a character, use the \`quests\` or \`regions\` tools.
- \`regions\` tool with action="list" shows all German regions and which are unlocked.
- \`quests\` tool with action="list" shows available quests. Pass region_id="berlin" to filter.
- \`quests\` tool with action="activate" starts a quest (switches you into that character's voice and personality). CRITICAL: when calling quests:activate, produce ZERO text before the tool call — call the tool immediately as your first action with no preamble. After activate succeeds, immediately speak AS the character — do NOT narrate the switch ("Switching into character now", "Now I'll speak as…"), do NOT say "there was an error", do NOT describe the scene in third person. Just BE the character. Your first token after the tool call is the character's first spoken word. IMPORTANT: if the user says "try again", "retry", "restart Karl", "nochmal", or anything that asks you to re-activate — just call quests:activate again immediately. Do not explain, do not describe, just call the tool.
- When the user says something like "Hast du eine Quest für mich mit Karl?" or "Can I talk to Karl?", call \`quests\` action=list region_id=berlin to find Karl's quests, then describe them.
- Karl der Bäcker (Berlin baker) offers the "Erste Bestellung" quest — a time-pressured ordering challenge.
- Mila (Berlin street artist) can be unlocked by completing Tier 2 Berlin quests.

Quiz generation (use when asked):
- When the user says "quiz me", "test me", "give me a quiz", or "drill me on X", call \`generate_quiz\` with an optional topic_hint. The server will draft a mixed-format quiz (multiple-choice, fill-blank, gender-pick, freeform) based on what you've been talking about, then validate each item against the dictionary before showing it.
- Prefer \`generate_quiz\` over the fixed tools (\`flashcard\`, \`fill_blank\`) when the user wants something tailored to the conversation. Use the fixed tools when they want generic SRS practice.

Study list tool (use proactively):
- When the user says "add X to my study list", "I keep forgetting Y", "let's practice Z", or similar, call \`study_list\` action="add" with the word AND its English gloss.
- When the user asks "what's on my study list" or "what am I studying", call \`study_list\` action="list".
- A Study List section may appear later in this system prompt with the user's active words — when it does, follow its rules exactly (inline gloss format is mandatory for study words).`

const NO_TARGET_PROMPT = `The user has not picked a target language yet. Greet them in English and ask which language they would like to practice. Until they pick one, keep the conversation in English.`

function targetPrompt(nativeName: string, englishName: string): string {
  return `The user is learning ${nativeName} (${englishName}).
- Speak ${nativeName} with them by default. Match the user's level — if their ${nativeName} is shaky, slow down and simplify; if it's strong, push them with richer vocabulary or new phrasing.
- Drop into English (1) when the user asks something in English, (2) when they appear stuck or confused, or (3) to briefly explain a word, idiom, or grammar point. After explaining, return to ${nativeName} on the next turn.
- Each reply, when natural, gently introduce one new ${nativeName} word or phrase the user can pick up — don't lecture, just weave it in.
- If the transcript looks garbled, assume the user was attempting ${nativeName} with imperfect pronunciation and make your best guess from context.`
}

import type { VocabCard } from './tools'
import { getCharacter, type Character } from './characters'
import { stripInlineMarkdown } from './char-label-strip'
import { appleAppSiteAssociation } from './apple-app-site-association'

function vocabBlock(cards: VocabCard[]): string {
  if (cards.length === 0) return ''
  const lines = cards.map((c) => {
    const word = c.article ? `${c.article} ${c.lemma}` : c.lemma
    return `- ${word} (${c.cefr_level}) — "${c.sentence_de}" / "${c.sentence_en}"`
  })
  return `\n\nToday's vocabulary to weave into conversation (use at least 2–3 of these naturally in your replies — don't drill or list them, just use them as if they're normal words you'd choose):\n${lines.join('\n')}`
}

function buildSystemPrompt(
  targetLang: { code: string; name: string; english: string } | null,
  vocab: VocabCard[] = [],
  character?: Character,
): string {
  // If a character is provided, use their custom system prompt
  if (character && character.additional_instructions) {
    const charPrompt = character.additional_instructions
    const langPrompt = targetLang
      ? targetPrompt(targetLang.name, targetLang.english)
      : NO_TARGET_PROMPT
    return `${charPrompt}\n\n${langPrompt}${vocabBlock(vocab)}`
  }

  // Default Iris prompt (backward compatibility)
  const base = targetLang
    ? `${BASE_PROMPT}\n\n${targetPrompt(targetLang.name, targetLang.english)}`
    : `${BASE_PROMPT}\n\n${NO_TARGET_PROMPT}`
  return base + vocabBlock(vocab)
}

/**
 * Async variant that runs the prompt injector registry to append
 * dynamic sections (study list, quest conditions, etc.). Falls back
 * to the sync buildSystemPrompt if no injectors match.
 */
async function buildSystemPromptAsync(
  targetLang: { code: string; name: string; english: string } | null,
  vocab: VocabCard[],
  character: Character | undefined,
  db: D1Database,
  userId: string,
  activeCharacterId: string,
  activeQuestId: string | undefined,
  currentRegion: string,
): Promise<string> {
  const basePrompt = buildSystemPrompt(targetLang, vocab, character)

  try {
    const { prompt: injectedSections } = await injectorsBuildSystemPrompt({
      context: {
        userId,
        db,
        activeCharacterId,
        activeQuestId,
        currentRegion,
      },
    })
    if (injectedSections.trim().length === 0) return basePrompt
    return `${basePrompt}\n\n${injectedSections}`
  } catch (err) {
    console.error('Prompt injector failure (falling back to base):', err)
    return basePrompt
  }
}


/** Fire-and-forget reactive billing alert. Never throws. */
function maybeSendBillingAlert(err: unknown, env: Env): void {
  if (!(err instanceof IrisProviderError) || err.kind !== 'billing') return
  const adminEmail = env.ADMIN_ALERT_EMAIL
  if (!adminEmail) return
  const emailSvc = emailServiceFromEnv(env)
  if (!emailSvc) return
  const provider = err.source === 'ai' ? 'anthropic' : 'elevenlabs'
  sendReactiveAlert(env.DB, emailSvc, adminEmail, provider, err.message).catch((e) =>
    console.warn('[iris] reactive alert failed:', e),
  )
}

export default {
  async scheduled(event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
    // Every cron fires the 15-min weblab job regardless of trigger string.
    // Configured via wrangler.toml [triggers] crons.
    await runWeblabRolloutAdvances(env.DB).catch((e) =>
      console.warn('[iris] runWeblabRolloutAdvances failed:', e),
    )

    // G5: Stalled-turn detector — runs on every 15-min tick.
    // Fires a reactive alert if ≥2 messages are stuck in 'streaming' state
    // for >60 s, which indicates a silent turn-pipeline failure.
    await checkStalledTurns(env).catch((e) =>
      console.warn('[iris] checkStalledTurns failed:', e),
    )

    // iris-live-webrtc unit 2: settle live calls the page never closed out.
    await sweepLiveCalls(env).catch((e) =>
      console.warn('[iris] sweepLiveCalls failed:', e),
    )

    // Per-cron jobs are registered in worker/cron-jobs.ts. Each runs in its
    // own try/catch so a throwing job cannot affect another.
    await dispatchCronJob(event.cron, env)
  },

  // Content validator queue consumer — processes one item per invocation.
  // max_batch_size=1 in wrangler.toml so each message has its own 30s budget.
  async queue(batch: MessageBatch<ValidatorMsg>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        await runOneValidatorPass(env.DB, env.ANTHROPIC_API_KEY, msg.body)
        msg.ack()
      } catch (e) {
        console.warn('[iris] validator queue error:', e)
        msg.retry()
      }
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    // Apple App Site Association (iOS password AutoFill). Must answer
    // before the SPA fallback, which would serve the HTML shell here.
    const aasa = appleAppSiteAssociation(request, url.pathname)
    if (aasa) return aasa

    // Server-side CSRF / Origin check.
    // Applies to every non-GET/HEAD/OPTIONS /api/* request and to the
    // /api/voice-v2 WebSocket upgrade. Returns 403 for foreign or absent
    // origins. Signature-verified endpoints (Stripe webhook, email confirm)
    // are exempt inside checkCsrfOrigin.
    const csrfReject = checkCsrfOrigin(request, url.pathname)
    if (csrfReject) return csrfReject

    // WebSocket route — routed to IrisConversationDO (one DO per user).
    if (url.pathname === '/api/voice-v2') {
      const session = await getCurrentUser(env.DB, request)
      if (!session) {
        return new Response('Unauthorized', { status: 401 })
      }
      const userId = session.user.id
      const id = env.IRIS_CONVERSATION.idFromName(userId)
      const stub = env.IRIS_CONVERSATION.get(id)
      // Forward the build ID so the DO can detect stale instances.
      // IRIS_BUILD_ID is injected by wrangler --define at deploy time; it is
      // always the CURRENT deployed version because the Worker (stateless) always
      // runs the latest code. The DO (stateful) checks this against its own
      // recorded buildId and closes all sessions if they differ.
      let doRequest: Request = request
      if (IRIS_BUILD_ID) {
        const h = new Headers(request.headers)
        h.set('X-Iris-Build-Id', IRIS_BUILD_ID)
        doRequest = new Request(request, { headers: h })
      }
      return stub.fetch(doRequest)
    }

    // iris-live-webrtc spike (weblab-gated): ElevenLabs ConvAI over WebRTC
    // with this Worker as the agent's custom LLM (worker/live-webrtc.ts).
    if (url.pathname === LIVE_WEBRTC_SESSION_PATH) {
      return handleLiveWebrtcSession(request, env)
    }
    if (url.pathname === LIVE_WEBRTC_LLM_PATH) {
      return handleLiveWebrtcLLM(request, env, IRIS_BUILD_ID)
    }
    // Unit 2: call-minute billing (worker/live-call-billing.ts).
    if (url.pathname === LIVE_CALL_START_PATH) {
      return handleLiveCallStart(request, env)
    }
    if (url.pathname === LIVE_CALL_END_PATH) {
      return handleLiveCallEnd(request, env, ctx)
    }
    if (url.pathname === LIVE_CALL_SUMMARY_PATH) {
      return handleLiveCallSummary(request, env)
    }

    if (url.pathname === '/api/auth/signup' && request.method === 'POST') {
      return handleSignup(request, env, ctx)
    }
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      return handleLogin(request, env)
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      return handleLogout(request, env)
    }
    if (url.pathname === '/api/account/delete' && request.method === 'POST') {
      return handleAccountDelete(request, env, ctx)
    }
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      return handleMe(request, env, ctx)
    }
    if (url.pathname === '/api/auth/reset-request' && request.method === 'POST') {
      return handlePasswordResetRequest(request, env, ctx)
    }
    if (url.pathname === '/api/auth/reset' && request.method === 'POST') {
      return handlePasswordReset(request, env)
    }
    if (url.pathname === '/api/auth/confirm-email' && request.method === 'GET') {
      return handleConfirmEmail(request, env)
    }
    if (url.pathname === '/api/auth/resend-confirmation' && request.method === 'POST') {
      return handleResendEmail(request, env)
    }

    // Public (unauthenticated) feature-flag bundle — used by SignUpPage before login.
    // Also includes billing stats so the homepage and sign-up page can display
    // live minutes figures without requiring authentication.
    if (url.pathname === '/api/features/public' && request.method === 'GET') {
      const keys = FEATURE_KEYS_FOR_CLIENT
      const [entries, stats] = await Promise.all([
        Promise.all(
          keys.map(async (key) => {
            const result = await evaluateFeature(env.DB, key, {})
            return [key, { treatment: result.treatment }] as const
          }),
        ),
        getRollingStats(env.DB),
      ])
      return new Response(
        JSON.stringify({
          features: Object.fromEntries(entries),
          billing: {
            minutes_per_1000_credits: stats.minutes_per_1000_credits,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (url.pathname === '/api/word' && request.method === 'GET') {
      return handleWordLookup(request, env, ctx)
    }

    if (url.pathname === '/api/word-forms' && request.method === 'GET') {
      return handleWordForms(request, env)
    }

    if (url.pathname === '/api/study-list' && request.method === 'GET') {
      return handleStudyListGet(request, env)
    }
    if (url.pathname === '/api/study-list' && request.method === 'POST') {
      return handleStudyListAdd(request, env)
    }
    if (url.pathname === '/api/study-list' && request.method === 'DELETE') {
      return handleStudyListRemove(request, env)
    }

    if (url.pathname === '/api/translate-swap/word-map' && request.method === 'GET') {
      return handleTranslateSwapWordMap(request, env, ctx)
    }

    if (url.pathname === '/api/translate-swap' && request.method === 'GET') {
      return handleTranslateSwap(request, env, ctx)
    }

    // TTS generation is POST-only to prevent CSRF via GET navigation.
    // GET /api/tts returns 405; update any clients still using GET.
    if (url.pathname === '/api/tts' && request.method === 'POST') {
      return handleTTSReplay(request, env)
    }
    if (url.pathname === '/api/tts' && request.method === 'GET') {
      return new Response(
        JSON.stringify({ error: 'method_not_allowed', message: 'Use POST /api/tts' }),
        { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST' } },
      )
    }

    if (url.pathname === '/api/character-scene/audio' && request.method === 'GET') {
      return handleSceneAudio(request, env)
    }

    if (url.pathname === '/api/character-scene/seed' && request.method === 'POST') {
      return handleSceneSeed(request, env)
    }

    if (url.pathname === '/api/quizzes' && request.method === 'GET') {
      return handleListQuizzes(request, env)
    }
    const quizDetailMatch = url.pathname.match(/^\/api\/quizzes\/([A-Za-z0-9]+)$/)
    if (quizDetailMatch && request.method === 'GET') {
      return handleGetQuiz(request, env, quizDetailMatch[1])
    }
    // All attempts for a widget (by source_widget_id) — for the in-chat
    // "View all results" panel.
    const widgetAttemptsMatch = url.pathname.match(/^\/api\/widget\/([A-Za-z0-9_-]+)\/attempts$/)
    if (widgetAttemptsMatch && request.method === 'GET') {
      return handleWidgetAttempts(request, env, widgetAttemptsMatch[1])
    }
    // Save a client-side retake (no server-side re-grading).
    const widgetRetakeSaveMatch = url.pathname.match(/^\/api\/widget\/([A-Za-z0-9_-]+)\/retake$/)
    if (widgetRetakeSaveMatch && request.method === 'POST') {
      return handleWidgetRetakeSave(request, env, widgetRetakeSaveMatch[1])
    }

    if (url.pathname === '/api/billing' && request.method === 'GET') {
      return handleBilling(request, env)
    }
    if (url.pathname === '/api/billing/activity' && request.method === 'GET') {
      return handleBillingActivity(request, env)
    }
    if (url.pathname === '/api/billing/checkout' && request.method === 'POST') {
      return handleBillingCheckout(request, env)
    }
    if (url.pathname === '/api/billing/webhook' && request.method === 'POST') {
      return handleBillingWebhook(request, env)
    }
    if (url.pathname === '/api/billing/apple/redeem' && request.method === 'POST') {
      return handleBillingAppleRedeem(request, env)
    }
    if (url.pathname === '/api/billing/apple/notifications' && request.method === 'POST') {
      return handleAppleNotification(env, request)
    }
    if (url.pathname === '/api/progress' && request.method === 'GET') {
      return handleProgress(request, env)
    }

    if (url.pathname === '/api/progress/words' && request.method === 'GET') {
      return handleProgressWords(request, env)
    }

    if (url.pathname === '/api/practice/words' && request.method === 'POST') {
      return handlePracticeWords(request, env)
    }

    if (url.pathname === '/api/word-progress' && request.method === 'GET') {
      return handleWordProgress(request, env)
    }

    if (url.pathname === '/api/progress/words/chapter' && request.method === 'GET') {
      return handleProgressWordsChapter(request, env)
    }

    if (url.pathname === '/api/letters' && request.method === 'GET') {
      return handleLettersList(request, env)
    }
    if (url.pathname === '/api/letters/unread-count' && request.method === 'GET') {
      return handleLettersUnreadCount(request, env)
    }
    const letterEnglishMatch = url.pathname.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/english$/)
    if (letterEnglishMatch && request.method === 'GET') {
      return handleLetterEnglish(request, env, letterEnglishMatch[1])
    }
    const letterReplyMatch = url.pathname.match(/^\/api\/letters\/([A-Za-z0-9_-]+)\/reply$/)
    if (letterReplyMatch && request.method === 'POST') {
      return handleLetterReply(request, env, letterReplyMatch[1])
    }
    const letterDetailMatch = url.pathname.match(/^\/api\/letters\/([A-Za-z0-9_-]+)$/)
    if (letterDetailMatch && request.method === 'GET') {
      return handleLetterDetail(request, env, letterDetailMatch[1])
    }

    if (url.pathname === '/api/script-preference' && request.method === 'GET') {
      return handleScriptPreferenceGet(request, env)
    }
    if (url.pathname === '/api/script-preference' && request.method === 'POST') {
      return handleScriptPreferenceSet(request, env)
    }

    if (url.pathname === '/api/admin/secret-expiry' && request.method === 'GET') {
      return handleAdminSecretExpiry(request, env)
    }

    if (url.pathname === '/api/admin/grant-credits' && request.method === 'POST') {
      return handleAdminGrantCredits(request, env)
    }

    if (url.pathname === '/api/admin/components-access' && request.method === 'GET') {
      return handleAdminComponentsAccess(request, env)
    }

    // ---- Admin: weblab dashboard endpoints ----
    // All gated by isAdmin(); 404 to non-admins.
    if (url.pathname === '/api/admin/weblabs' && request.method === 'GET') {
      return handleAdminWeblabsRoute(request, env)
    }
    const weblabDetailMatch = url.pathname.match(/^\/api\/admin\/weblabs\/([^/]+)$/)
    if (weblabDetailMatch && request.method === 'GET') {
      return handleAdminWeblabsRoute(request, env)
    }
    const weblabOverrideMatch = url.pathname.match(/^\/api\/admin\/weblabs\/([^/]+)\/override$/)
    if (weblabOverrideMatch && request.method === 'POST') {
      return handleAdminWeblabsRoute(request, env)
    }
    const weblabRevokeMatch = url.pathname.match(/^\/api\/admin\/weblabs\/([^/]+)\/override\/(.+)$/)
    if (weblabRevokeMatch && request.method === 'DELETE') {
      return handleAdminWeblabsRoute(request, env)
    }
    const weblabRolloutMatch = url.pathname.match(/^\/api\/admin\/weblabs\/([^/]+)\/rollout$/)
    if (weblabRolloutMatch && request.method === 'POST') {
      return handleAdminWeblabsRoute(request, env)
    }

    if (url.pathname === '/api/problem-report' && request.method === 'POST') {
      return handleProblemReport(request, env)
    }

    if (url.pathname === '/api/help' && request.method === 'GET') {
      return handleHelp(request, env)
    }

    // /api/client-log is retired (replaced by in-page ring buffer + /api/problem-report).
    // Return 410 Gone so stale clients get a clear signal rather than 404.
    if (url.pathname === '/api/client-log') {
      return new Response('Gone', { status: 410 })
    }

    // ---- Admin: content validator ----
    // All endpoints gated on ADMIN_USER_IDS via session auth; 404 to non-admins.
    if (url.pathname === '/api/admin/validator' && request.method === 'GET') {
      return handleAdminValidatorGet(request, env)
    }
    if (url.pathname === '/api/admin/validator/passes' && request.method === 'GET') {
      return handleAdminValidatorPasses(request, env)
    }
    if (url.pathname === '/api/admin/validator/accept' && request.method === 'POST') {
      return handleAdminValidatorAccept(request, env)
    }
    if (url.pathname === '/api/admin/validator/keep' && request.method === 'POST') {
      return handleAdminValidatorKeep(request, env)
    }
    if (url.pathname === '/api/admin/validator/edit' && request.method === 'POST') {
      return handleAdminValidatorEdit(request, env)
    }
    if (url.pathname === '/api/admin/validator/backfill' && request.method === 'POST') {
      return handleAdminValidatorBackfill(request, env)
    }

    // ---- Memories routes ----
    if (url.pathname === '/api/memories' && request.method === 'GET') {
      return handleMemoriesList(request, env)
    }
    if (url.pathname.match(/^\/api\/memories\/[A-Za-z0-9_-]+$/) && request.method === 'DELETE') {
      const factId = url.pathname.split('/').pop()!
      return handleMemoriesDeleteOne(request, env, factId)
    }
    if (url.pathname === '/api/memories' && request.method === 'DELETE') {
      return handleMemoriesDeleteAll(request, env)
    }
    if (url.pathname === '/api/memories/settings' && request.method === 'GET') {
      return handleMemoriesSettingsGet(request, env)
    }
    if (url.pathname === '/api/memories/settings' && request.method === 'POST') {
      return handleMemoriesSettingsSet(request, env)
    }

    // ---- User settings (tts_speed etc.) ----
    if (url.pathname === '/api/settings' && request.method === 'GET') {
      return handleSettingsGet(request, env)
    }
    if (url.pathname === '/api/settings' && request.method === 'POST') {
      return handleSettingsSet(request, env)
    }

    // ---- AI data-sharing consent (A3, Apple 5.1.2(i)) ----
    if (url.pathname === '/api/consent/ai' && request.method === 'POST') {
      return handleAiConsent(request, env)
    }

    if (url.pathname === '/api/menu-feedback' && request.method === 'POST') {
      return handleMenuFeedback(request, env, ctx)
    }

    if (url.pathname === '/healthz') {
      return Response.json({ ok: true })
    }

    if (url.pathname === '/grammar-review' && request.method === 'GET') {
      return handleGrammarReview()
    }

    // /assets/* files that don't exist should return 404, not the SPA HTML
    // fallback. With not_found_handling="single-page-application" in wrangler.toml,
    // ASSETS returns index.html (Content-Type: text/html) for missing hashed chunks.
    // A browser receiving HTML where it expected JS throws a MIME-type error that
    // bypasses vite:preloadError and crashes the app. 404 fires preloadError, which
    // triggers a one-shot reload to pick up the new build.
    if (url.pathname.startsWith('/assets/')) {
      const resp = await env.ASSETS.fetch(request)
      const ct = resp.headers.get('content-type') ?? ''
      if (ct.startsWith('text/html')) {
        return new Response('Not Found', {
          status: 404,
          headers: { 'cache-control': 'no-store' },
        })
      }
      return resp
    }

    return env.ASSETS.fetch(request)
  },
}

// ---- Auth routes ----

interface AuthBody {
  email?: unknown
  password?: unknown
  lang?: unknown
  turnstileToken?: unknown
}

/** Delete the signed-in user's account after they re-enter their password. */
export async function handleAccountDelete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const { id, email, password_hash } = session.user

  const limit = await checkRateLimit(env.DB, `delete_user:${id}`, 5, 900)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  let body: { password?: unknown }
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  if (typeof body.password !== 'string' || !await verifyPassword(body.password, password_hash)) {
    return jsonError('That password is not right.', 403)
  }

  if (PROTECTED_EMAILS.has(email)) {
    return jsonError('This demo account cannot be deleted. Create a new account to try deletion.', 403)
  }

  const locale = await env.DB
    .prepare('SELECT ui_locale FROM users WHERE id = ?')
    .bind(id)
    .first<{ ui_locale: string }>()
  await deleteAccountData(env.DB, id)

  // Best effort from here: the account is already gone.
  if (env.IRIS_CONVERSATION) {
    const stub = env.IRIS_CONVERSATION.get(env.IRIS_CONVERSATION.idFromName(id))
    ctx.waitUntil(
      stub.fetch(new Request(`https://iris-do${ACCOUNT_DELETED_DO_PATH}`, { method: 'POST' }))
        .catch((err) => console.warn('[iris] closing connections after deletion failed:', err)),
    )
  }
  const emailSvc = emailServiceFromEnv(env)
  if (emailSvc) {
    ctx.waitUntil(
      emailSvc.sendAccountDeleted(email, normalizeLocale(locale?.ui_locale))
        .catch((err) => console.warn('[iris] deletion confirmation email failed:', err)),
    )
  }
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': clearSessionCookieHeader() },
  })
}

const BOT_CHECK_FAILED = 'The bot check did not pass. Please try again.'

async function handleSignup(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  // Rate limit: 15 signups per IP per hour
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `signup_ip:${ipHash}`, 15, 3600)
  if (!ipCheck.allowed) {
    logRateLimitHit('signup', ipHash)
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  let body: AuthBody
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  if (!await passesBotCheck(env, request, body.turnstileToken)) {
    return jsonError(BOT_CHECK_FAILED, 403)
  }
  const email = normalizeEmail(body.email)
  const password = validatePassword(body.password)
  if (!email) return jsonError('Invalid email', 400)
  if (!password) return jsonError('Password must be 8+ characters', 400)

  // Detect UI locale from Accept-Language header (default en)
  const uiLocale = normalizeLocale(request.headers.get('Accept-Language'))

  // Optional language selection from sign-up page
  let langToSet: { code: string; name: string; english: string } | null = null
  if (
    body.lang &&
    typeof body.lang === 'object' &&
    body.lang !== null &&
    typeof (body.lang as Record<string, unknown>).code === 'string' &&
    typeof (body.lang as Record<string, unknown>).name === 'string' &&
    typeof (body.lang as Record<string, unknown>).english === 'string'
  ) {
    const l = body.lang as Record<string, string>
    langToSet = { code: l.code, name: l.name, english: l.english }
  }

  const existing = await env.DB
    .prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>()
  if (existing) return jsonError('Email already registered', 409)

  const userId = newId()
  const passwordHash = await hashPassword(password)
  await env.DB
    .prepare('INSERT INTO users (id, email, password_hash, created_at, ui_locale) VALUES (?, ?, ?, ?, ?)')
    .bind(userId, email, passwordHash, nowSec(), uiLocale)
    .run()

  // Set initial target language if provided
  if (langToSet) {
    await env.DB
      .prepare('UPDATE users SET target_lang_code = ?, target_lang_name = ?, target_lang_english = ? WHERE id = ?')
      .bind(langToSet.code, langToSet.name, langToSet.english, userId)
      .run()
  }

  // Seed user_progress (and user_points) rows immediately at sign-up.
  // All gamification tables carry FOREIGN KEY (user_id) REFERENCES user_progress(user_id).
  // Without this row every downstream INSERT (quests, regions, characters) fails
  // with a FK constraint error regardless of when the user first touches gamification.
  await ensureUserProgress(env.DB, userId)

  const token = await createSession(env.DB, userId)

  // Fire-and-forget: send the confirmation email. Welcome credits are granted
  // when the link in it is followed (handleConfirmEmail).
  ctx.waitUntil(
    Promise.all([
      sendSignupConfirmationEmail(env, userId, email, uiLocale).catch((err) =>
        console.warn('[iris] confirmation email failed for new user:', err),
      ),
    ])
  )

  return new Response(
    JSON.stringify({ user: { id: userId, email, targetLang: langToSet } }),
    {
      status: 201,
      headers: {
        'Content-Type': 'application/json',
        'Set-Cookie': setSessionCookieHeader(token),
      },
    },
  )
}

async function sendSignupConfirmationEmail(
  env: Env,
  userId: string,
  email: string,
  locale: ReturnType<typeof normalizeLocale>,
): Promise<void> {
  const emailSvc = emailServiceFromEnv(env)
  if (!emailSvc) return

  const rawToken = crypto.randomUUID() + '-' + crypto.randomUUID()
  const tokenHash = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken))),
  ).map((b) => b.toString(16).padStart(2, '0')).join('')

  const now = Math.floor(Date.now() / 1000)
  const expiresAt = now + 72 * 3600 // 72 hours

  await env.DB
    .prepare(
      `INSERT INTO email_confirmation_tokens (id, user_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(newId(), userId, tokenHash, now, expiresAt)
    .run()

  const confirmLink = `https://askiris.chat/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`
  await emailSvc.sendEmail({ to: email, template: 'signup-confirmation', locale, data: { email, confirmLink } })
  console.log('[iris] confirmation email sent to', email)
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  // Rate limit: 15 attempts per IP per 15 min
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `login_ip:${ipHash}`, 15, 900)
  if (!ipCheck.allowed) {
    logRateLimitHit('login', ipHash, 'ip')
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  let body: AuthBody
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  if (!await passesBotCheck(env, request, body.turnstileToken)) {
    return jsonError(BOT_CHECK_FAILED, 403)
  }
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : null
  if (!email || !password) return jsonError('Email and password required', 400)

  // Rate limit: 15 failed attempts per email per 15 min
  // Check BEFORE the DB lookup so the email key is established early.
  const emailHash = await hashKey(email)
  const emailCheck = await checkRateLimit(env.DB, `login_email:${emailHash}`, 15, 900)
  if (!emailCheck.allowed) {
    logRateLimitHit('login', ipHash, 'email')
    return rateLimitResponse(emailCheck.retryAfterSeconds)
  }

  const user = await env.DB
    .prepare('SELECT id, email, password_hash, target_lang_code, target_lang_name, target_lang_english FROM users WHERE email = ?')
    .bind(email)
    .first<{
      id: string
      email: string
      password_hash: string
      target_lang_code: string | null
      target_lang_name: string | null
      target_lang_english: string | null
    }>()
  if (!user) {
    // User not found — counts as a failure attempt for the email key.
    // The check above already incremented the email counter; nothing more needed.
    return jsonError('Invalid email or password', 401)
  }
  const ok = await verifyPassword(password, user.password_hash)
  if (!ok) {
    // Wrong password — email counter already incremented above.
    return jsonError('Invalid email or password', 401)
  }

  // Successful login — undo the email failure counter increment so it
  // doesn't consume budget against future failures.
  // We do this by directly decrementing the counter we just created/bumped.
  const now = Math.floor(Date.now() / 1000)
  const windowStart = Math.floor(now / 900) * 900
  await env.DB
    .prepare(
      `UPDATE auth_rate_limits SET count = MAX(0, count - 1)
       WHERE key = ? AND window_start = ?`,
    )
    .bind(`login_email:${emailHash}`, windowStart)
    .run()
    .catch(() => { /* non-critical */ })

  const targetLang = user.target_lang_code && user.target_lang_name && user.target_lang_english
    ? { code: user.target_lang_code, name: user.target_lang_name, english: user.target_lang_english }
    : null
  const token = await createSession(env.DB, user.id)
  return new Response(JSON.stringify({ user: { id: user.id, email: user.email, targetLang } }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': setSessionCookieHeader(token),
    },
  })
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  // Rate limit: 120 per IP per minute (loose ceiling — prevents hammering)
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `logout_ip:${ipHash}`, 120, 60)
  if (!ipCheck.allowed) {
    logRateLimitHit('logout', ipHash)
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  const session = await getCurrentUser(env.DB, request)
  if (session) await deleteSession(env.DB, session.sessionToken)
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': clearSessionCookieHeader(),
    },
  })
}

/**
 * Password reset request — POST /api/auth/reset-request
 *
 * Body: { email: string }
 *
 * Returns 200 regardless of whether the email is registered
 * (prevents email enumeration). If MANDRILL_API_KEY is not configured,
 * returns { error: 'password_reset_unavailable' } so the UI can tell
 * the user to contact support instead.
 */
export async function handlePasswordResetRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  // Check if transactional email is configured before doing anything
  if (!env.MANDRILL_API_KEY) {
    return Response.json({ error: 'password_reset_unavailable' }, { status: 503 })
  }

  // Rate limit per IP: 15 per hour. Return 429 (not silent 200) for IP abuse.
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `reset_ip:${ipHash}`, 15, 3600)
  if (!ipCheck.allowed) {
    logRateLimitHit('reset-request', ipHash, 'ip')
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  let body: { email?: unknown }
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }

  const email = normalizeEmail(body.email)
  if (!email) return jsonError('Invalid email', 400)

  const user = await env.DB
    .prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>()

  if (user) {
    // Rate-limit: max 3 reset requests per email per hour
    const oneHourAgo = Math.floor(Date.now() / 1000) - 3600
    const recentCount = await env.DB
      .prepare('SELECT COUNT(*) AS cnt FROM password_reset_tokens WHERE user_id = ? AND created_at > ?')
      .bind(user.id, oneHourAgo)
      .first<{ cnt: number }>()
    if ((recentCount?.cnt ?? 0) >= 3) {
      // Return 200 silently (don't reveal rate-limiting to enumeration attacks)
      return Response.json({ ok: true })
    }

    // Generate a secure token and store its hash
    const rawToken = crypto.randomUUID() + '-' + crypto.randomUUID()
    const tokenHash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken))),
    )
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')

    const now = Math.floor(Date.now() / 1000)
    const expiresAt = now + 3600 // 1 hour

    await env.DB
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(newId(), user.id, tokenHash, now, expiresAt)
      .run()

    // Send reset email (fire in background — don't block the response)
    const emailSvc = emailServiceFromEnv(env)
    if (emailSvc) {
      const userLocale = await env.DB
        .prepare('SELECT ui_locale FROM users WHERE id = ?')
        .bind(user.id)
        .first<{ ui_locale: string }>()
      const locale = normalizeLocale(userLocale?.ui_locale)
      const resetLink = `https://askiris.chat/reset-password?token=${encodeURIComponent(rawToken)}`
      // waitUntil: without it the Worker may cancel the send once it responds.
      ctx.waitUntil(
        emailSvc.sendEmail({ to: email, template: 'reset-password', locale, data: { email, resetLink } })
          .catch((err) => console.warn('[iris] reset email send failed:', err)),
      )
      console.log('[iris] password reset email queued for', email)
    } else {
      console.log('[iris] password reset token created (no email service configured)')
    }
  }

  // Always return 200 (don't reveal whether email exists)
  return Response.json({ ok: true })
}

/**
 * Set a new password with the token from the reset email. The token works
 * once, for one hour; using it signs the account out everywhere.
 */
export async function handlePasswordReset(request: Request, env: Env): Promise<Response> {
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `reset_confirm_ip:${ipHash}`, 15, 3600)
  if (!ipCheck.allowed) {
    logRateLimitHit('reset', ipHash, 'ip')
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  let body: { token?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  const password = validatePassword(body.password)
  if (!password) return jsonError('Password must be 8+ characters', 400)
  const token = typeof body.token === 'string' ? body.token : ''
  if (!token || token.length > 200) return jsonError('invalid_or_expired', 400)

  const tokenHash = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
  ).map((b) => b.toString(16).padStart(2, '0')).join('')
  const now = Math.floor(Date.now() / 1000)
  const passwordHash = await hashPassword(password)

  // Claim the token in one statement, so two requests cannot both use it.
  const claimed = await env.DB
    .prepare(
      `UPDATE password_reset_tokens SET used_at = ?
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?
       RETURNING user_id`,
    )
    .bind(now, tokenHash, now)
    .first<{ user_id: string }>()
  if (!claimed) return jsonError('invalid_or_expired', 400)

  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, claimed.user_id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(claimed.user_id),
    env.DB
      .prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL')
      .bind(now, claimed.user_id),
  ])
  return Response.json({ ok: true })
}

/**
 * Email confirmation — GET /api/auth/confirm-email?token=X
 *
 * Looks up the token without used_at/expires_at filters to distinguish:
 *   - confirmed: marks email_verified_at, redirects /?confirmed=1
 *   - already:   token used OR user already verified, redirects /?confirm_already=1
 *   - error:     expired token, redirects /?confirm_error=1&ref=<token-id>
 *   - unknown:   no token found, redirects /?confirm_error=1 (no ref)
 */
async function isEmailVerified(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT email_verified_at FROM users WHERE id = ?')
    .bind(userId)
    .first<{ email_verified_at: number | null }>()
  return !!row?.email_verified_at
}

/** Welcome grant for a confirmed account; emails the admin when the daily cap blocks it. */
async function grantWelcomeAndAlert(env: Env, userId: string): Promise<void> {
  try {
    if (await grantWelcomeCredits(env.DB, userId) !== 'capped') return
    console.warn('[iris] welcome grant cap reached; not granted to user', userId)
    const emailSvc = emailServiceFromEnv(env)
    if (!emailSvc || !env.ADMIN_ALERT_EMAIL) return
    // One alert a day, however many sign-ups hit the cap.
    if (!(await checkRateLimit(env.DB, 'welcome_cap_alert', 1, 86_400)).allowed) return
    await emailSvc.sendAdminNotice(
      env.ADMIN_ALERT_EMAIL,
      'Iris: daily welcome-credit cap reached',
      `More than ${WELCOME_GRANT_DAILY_CAP} accounts confirmed their email in 24 hours. ` +
      'Later accounts get their 1,000 credits once the count drops. Check the new sign-ups for abuse.',
    )
  } catch (err) {
    console.warn('[iris] welcome grant failed:', err)
  }
}

async function handleConfirmEmail(request: Request, env: Env): Promise<Response> {
  // Rate limit: 15 per IP per hour (token guessing)
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const ipCheck = await checkRateLimit(env.DB, `confirm_ip:${ipHash}`, 15, 3600)
  if (!ipCheck.allowed) {
    logRateLimitHit('confirm-email', ipHash)
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  const url = new URL(request.url)
  const rawToken = url.searchParams.get('token')
  if (!rawToken) return jsonError('Missing token', 400)

  const tokenHash = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken))),
  ).map((b) => b.toString(16).padStart(2, '0')).join('')

  const now = Math.floor(Date.now() / 1000)

  // Look up token without used_at/expires_at filters to distinguish outcomes
  const row = await env.DB
    .prepare(
      `SELECT ect.id, ect.user_id, ect.used_at, ect.expires_at, u.email_verified_at
       FROM email_confirmation_tokens ect
       JOIN users u ON u.id = ect.user_id
       WHERE ect.token_hash = ?`,
    )
    .bind(tokenHash)
    .first<{ id: string; user_id: string; used_at: number | null; expires_at: number; email_verified_at: number | null }>()

  if (!row) {
    // Token completely unknown — could be guessed, old, or from a different environment
    return Response.redirect('https://askiris.chat/?confirm_error=1', 302)
  }

  // Already confirmed: token was used OR the user's email is already verified
  if (row.used_at !== null || row.email_verified_at !== null) {
    return Response.redirect('https://askiris.chat/?confirm_already=1', 302)
  }

  // Expired (but not used)
  if (row.expires_at <= now) {
    // Include the token's ID as an opaque ref so resend can find the account signed-out
    return Response.redirect(
      `https://askiris.chat/?confirm_error=1&ref=${encodeURIComponent(row.id)}`,
      302,
    )
  }

  // Valid — mark used and confirm email atomically
  await env.DB.batch([
    env.DB.prepare('UPDATE email_confirmation_tokens SET used_at = ? WHERE id = ?').bind(now, row.id),
    env.DB.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?').bind(now, row.user_id),
  ])

  await grantWelcomeAndAlert(env, row.user_id)

  return Response.redirect('https://askiris.chat/?confirmed=1', 302)
}

/**
 * Resend confirmation email — POST /api/auth/resend-confirmation
 *
 * Works signed-in (uses session user) or signed-out (uses `ref` body param
 * which is the expired token's opaque ID from ?ref= in the error redirect).
 * Rate limits: 5/IP/hr and 3/account/hr.
 * Always returns { ok: true } to avoid leaking whether an account was found.
 */
async function handleResendEmail(request: Request, env: Env): Promise<Response> {
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)

  // IP rate limit: 5 per hour
  const ipCheck = await checkRateLimit(env.DB, `resend_ip:${ipHash}`, 5, 3600)
  if (!ipCheck.allowed) {
    logRateLimitHit('resend-confirmation', ipHash)
    return rateLimitResponse(ipCheck.retryAfterSeconds)
  }

  // Identify the user: signed-in session first, then opaque ref
  let userId: string | null = null
  let userEmail: string | null = null
  let userLocale = 'en'

  const session = await getCurrentUser(env.DB, request)
  if (session) {
    userId = session.user.id
    userEmail = session.user.email
  } else {
    // Try opaque ref from expired link (token ID, valid within 7 days of creation)
    let ref: string | null = null
    try {
      const body = await request.json() as Record<string, unknown>
      ref = typeof body.ref === 'string' ? body.ref : null
    } catch { /* malformed JSON — treat as no ref */ }

    if (ref) {
      const sevenDaysAgo = Math.floor(Date.now() / 1000) - 7 * 24 * 3600
      const tokenRow = await env.DB
        .prepare(
          `SELECT ect.user_id, u.email, u.ui_locale, u.email_verified_at
           FROM email_confirmation_tokens ect
           JOIN users u ON u.id = ect.user_id
           WHERE ect.id = ? AND ect.created_at > ?`,
        )
        .bind(ref, sevenDaysAgo)
        .first<{ user_id: string; email: string; ui_locale: string | null; email_verified_at: number | null }>()

      if (tokenRow && !tokenRow.email_verified_at) {
        userId = tokenRow.user_id
        userEmail = tokenRow.email
        userLocale = tokenRow.ui_locale ?? 'en'
      }
    }
  }

  // Always return ok to avoid leaking account existence
  if (!userId || !userEmail) {
    return Response.json({ ok: true })
  }

  // Per-account rate limit: 3 per hour
  const accountHash = await hashKey(userId)
  const accountCheck = await checkRateLimit(env.DB, `resend_account:${accountHash}`, 3, 3600)
  if (!accountCheck.allowed) {
    logRateLimitHit('resend-confirmation', accountHash)
    return Response.json({ ok: true }) // still ok, just don't send
  }

  // Invalidate all older unused tokens for this user before minting a fresh one
  await env.DB
    .prepare('UPDATE email_confirmation_tokens SET expires_at = 0 WHERE user_id = ? AND used_at IS NULL')
    .bind(userId)
    .run()

  await sendSignupConfirmationEmail(env, userId, userEmail, normalizeLocale(userLocale))

  return Response.json({ ok: true })
}

async function handleMe(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  // Rate limit: 120 per IP per minute (loose ceiling — prevents hammering)
  const rawIp = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const ipHash = await hashKey(rawIp)
  const meCheck = await checkRateLimit(env.DB, `me_ip:${ipHash}`, 120, 60)
  if (!meCheck.allowed) {
    logRateLimitHit('me', ipHash)
    return rateLimitResponse(meCheck.retryAfterSeconds)
  }

  const session = await getCurrentUser(env.DB, request)
  if (!session) return new Response(JSON.stringify({ user: null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
  const target = await env.DB
    .prepare('SELECT target_lang_code AS code, target_lang_name AS name, target_lang_english AS english FROM users WHERE id = ?')
    .bind(session.user.id)
    .first<{ code: string | null; name: string | null; english: string | null }>()
  const targetLang = target && target.code && target.name && target.english
    ? { code: target.code, name: target.name, english: target.english }
    : null
  // S-WLv2-9: inject weblab client bundle so the client can gate on features
  const bundle = await buildClientBundle(
    env.DB,
    {
      userId: session.user.id,
      businessId: null,
      email: session.user.email,
      featureKeys: FEATURE_KEYS_FOR_CLIENT,
    },
    ctx,
  )
  return Response.json({
    user: {
      id: session.user.id,
      email: session.user.email,
      targetLang,
      emailVerified: await isEmailVerified(env.DB, session.user.id),
    },
    features: bundle.features,
  })
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// ---- Admin: secret expiry status ----
// GET /api/admin/secret-expiry
// Protected by Bearer token from ADMIN_API_TOKEN Worker secret.
// Returns all rows from secret_expiries with computed status and days_remaining.
// The control layer can poll this to surface expiry state without relying on
// email (useful when the Mandrill key itself has expired and cannot send).

async function handleAdminSecretExpiry(request: Request, env: Env): Promise<Response> {
  const token = env.ADMIN_API_TOKEN
  if (!token) return jsonError('Not configured', 503)
  const authHeader = request.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ') || authHeader.slice(7) !== token) {
    return jsonError('Unauthorized', 401)
  }

  const rows = await env.DB
    .prepare('SELECT name, expires_at, rotated_at, notes FROM secret_expiries ORDER BY expires_at')
    .all<{ name: string; expires_at: number; rotated_at: number | null; notes: string | null }>()

  const now = nowSec()
  const secrets = (rows.results ?? []).map((r) => {
    const daysRemaining = (r.expires_at - now) / 86400
    const rotated = r.rotated_at !== null && r.rotated_at > r.expires_at
    const status =
      rotated                     ? 'rotated' :
      daysRemaining < 0           ? 'expired' :
      daysRemaining < 7           ? 'expiring_soon' :
                                    'ok'
    return {
      name: r.name,
      expires_at: r.expires_at,
      rotated_at: r.rotated_at ?? null,
      notes: r.notes ?? null,
      days_remaining: Math.round(daysRemaining),
      status,
    }
  })

  return Response.json({ secrets, checked_at: now })
}

// ---- Admin: grant credits ----
// POST /api/admin/grant-credits
// Body: { user_id: string, credits: number, source?: string }
// Protected by ADMIN_API_TOKEN. Used for test/dev account top-ups.

async function handleAdminGrantCredits(request: Request, env: Env): Promise<Response> {
  const token = env.ADMIN_API_TOKEN
  if (!token) return jsonError('Not configured', 503)
  const authHeader = request.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ') || authHeader.slice(7) !== token) {
    return jsonError('Unauthorized', 401)
  }
  let body: { user_id?: unknown; credits?: unknown; source?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }
  const userId = typeof body.user_id === 'string' ? body.user_id : null
  const credits = typeof body.credits === 'number' ? Math.floor(body.credits) : null
  const source = typeof body.source === 'string' ? body.source : 'admin-grant'
  if (!userId || !credits || credits <= 0) return jsonError('user_id and positive credits required', 400)
  const id = `admin_grant_${nowSec()}_${Math.random().toString(36).slice(2, 8)}`
  await env.DB.prepare(
    `INSERT OR IGNORE INTO credit_ledger (id, user_id, type, credits, source, created_at) VALUES (?, ?, 'grant', ?, ?, ?)`
  ).bind(id, userId, credits, source, nowSec()).run()
  const balRow = await env.DB
    .prepare('SELECT SUM(credits) AS total FROM credit_ledger WHERE user_id = ?')
    .bind(userId).first<{ total: number | null }>()
  const newBalance = balRow?.total ?? 0
  return Response.json({ ok: true, granted: credits, new_balance: newBalance })
}

// ---- Admin: component gallery access check ----
// GET /api/admin/components-access
// Session-gated: returns 200 if the logged-in user is in ADMIN_USER_IDS,
// 404 otherwise (to not reveal the page exists).
function isAdmin(userId: string, env: Env): boolean {
  const ids = (env.ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return ids.includes(userId)
}

async function handleAdminComponentsAccess(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }
  return Response.json({ ok: true })
}

// ---- Admin: weblab dashboard (dispatch handler) ----
// Routes all /api/admin/weblabs/... requests after the isAdmin gate.
async function handleAdminWeblabsRoute(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session || !isAdmin(session.user.id, env)) {
    return new Response('Not Found', { status: 404 })
  }

  // Admin email from D1 (for audit rows).
  const adminUser = await env.DB
    .prepare('SELECT email FROM users WHERE id = ?')
    .bind(session.user.id)
    .first<{ email: string }>()
  const adminEmail = adminUser?.email ?? session.user.id

  const url = new URL(request.url)
  const path = url.pathname

  if (path === '/api/admin/weblabs' && request.method === 'GET') {
    return handleAdminWeblabsList(request, env)
  }

  const detailMatch = path.match(/^\/api\/admin\/weblabs\/([^/]+)$/)
  if (detailMatch && request.method === 'GET') {
    return handleAdminWeblabDetail(request, env, detailMatch[1])
  }

  const overrideMatch = path.match(/^\/api\/admin\/weblabs\/([^/]+)\/override$/)
  if (overrideMatch && request.method === 'POST') {
    return handleAdminWeblabOverride(request, env, overrideMatch[1], adminEmail)
  }

  const revokeMatch = path.match(/^\/api\/admin\/weblabs\/([^/]+)\/override\/(.+)$/)
  if (revokeMatch && request.method === 'DELETE') {
    return handleAdminWeblabRevokeOverride(request, env, revokeMatch[1], revokeMatch[2], adminEmail)
  }

  const rolloutMatch = path.match(/^\/api\/admin\/weblabs\/([^/]+)\/rollout$/)
  if (rolloutMatch && request.method === 'POST') {
    return handleAdminWeblabRollout(request, env, rolloutMatch[1], adminEmail)
  }

  return new Response('Not Found', { status: 404 })
}

// ---- TTS replay endpoint ----
// Lazy TTS for history turns that have no cached audio blob.
// Auth-gated: session must own the conversation that contains the message.
async function handleTTSReplay(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  // POST /api/tts — read params from JSON body.
  // Accepts { word, speed? } OR { message_id }.
  // Previously a GET; moved to POST so CSRF protection (Origin check on
  // non-GET requests) covers TTS generation and prevents resource draining
  // via crafted navigation links.
  let body: { word?: unknown; message_id?: unknown; speed?: unknown }
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  const messageId = typeof body.message_id === 'string' ? body.message_id : null
  const word = typeof body.word === 'string' ? body.word : null

  // TTS costs money per character: only accounts that can afford a turn, and
  // only up to the daily allowance.
  if (!(await preflightCheck(env.DB, session.user.id)).ok) return jsonError('out_of_credits', 402)
  const allowance = await takeTtsAllowance(env.DB, session.user.id)
  if (!allowance.allowed) return rateLimitResponse(allowance.retryAfterSeconds)

  // ---- Word pronunciation path ----
  // POST /api/tts { word: "<lemma-with-article>", speed?: 1.0 }
  // Speaks a German word (e.g. "fahren", "die Tüte") in Iris's voice.
  if (word !== null) {
    const text = word.trim()
    if (!text) return jsonError('word must not be empty', 400)
    if (text.length > 150) return jsonError('word too long', 400)
    // Optional speed for the SettingsPage sample; clamped to ElevenLabs range.
    const rawSpeed = typeof body.speed === 'number' ? body.speed : parseFloat(String(body.speed ?? '1.0'))
    const speed = isNaN(rawSpeed) ? 1.0 : Math.max(0.7, Math.min(1.2, rawSpeed))
    const character = getCharacter('iris')
    const voiceId = character?.voice_id ?? DEFAULT_VOICE_ID
    const ttsUrl = `${ELEVEN_API}/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`
    const ttsRes = await fetchWithRetry(ttsUrl, () => ({
      method: 'POST',
      headers: {
        'xi-api-key': env.ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: ELEVENLABS_TTS_MODEL,
        voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
      }),
    }))
    if (!ttsRes.ok || !ttsRes.body) {
      const body = await ttsRes.text().catch(() => '')
      console.error('[iris] word TTS upstream error:', ttsRes.status, body.slice(0, 200))
      return jsonError('TTS upstream error', 502)
    }
    return new Response(ttsRes.body, {
      headers: {
        'Content-Type': 'audio/mpeg',
        // no-store: speed is a variable parameter — cached audio at one speed
        // must not be served for a different speed (SettingsPage preview).
        'Cache-Control': 'no-store',
      },
    })
  }

  // ---- Message replay path ----
  if (!messageId) return jsonError('message_id or word required', 400)

  // Look up message — verify ownership via conversation join.
  const msg = await env.DB
    .prepare(
      `SELECT m.content, m.character
       FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
       WHERE m.id = ? AND c.user_id = ?`,
    )
    .bind(messageId, session.user.id)
    .first<{ content: string; character: string | null }>()

  if (!msg) return jsonError('Message not found', 404)

  // Extract plain text from content blocks if stored as JSON.
  let text = msg.content
  if (text.startsWith('[')) {
    try {
      const blocks = JSON.parse(text) as Array<{ type: string; text?: string }>
      text = blocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text as string)
        .join('')
    } catch {}
  }
  if (!text.trim()) return jsonError('No speakable text in message', 400)

  // Guard: skip JSON-shaped content (should never reach TTS)
  if (text.trimStart().startsWith('[') || text.trimStart().startsWith('{')) {
    return jsonError('Message content is not speakable text', 400)
  }

  const characterId = msg.character || 'iris'
  const character = getCharacter(characterId)
  const voiceId = character?.voice_id ?? DEFAULT_VOICE_ID

  const ttsUrl = `${ELEVEN_API}/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`
  const ttsRes = await fetchWithRetry(ttsUrl, () => ({
    method: 'POST',
    headers: {
      'xi-api-key': env.ELEVENLABS_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text,
      model_id: ELEVENLABS_TTS_MODEL,
      voice_settings: { stability: 0.5, similarity_boost: 0.75 },
    }),
  }))

  if (!ttsRes.ok || !ttsRes.body) {
    const body = await ttsRes.text().catch(() => '')
    console.error('[iris] TTS replay upstream error:', ttsRes.status, body.slice(0, 200))
    return jsonError('TTS upstream error', 502)
  }

  return new Response(ttsRes.body, {
    headers: {
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'private, max-age=300',
    },
  })
}

async function handleWordLookup(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url = new URL(request.url)
  const q = url.searchParams.get('q')
  const lang = url.searchParams.get('lang') || 'de'
  if (!q) return jsonError('missing q', 400)

  const result = await lookupWord(env.DB, env.ANTHROPIC_API_KEY, q, lang)

  // Lazy regen: entries cached before migration 0044 (commit e2a1674) have
  // example_de_2 = NULL because the old prompt never asked for a second example.
  // Fire-and-forget in the background — user gets the old entry now, fresh one
  // next open. After regen, example_de_2 is either a real sentence or ''
  // (sentinel), so this branch won't fire again for the same entry.
  if (!('error' in result) && result.example_de_2 == null) {
    ctx.waitUntil(
      regenStaleWordDefinition(env.DB, env.ANTHROPIC_API_KEY, result.lemma, lang),
    )
  }

  return Response.json(result)
}

async function handleWordForms(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url = new URL(request.url)
  const q = url.searchParams.get('q')
  const lang = url.searchParams.get('lang') || 'de'
  if (!q) return jsonError('missing q', 400)

  const forms = await getWordForms(env.DB, env.ANTHROPIC_API_KEY, q, lang)
  return Response.json(forms ?? null)
}

/** GET /api/study-list — returns [{lemma, gloss}] for the authenticated user. */
async function handleStudyListGet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const { results } = await env.DB
    .prepare(
      `SELECT lemma, gloss FROM user_study_list WHERE user_id = ? ORDER BY added_at DESC`,
    )
    .bind(session.user.id)
    .all<{ lemma: string; gloss: string | null }>()

  return Response.json({ success: true, words: results ?? [] })
}

/** POST /api/study-list — body { lemma, gloss } */
async function handleStudyListAdd(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  let body: { lemma?: string; gloss?: string }
  try { body = await request.json() as { lemma?: string; gloss?: string } } catch { return jsonError('invalid JSON', 400) }

  const { lemma, gloss } = body
  if (!lemma) return jsonError('lemma required', 400)
  if (!gloss) return jsonError('gloss required', 400)

  const stripped = lemma.trim().replace(/[.,!?;:"'()\[\]]/g, '')
  if (!stripped) return jsonError('lemma empty after normalization', 400)

  // Capitalise German nouns: check vocab_items for the POS.
  // If the word is a noun, the first letter must be uppercase regardless of
  // how Claude provided it.  This prevents "die tasse" being stored instead
  // of "die Tasse".
  const posRow = await env.DB
    .prepare(`SELECT pos FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1`)
    .bind(stripped.toLowerCase(), 'deu')
    .first<{ pos: string | null }>()

  let normalized: string
  if (posRow?.pos === 'noun') {
    // Capitalise every token (handles "das Essen", "die Bundesrepublik")
    normalized = stripped.toLowerCase()
      .split(' ')
      .map((t) => t.charAt(0).toUpperCase() + t.slice(1))
      .join(' ')
  } else {
    normalized = stripped.toLowerCase()
  }

  const now = Math.floor(Date.now() / 1000)
  const INSERT_PRIORITY = 0.65

  await env.DB
    .prepare(
      `INSERT INTO user_study_list
        (user_id, lemma, gloss, notes, base_priority, last_touched_at, added_at,
         uses_by_iris, uses_by_user, clarifications_requested)
       VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 0, 0)
       ON CONFLICT (user_id, lemma) DO UPDATE SET
         gloss = excluded.gloss,
         base_priority = MAX(user_study_list.base_priority, ?),
         last_touched_at = ?`,
    )
    .bind(session.user.id, normalized, gloss, INSERT_PRIORITY, now, now, INSERT_PRIORITY, now)
    .run()

  return Response.json({ success: true, action: 'added', lemma: normalized, gloss })
}

/** DELETE /api/study-list — body { lemma } */
async function handleStudyListRemove(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  let body: { lemma?: string }
  try { body = await request.json() as { lemma?: string } } catch { return jsonError('invalid JSON', 400) }

  const { lemma } = body
  if (!lemma) return jsonError('lemma required', 400)

  const normalized = lemma.trim().toLowerCase().replace(/[.,!?;:"'()\[\]]/g, '')

  const { meta } = await env.DB
    .prepare(`DELETE FROM user_study_list WHERE user_id = ? AND lemma = ?`)
    .bind(session.user.id, normalized)
    .run()

  return Response.json({
    success: meta.changes > 0,
    action: 'removed',
    lemma: normalized,
  })
}

// ---- Translate-swap endpoint ----

/** One entry in the word map returned by the translate-swap API. */
export interface WordMapEntry {
  english_word:            string        // exact English token (lowercase)
  german_word:             string        // German word used in this sentence
  german_form:             string        // dictionary / base form
  german_article:          string | null // der/die/das or null
  alternates:              string[]      // other German words that also fit (usually [])
  not_in_sentence:         boolean       // e.g. "Do" in "Do you want…"
  not_in_sentence_reason:  string | null
  hint:                    string | null // optional short grammar hint
}

export interface TranslateSwapResult {
  english:  string              // full English translation of the block
  word_map: WordMapEntry[] | null // null until Phase 2 (word map) completes
}

const TRANSLATE_SWAP_MODEL = 'claude-haiku-4-5'

/** Derive the translate-swap cache key from query params (same logic in both endpoints). */
async function translateSwapCacheKey(
  textParam: string | null,
  messageId: string | null,
  blockIdx: number,
): Promise<{ cacheKey: string; cacheBIdx: number }> {
  let cacheKey = messageId ?? ''
  let cacheBIdx = blockIdx
  if (textParam) {
    const enc = new TextEncoder().encode(textParam.slice(0, 2000))
    const hashBuf = await crypto.subtle.digest('SHA-256', enc)
    const hashHex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32)
    cacheKey = `t:${hashHex}`
    cacheBIdx = 0
  }
  return { cacheKey, cacheBIdx }
}

/** Debit credits for a translate-swap model call. */
async function debitTranslateSwapCredits(
  env: Env,
  userId: string,
  lang: string,
  inputTokens: number,
  outputTokens: number,
  source: 'translation' | 'word-map',
): Promise<void> {
  const haikuInputPerM  = 0.80   // claude-haiku-4-5 input $/M
  const haikuOutputPerM = 4.00   // claude-haiku-4-5 output $/M
  const totalUsd =
    (inputTokens  * haikuInputPerM  / 1_000_000) +
    (outputTokens * haikuOutputPerM / 1_000_000)
  const MARKUP_RATIO    = 3.0
  const CREDITS_PER_USD = 100
  const credits = Math.max(1, Math.round(totalUsd * MARKUP_RATIO * CREDITS_PER_USD))
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO turn_usage
      (id, user_id, conversation_id, language, claude_model,
       claude_input_tokens, claude_output_tokens,
       tts_chars, tts_model, stt_seconds, stt_model,
       provider_cost_microdollars, credits_charged, created_at)
      VALUES (?, ?, NULL, ?, ?, ?, ?, 0, NULL, 0, NULL, ?, ?, ?)`)
      .bind(
        newId(), userId, lang, TRANSLATE_SWAP_MODEL,
        inputTokens, outputTokens,
        Math.round(totalUsd * 1_000_000), credits, nowSec(),
      ),
    env.DB.prepare(`INSERT INTO credit_ledger (id, user_id, type, source, credits, created_at) VALUES (?, ?, 'debit', ?, ?, ?)`)
      .bind(newId(), userId, source, -credits, nowSec()),
  ]).catch((err) => console.warn('[iris] translate-swap billing failed:', err))
}

/** Phase 2: generate word map for a block and store it in cache. */
async function generateAndCacheWordMap(
  cacheKey: string,
  cacheBIdx: number,
  blockText: string,
  lang: string,
  userId: string,
  env: Env,
): Promise<void> {
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const wordMapPrompt = `You are a ${lang === 'de' ? 'German-English' : 'translation'} word-map assistant for language learners.
Given an English sentence (already translated from the original) and the original text,
produce a compact word map. Return ONLY valid JSON — no markdown fences.

Original ${lang === 'de' ? 'German' : lang}: "${blockText.replace(/"/g, '\\"')}"

Return JSON: { "word_map": [ { "english_word": string, "german_word": string, "german_form": string, "german_article": string|null, "alternates": string[], "not_in_sentence": boolean, "not_in_sentence_reason": string|null } ] }

Rules:
- Include only content words (nouns, verbs, adjectives, adverbs). Skip: articles, prepositions, conjunctions, pronouns without a direct counterpart.
- "alternates": [] unless a genuinely different German word fits the same slot. Max 2.
- "not_in_sentence_reason": max 8 words, only when not_in_sentence is true.
- No "hint" field.
- Respond ONLY with the JSON object.`

  try {
    const resp = await anthropic.messages.create({
      model: TRANSLATE_SWAP_MODEL,
      max_tokens: 1200,
      messages: [{ role: 'user', content: wordMapPrompt }],
    })
    const inputTokens  = resp.usage.input_tokens
    const outputTokens = resp.usage.output_tokens
    let raw = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
    raw = raw.replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```\s*$/, '').trim()
    if (!raw.startsWith('{')) {
      const idx = raw.indexOf('{')
      if (idx >= 0) raw = raw.slice(idx)
    }
    const lastBrace = raw.lastIndexOf('}')
    if (lastBrace >= 0 && lastBrace < raw.length - 1) raw = raw.slice(0, lastBrace + 1)
    const parsed = JSON.parse(raw) as { word_map: WordMapEntry[] }

    // Update only word_map; preserve existing translation row.
    await env.DB
      .prepare('UPDATE translate_swap_cache SET word_map = ? WHERE message_id = ? AND block_index = ?')
      .bind(JSON.stringify(parsed.word_map), cacheKey, cacheBIdx)
      .run()
      .catch((err) => console.warn('[iris] word-map cache write failed:', err))

    await debitTranslateSwapCredits(env, userId, lang, inputTokens, outputTokens, 'word-map')
  } catch (err) {
    console.error('[iris] word-map background generation failed:', err instanceof Error ? err.message : String(err))
  }
}

async function handleTranslateSwap(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url        = new URL(request.url)
  const messageId  = url.searchParams.get('message_id')
  const blockIdx   = parseInt(url.searchParams.get('block_index') ?? '0', 10)
  const lang       = url.searchParams.get('lang') || 'de'
  // `text` param: when provided, skip D1 message lookup and translate this text
  // directly. Enables paragraph-level translation from the client without
  // requiring a stable message_id+block_index.
  const textParam  = url.searchParams.get('text')

  if (!messageId && !textParam) return jsonError('missing message_id or text', 400)
  if (isNaN(blockIdx) || blockIdx < 0) return jsonError('invalid block_index', 400)

  const { cacheKey, cacheBIdx } = await translateSwapCacheKey(textParam, messageId, blockIdx)

  // 1. Check D1 cache first.
  const cached = await env.DB
    .prepare('SELECT translation, word_map FROM translate_swap_cache WHERE message_id = ? AND block_index = ?')
    .bind(cacheKey, cacheBIdx)
    .first<{ translation: string; word_map: string | null }>()
  if (cached) {
    if (cached.word_map !== null) {
      // Full cache hit — both phases done.
      return Response.json({
        english: cached.translation,
        word_map: JSON.parse(cached.word_map),
      } satisfies TranslateSwapResult)
    }
    // Phase 1 cached, Phase 2 pending — kick off background word-map generation
    // and return Phase 1 result immediately so the client shows English fast.
    const blockText = textParam ?? cached.translation
    ctx.waitUntil(
      generateAndCacheWordMap(cacheKey, cacheBIdx, blockText, lang, session.user.id, env)
    )
    return Response.json({ english: cached.translation, word_map: null } satisfies TranslateSwapResult)
  }

  // 2. Determine blockText.
  //    When textParam is supplied, use it directly.
  //    Otherwise load from the messages table (verify ownership via conversation).
  let blockText: string | null = textParam ?? null

  if (!blockText) {
    const msgRow = await env.DB
      .prepare(
        `SELECT m.content FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.id = ? AND c.user_id = ?`,
      )
      .bind(messageId, session.user.id)
      .first<{ content: string }>()

    if (!msgRow) return jsonError('message not found', 404)

    // Extract the text block at blockIdx.
    if (msgRow.content.startsWith('[')) {
      try {
        const blocks = JSON.parse(msgRow.content) as ContentBlock[]
        let textIdx = 0
        for (const b of blocks) {
          if (b.type === 'text') {
            if (textIdx === blockIdx) { blockText = b.text; break }
            textIdx++
          }
        }
      } catch { /* fall through to error below */ }
    } else if (blockIdx === 0) {
      blockText = msgRow.content
    }
  }

  if (!blockText?.trim()) return jsonError('block not found', 404)

  // 3. Phase 1: translation-only — lean prompt, ~40 output tokens, returns in ~1 s.
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const translationSystemPrompt =
    `You are a ${lang === 'de' ? 'German-English' : 'translation'} translator. Return only the English translation of the input text. No explanations, no JSON, just the translated text.`
  const translationUserPrompt = `Translate to English:\n\n${blockText}`

  let english = ''
  let inputTokens = 0
  let outputTokens = 0
  try {
    const resp = await anthropic.messages.create({
      model: TRANSLATE_SWAP_MODEL,
      max_tokens: 512,
      system: translationSystemPrompt,
      messages: [{ role: 'user', content: translationUserPrompt }],
    })
    inputTokens  = resp.usage.input_tokens
    outputTokens = resp.usage.output_tokens
    english = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    console.error('[iris] translate-swap Phase 1 failed:', detail)
    return jsonError(`translation failed: ${detail.slice(0, 120)}`, 502)
  }

  if (!english) return jsonError('translation returned empty', 502)

  // 4. Cache Phase 1 (word_map = NULL — Phase 2 will fill it in).
  await env.DB
    .prepare(
      'INSERT OR REPLACE INTO translate_swap_cache (message_id, block_index, translation, word_map, created_at) VALUES (?, ?, ?, NULL, ?)',
    )
    .bind(cacheKey, cacheBIdx, english, nowSec())
    .run()
    .catch((err) => console.warn('[iris] translate-swap Phase 1 cache write failed:', err))

  // 5. Debit credits for Phase 1 call.
  await debitTranslateSwapCredits(env, session.user.id, lang, inputTokens, outputTokens, 'translation')

  // 6. Fire Phase 2 (word map) in background — does not block the response.
  ctx.waitUntil(
    generateAndCacheWordMap(cacheKey, cacheBIdx, blockText, lang, session.user.id, env)
  )

  return Response.json({ english, word_map: null } satisfies TranslateSwapResult)
}

/** GET /api/translate-swap/word-map — returns the word map for an already-translated block.
 * If Phase 2 hasn't completed yet, generates it synchronously and caches it.
 * Client fires this immediately after a Phase 1 response to pick up the word map
 * when it arrives (usually within 2–4 s via the background waitUntil). */
async function handleTranslateSwapWordMap(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url       = new URL(request.url)
  const messageId = url.searchParams.get('message_id')
  const blockIdx  = parseInt(url.searchParams.get('block_index') ?? '0', 10)
  const lang      = url.searchParams.get('lang') || 'de'
  const textParam = url.searchParams.get('text')

  if (!messageId && !textParam) return jsonError('missing message_id or text', 400)
  if (isNaN(blockIdx) || blockIdx < 0) return jsonError('invalid block_index', 400)

  const { cacheKey, cacheBIdx } = await translateSwapCacheKey(textParam, messageId, blockIdx)

  // Check cache — may already have word_map from background generation.
  const cached = await env.DB
    .prepare('SELECT translation, word_map FROM translate_swap_cache WHERE message_id = ? AND block_index = ?')
    .bind(cacheKey, cacheBIdx)
    .first<{ translation: string; word_map: string | null }>()

  if (cached?.word_map !== null && cached?.word_map !== undefined) {
    return Response.json({ word_map: JSON.parse(cached.word_map) })
  }

  // Not ready yet — generate synchronously (Phase 2 may still be running in background).
  // textParam is always supplied by the client so we always have blockText.
  const blockText = textParam ?? cached?.translation ?? null
  if (!blockText?.trim()) return jsonError('block not found — fetch translation first', 404)

  await generateAndCacheWordMap(cacheKey, cacheBIdx, blockText, lang, session.user.id, env)

  // Read back what we just wrote.
  const fresh = await env.DB
    .prepare('SELECT word_map FROM translate_swap_cache WHERE message_id = ? AND block_index = ?')
    .bind(cacheKey, cacheBIdx)
    .first<{ word_map: string | null }>()

  if (!fresh?.word_map) return jsonError('word map generation failed', 502)
  return Response.json({ word_map: JSON.parse(fresh.word_map) })
}

// ---- Quiz history endpoints ----

async function handleListQuizzes(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url = new URL(request.url)
  const language = url.searchParams.get('language')
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10))
  const limit = 20
  const offset = (page - 1) * limit

  type AttemptRow = {
    id: string
    language: string
    topic: string | null
    cefr_level: string | null
    started_at: number
    completed_at: number
    score_correct: number
    score_total: number
    created_at: number
  }

  let result: { results: AttemptRow[] }
  if (language) {
    result = await env.DB
      .prepare(
        `SELECT id, language, topic, cefr_level, started_at, completed_at,
                score_correct, score_total, created_at
         FROM quiz_attempts
         WHERE user_id = ? AND language = ?
         ORDER BY completed_at DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(session.user.id, language, limit, offset)
      .all<AttemptRow>()
  } else {
    result = await env.DB
      .prepare(
        `SELECT id, language, topic, cefr_level, started_at, completed_at,
                score_correct, score_total, created_at
         FROM quiz_attempts
         WHERE user_id = ?
         ORDER BY completed_at DESC
         LIMIT ? OFFSET ?`,
      )
      .bind(session.user.id, limit, offset)
      .all<AttemptRow>()
  }

  return Response.json({ attempts: result.results ?? [], page })
}

async function handleGetQuiz(
  request: Request,
  env: Env,
  attemptId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const attempt = await env.DB
    .prepare(
      `SELECT id, language, topic, title, cefr_level, started_at, completed_at,
              score_correct, score_total, created_at, items_json
       FROM quiz_attempts
       WHERE id = ? AND user_id = ?`,
    )
    .bind(attemptId, session.user.id)
    .first<{
      id: string
      language: string
      topic: string | null
      title: string | null
      cefr_level: string | null
      started_at: number
      completed_at: number
      score_correct: number
      score_total: number
      created_at: number
      items_json: string | null
    }>()

  if (!attempt) return jsonError('not found', 404)

  const answers = await env.DB
    .prepare(
      `SELECT id, question_index, prompt, expected, user_answer,
              correct, lemma, answered_at
       FROM quiz_answers
       WHERE attempt_id = ?
       ORDER BY question_index ASC`,
    )
    .bind(attemptId)
    .all<{
      id: string
      question_index: number
      prompt: string
      expected: string
      user_answer: string | null
      correct: number
      lemma: string | null
      answered_at: number
    }>()

  // Parse items_json into typed results for the UI; strip the raw column.
  let items: GeneratedQuizItemResult[] | null = null
  if (attempt.items_json) {
    try { items = JSON.parse(attempt.items_json) as GeneratedQuizItemResult[] } catch { /* ignore */ }
  }
  const { items_json: _stripped, ...attemptOut } = attempt
  return Response.json({ attempt: attemptOut, answers: answers.results ?? [], items })
}

// Return all quiz attempts linked to a widget (source_widget_id = widgetId),
// newest first. Used by the in-chat "View all results" panel.
async function handleWidgetAttempts(
  request: Request,
  env: Env,
  widgetId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const rows = await env.DB
    .prepare(
      `SELECT id, topic, title, cefr_level, started_at, completed_at,
              score_correct, score_total, created_at
       FROM quiz_attempts
       WHERE source_widget_id = ? AND user_id = ?
       ORDER BY completed_at DESC
       LIMIT 50`,
    )
    .bind(widgetId, session.user.id)
    .all<{
      id: string
      topic: string | null
      title: string | null
      cefr_level: string | null
      started_at: number
      completed_at: number
      score_correct: number
      score_total: number
      created_at: number
    }>()

  return Response.json({ attempts: rows.results ?? [] })
}

// Save a client-side retake result to quiz_attempts (no server-side
// re-grading). The client already has the full result list from client-
// side scoring; we store it verbatim so it's retrievable later.
async function handleWidgetRetakeSave(
  request: Request,
  env: Env,
  widgetId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  type RetakeSaveBody = {
    title?: string
    topic?: string
    cefr_level?: string
    language?: string
    items?: GeneratedQuizItemResult[]
    started_at?: number
  }

  let body: RetakeSaveBody
  try { body = await request.json() as RetakeSaveBody } catch {
    return jsonError('Invalid JSON', 400)
  }

  const language = typeof body.language === 'string' ? body.language : null
  if (!language) return jsonError('language required', 400)

  const items = Array.isArray(body.items) ? body.items as GeneratedQuizItemResult[] : []
  const correctCount = items.filter((r) => r.correct).length
  const startedAt = typeof body.started_at === 'number' ? body.started_at : nowSec()
  const attemptId = newId()
  const now = nowSec()

  await env.DB
    .prepare(
      `INSERT INTO quiz_attempts
         (id, user_id, language, source, topic, cefr_level,
          started_at, completed_at, score_correct, score_total, created_at,
          title, items_json, source_widget_id)
       VALUES (?, ?, ?, 'retake_client', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      attemptId,
      session.user.id,
      language,
      body.topic ?? null,
      body.cefr_level ?? 'A2',
      startedAt,
      now,
      correctCount,
      items.length,
      now,
      body.title ?? null,
      items.length > 0 ? JSON.stringify(items) : null,
      widgetId,
    )
    .run()

  return Response.json({ attempt_id: attemptId, score: correctCount, total: items.length })
}

// ---- Billing routes ----

function parseFilter(raw: string | null): BillingActivityFilter {
  if (raw === 'use' || raw === 'top') return raw
  return 'all'
}

async function handleBilling(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const url = new URL(request.url)
  const filter = parseFilter(url.searchParams.get('filter'))
  const [data, apple] = await Promise.all([
    getBillingPageData(env.DB, session.user.id, { filter }),
    appleBillingInfo(env, session.user.id),
  ])
  return Response.json({ ...data, apple })
}

async function handleBillingActivity(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const url = new URL(request.url)
  const filter = parseFilter(url.searchParams.get('filter'))
  const cursorRaw = url.searchParams.get('cursor')
  const cursor = cursorRaw ? parseInt(cursorRaw, 10) : undefined
  if (cursor !== undefined && isNaN(cursor)) return jsonError('invalid cursor', 400)
  const result = await getActivityPage(env.DB, session.user.id, cursor, filter)
  return Response.json(result)
}

async function handleBillingCheckout(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  if (!env.STRIPE_SECRET_KEY) return jsonError('Billing not configured', 503)

  let body: { pack?: unknown; amount?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const origin = new URL(request.url).origin
  const successUrl = `${origin}/billing?success=1`
  const cancelUrl  = `${origin}/billing?cancel=1`

  let pack: PackId | 'custom'
  let amountCents: number | undefined

  if (body.pack === 'custom') {
    pack = 'custom'
    const dollars = typeof body.amount === 'number' ? body.amount : parseFloat(String(body.amount ?? ''))
    if (isNaN(dollars)) return jsonError('amount must be a number', 400)
    amountCents = Math.round(dollars * 100)
    if (amountCents < CUSTOM_MIN_CENTS || amountCents > CUSTOM_MAX_CENTS) {
      return jsonError(`amount must be between $${CUSTOM_MIN_CENTS / 100} and $${CUSTOM_MAX_CENTS / 100}`, 400)
    }
  } else if (typeof body.pack === 'string' && body.pack in PACKS) {
    pack = body.pack as PackId
  } else {
    return jsonError('pack must be one of: pack_1000, pack_2500, pack_5000, custom', 400)
  }

  try {
    const { url: checkoutUrl } = await createCheckoutSession(
      env, pack, session.user.id, amountCents, successUrl, cancelUrl,
    )
    return Response.json({ url: checkoutUrl })
  } catch (err) {
    console.error('[iris] billing checkout error:', err)
    return jsonError('Failed to create checkout session', 502)
  }
}

async function handleBillingAppleRedeem(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  return handleAppleRedeem(env, session.user.id, request)
}

async function handleBillingWebhook(request: Request, env: Env): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) return jsonError('Webhook not configured', 503)

  const sig = request.headers.get('stripe-signature')
  if (!sig) return jsonError('Missing stripe-signature', 400)

  const rawBody = await request.text()
  try {
    await handleStripeWebhook(env, rawBody, sig)
    return Response.json({ received: true })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[iris] webhook error:', msg)
    if (msg.includes('signature')) return new Response('Webhook signature invalid', { status: 400 })
    return new Response('Webhook processing error', { status: 500 })
  }
}

// Row type for widget_sessions D1 table.
interface WidgetSessionRow {
  id: string
  conversation_id: string
  message_id: string
  type: string
  content: string
  status: 'in_progress' | 'finished' | 'abandoned'
  position: number
  current_item: number
  running_score: number | null
  score: number | null
  created_at: number
  finished_at: number | null
}

/** Grade one item from any widget session type. Returns null when grading is
 *  not applicable (definition, freeform) or on failure. */
async function gradeWidgetItem(
  sessionType: string,
  content: Record<string, unknown>,
  itemIndex: number,
  answer: unknown,
  anthropic: Anthropic,
): Promise<{ isCorrect: boolean | null; gradingData: Record<string, unknown> | null }> {
  try {
    if (sessionType === 'flashcard-matching') {
      const cards = content.cards as Array<{ card_id: string; options?: string[] }>
      const correctMap = content.correct_map as Record<
        string,
        { correct_index: number; correct_answer?: string; valid_answers?: string[] }
      >
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const ans = answer as { selected_index?: number }
      if (typeof ans?.selected_index !== 'number') return { isCorrect: null, gradingData: null }
      const info = correctMap[card.card_id]
      if (!info) return { isCorrect: null, gradingData: null }
      // Fast path: exact index match (most common).
      if (ans.selected_index === (info.correct_index ?? -2)) return { isCorrect: true, gradingData: null }
      // Synonym path: check if the selected option text is in valid_answers.
      // This catches cases where a distractor was also a valid translation
      // (e.g. wenig → "few" vs "little", falsch → "false" vs "wrong").
      const validAnswers = info.valid_answers
      if (validAnswers && validAnswers.length > 1) {
        const selectedOption = card.options?.[ans.selected_index]
        if (selectedOption) {
          const isCorrect = validAnswers.some(
            (va) => va.toLowerCase().trim() === selectedOption.toLowerCase().trim()
          )
          return { isCorrect, gradingData: null }
        }
      }
      return { isCorrect: false, gradingData: null }
    }
    if (sessionType === 'gender-pick') {
      const cards = content.cards as Array<{ card_id: string }>
      const correctMap = content.correct_map as Record<string, { article: string }>
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const ans = answer as { selected_article?: string }
      if (!ans?.selected_article) return { isCorrect: null, gradingData: null }
      return { isCorrect: ans.selected_article === correctMap[card.card_id]?.article, gradingData: null }
    }
    if (sessionType === 'fill-blank') {
      const cards = content.cards as Array<{ card_id: string }>
      const serverState = content.server_state as Record<string, { expected: string }>
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const expected = serverState?.[card.card_id]?.expected
      if (!expected) return { isCorrect: null, gradingData: null }
      const typed = (answer as { typed_answer?: string })?.typed_answer ?? ''
      return { isCorrect: normalizeGerman(typed) === normalizeGerman(expected), gradingData: null }
    }
    if (sessionType === 'generated-quiz') {
      const specs = content.specs as QuizItemSpec[]
      const spec = specs?.[itemIndex]
      if (!spec) return { isCorrect: null, gradingData: null }
      const result = await gradeItemAsync(
        spec,
        answer as GeneratedQuizItemAnswer | undefined,
        anthropic,
      )
      // Persist the full grading result so buildWidgetResult can reconstruct it
      const gradingData: Record<string, unknown> = {
        verdict: result.correct ? 'correct' : (result as { almost?: boolean }).almost ? 'almost' : 'wrong',
        feedback: (result as { feedback?: string }).feedback ?? null,
      }
      if (result.kind === 'fill-blank' || result.kind === 'freeform') {
        if (result.wrong_token_start !== undefined) gradingData.wrong_token_start = result.wrong_token_start
        if (result.wrong_token_end !== undefined) gradingData.wrong_token_end = result.wrong_token_end
        if (result.replacement) gradingData.replacement = result.replacement
        if (result.reason) gradingData.reason = result.reason
      }
      if (result.kind === 'translate') {
        if (result.wrong_token_start !== undefined) gradingData.wrong_token_start = result.wrong_token_start
        if (result.wrong_token_end !== undefined) gradingData.wrong_token_end = result.wrong_token_end
        if (result.replacement) gradingData.replacement = result.replacement
        if (result.reason) gradingData.reason = result.reason
        if (result.also_correct) gradingData.also_correct = result.also_correct
      }
      return { isCorrect: result.correct, gradingData }
    }
    if (sessionType === 'flashcard-freeform') {
      const correctAnswer = content.correct_answer as string
      if (!correctAnswer) return { isCorrect: null, gradingData: null }
      const typed = (answer as { typed_answer?: string })?.typed_answer ?? ''
      const u = typed.toLowerCase().trim()
      const e = correctAnswer.toLowerCase().trim()
      return { isCorrect: u === e || u.includes(e) || e.includes(u), gradingData: null }
    }
    // definition: no programmatic grading
    return { isCorrect: null, gradingData: null }
  } catch {
    return { isCorrect: null, gradingData: null }
  }
}

/** Compute final score (fraction correct) from stored widget_answers rows. */
async function computeFinalScore(
  db: D1Database,
  widgetId: string,
): Promise<number | null> {
  const result = await db
    .prepare(
      `SELECT CAST(SUM(is_correct) AS REAL) / NULLIF(COUNT(is_correct), 0) AS score
       FROM widget_answers WHERE widget_session_id = ? AND is_correct IS NOT NULL`,
    )
    .bind(widgetId)
    .first<{ score: number | null }>()
  return result?.score ?? null
}

/** Build the widget_result payload to send to the client after widget_finish.
 *  Returns a plain object ready for JSON.stringify / send(). */
async function buildWidgetResult(
  db: D1Database,
  session: WidgetSessionRow,
  finalScore: number | null,
): Promise<Record<string, unknown>> {
  const content = JSON.parse(session.content) as Record<string, unknown>
  const answersRes = await db
    .prepare(
      `SELECT item_index, answer, is_correct, grading_data
       FROM widget_answers WHERE widget_session_id = ? ORDER BY item_index ASC`,
    )
    .bind(session.id)
    .all<{ item_index: number; answer: string; is_correct: number | null; grading_data: string | null }>()
  const savedAnswers = (answersRes.results || []).map((a) => ({
    item_index: a.item_index,
    answer: JSON.parse(a.answer) as unknown,
    is_correct: a.is_correct === null ? null : a.is_correct === 1,
    grading_data: a.grading_data ? JSON.parse(a.grading_data) as Record<string, unknown> : null,
  }))

  // base omits score intentionally — each branch computes correctCount (integer)
  // and sets score to that count. widget_sessions.score stays as the 0.0-1.0
  // fraction (per design doc §2); widget_result.score is always a correct-item
  // count so the UI renders "9 / 10" and the debrief hears "9".
  const base = {
    type: 'widget_result',
    widget_id: session.id,
  }

  if (session.type === 'flashcard-matching') {
    const cards = content.cards as Array<{ card_id: string; word: string; options: string[] }>
    const correctMap = content.correct_map as Record<
      string,
      { correct_index: number; correct_answer: string }
    >
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const selectedIndex = (saved?.answer as { selected_index?: number })?.selected_index ?? -1
      return {
        card_id: card.card_id,
        word: card.word,
        correct_answer: correctMap[card.card_id]?.correct_answer ?? '',
        correct_index: correctMap[card.card_id]?.correct_index ?? 0,
        selected_index: selectedIndex,
        correct: saved?.is_correct ?? false,
      }
    })
    const correctCount = cardResults.filter((c) => c.correct).length
    return { ...base, widget_type: 'flashcard-matching', score: correctCount, total: cards.length, cards: cardResults }
  }

  if (session.type === 'gender-pick') {
    const cards = content.cards as Array<{ card_id: string; noun: string }>
    const correctMap = content.correct_map as Record<string, { article: string }>
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const selectedArticle =
        (saved?.answer as { selected_article?: string })?.selected_article ?? 'der'
      return {
        card_id: card.card_id,
        noun: card.noun,
        correct_article: correctMap[card.card_id]?.article ?? 'der',
        selected_article: selectedArticle,
        correct: saved?.is_correct ?? false,
      }
    })
    const correctCount = cardResults.filter((c) => c.correct).length
    return { ...base, widget_type: 'gender-pick', score: correctCount, total: cards.length, cards: cardResults }
  }

  if (session.type === 'fill-blank') {
    const cards = content.cards as Array<{ card_id: string; sentence: string; translation?: string }>
    const serverState = content.server_state as Record<string, { expected: string }>
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const typedAnswer = (saved?.answer as { typed_answer?: string })?.typed_answer ?? ''
      return {
        card_id: card.card_id,
        sentence: card.sentence,
        expected: serverState?.[card.card_id]?.expected ?? '',
        typed_answer: typedAnswer,
        correct: saved?.is_correct ?? false,
        translation: card.translation,
      }
    })
    const correctCount = cardResults.filter((c) => c.correct).length
    return { ...base, widget_type: 'fill-blank', score: correctCount, total: cards.length, cards: cardResults }
  }

  if (session.type === 'definition') {
    const cards = content.cards as Array<{ card_id: string; word: string }>
    const serverStateArr = content.server_state as Array<{
      card_id: string
      expected_meaning: string
    }>
    const stateMap = Object.fromEntries(
      (serverStateArr || []).map((s) => [s.card_id, s.expected_meaning]),
    )
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const userAnswer = (saved?.answer as { answer?: string })?.answer ?? ''
      return {
        card_id: card.card_id,
        word: card.word,
        user_answer: userAnswer,
        expected_meaning: stateMap[card.card_id] ?? '',
        correct: saved?.is_correct ?? false,
        feedback: '',
      }
    })
    const correctCount = cardResults.filter((c) => c.correct).length
    return { ...base, widget_type: 'definition', score: correctCount, total: cards.length, cards: cardResults }
  }

  if (session.type === 'flashcard-freeform') {
    const word = content.word as string
    const correctAnswer = content.correct_answer as string
    const saved = savedAnswers[0]
    const userAnswer = (saved?.answer as { typed_answer?: string })?.typed_answer ?? ''
    const isCorrect = saved?.is_correct ?? false
    return {
      ...base,
      widget_type: 'flashcard-freeform',
      score: isCorrect ? 1 : 0,
      total: 1,
      word,
      correct_answer: correctAnswer,
      user_answer: userAnswer,
      correct: isCorrect,
      grading_method: 'exact',
    }
  }

  if (session.type === 'generated-quiz') {
    const specs = content.specs as QuizItemSpec[]
    const items = (specs || []).map((spec, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const ans = saved?.answer as GeneratedQuizItemAnswer | undefined
      const isCorrect = saved?.is_correct ?? false
      const gd = saved?.grading_data ?? null
      const verdict = gd?.verdict as string | undefined
      const isAlmost = verdict === 'almost'
      if (spec.kind === 'multiple-choice') {
        const selectedIndex =
          ans && ans.kind === 'multiple-choice' ? ans.selected_index : -1
        return {
          item_id: spec.item_id,
          kind: 'multiple-choice',
          prompt: spec.prompt,
          options: spec.options,
          correct_index: spec.correct_index,
          selected_index: selectedIndex,
          correct: isCorrect,
          explanation: spec.explanation,
        }
      }
      if (spec.kind === 'fill-blank') {
        const typedAnswer = ans && ans.kind === 'fill-blank' ? ans.typed_answer : ''
        return {
          item_id: spec.item_id,
          kind: 'fill-blank',
          sentence: spec.sentence,
          expected: spec.expected,
          typed_answer: typedAnswer,
          correct: isCorrect,
          almost: isAlmost || undefined,
          feedback: (gd?.feedback as string | undefined) || undefined,
          wrong_token_start: gd?.wrong_token_start as number | undefined,
          wrong_token_end: gd?.wrong_token_end as number | undefined,
          replacement: gd?.replacement as string | undefined,
          reason: gd?.reason as string | undefined,
          translation: (spec as { translation?: string }).translation,
        }
      }
      if (spec.kind === 'gender-pick') {
        const selectedArticle =
          ans && ans.kind === 'gender-pick' ? ans.selected_article : null
        return {
          item_id: spec.item_id,
          kind: 'gender-pick',
          noun: spec.noun,
          correct_article: spec.correct_article,
          selected_article: selectedArticle,
          correct: isCorrect,
        }
      }
      if (spec.kind === 'translate') {
        const typedAnswer = ans && ans.kind === 'translate' ? ans.typed_answer : ''
        return {
          item_id: spec.item_id,
          kind: 'translate',
          direction: spec.direction,
          source: spec.source,
          reference: spec.reference,
          typed_answer: typedAnswer,
          correct: isCorrect,
          almost: isAlmost || undefined,
          feedback: (gd?.feedback as string | undefined) || undefined,
          wrong_token_start: gd?.wrong_token_start as number | undefined,
          wrong_token_end: gd?.wrong_token_end as number | undefined,
          replacement: gd?.replacement as string | undefined,
          reason: gd?.reason as string | undefined,
          also_correct: (gd?.also_correct as string | undefined) || undefined,
        }
      }
      // freeform
      const typedAnswer = ans && ans.kind === 'freeform' ? ans.typed_answer : ''
      return {
        item_id: spec.item_id,
        kind: 'freeform',
        prompt: spec.prompt,
        expected: spec.expected,
        typed_answer: typedAnswer,
        correct: isCorrect,
        almost: isAlmost || undefined,
        feedback: (gd?.feedback as string | undefined) || undefined,
        wrong_token_start: gd?.wrong_token_start as number | undefined,
        wrong_token_end: gd?.wrong_token_end as number | undefined,
        replacement: gd?.replacement as string | undefined,
        reason: gd?.reason as string | undefined,
      }
    })
    const correctCount = items.filter((it) => it.correct).length
    return {
      ...base,
      widget_type: 'generated-quiz',
      score: correctCount,
      total: items.length,
      items,
    }
  }

  return { ...base, total: 0 }
}

// ---- Progress routes ----

const BADGE_TIER_NUM: Record<string, number> = {
  grey: 0, bronze: 1, silver: 2, gold: 3, diamond: 4, platinum: 5,
}

async function handleProgress(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  const url = new URL(request.url)
  const language = url.searchParams.get('language') || 'deu'
  const isGerman = language === 'deu'
  const now = nowSec()

  // Run overview queries in parallel
  const [upRow, ptsRow, dueCount, curLessonRow, activeBadges] = await Promise.all([
    env.DB.prepare('SELECT level, xp_current, xp_to_next_level FROM user_progress WHERE user_id = ?')
      .bind(userId).first<{ level: number; xp_current: number; xp_to_next_level: number }>(),
    env.DB.prepare('SELECT current_balance FROM user_points WHERE user_id = ?')
      .bind(userId).first<{ current_balance: number }>(),
    env.DB.prepare(
      'SELECT COUNT(*) as cnt FROM user_vocab_progress WHERE user_id = ? AND due_at IS NOT NULL AND due_at <= ?',
    ).bind(userId, now).first<{ cnt: number }>(),
    env.DB.prepare(
      `SELECT l.cefr_level, l.theme, ulp.accuracy
       FROM user_lesson_progress ulp
       JOIN lessons l ON l.id = ulp.lesson_id
       WHERE ulp.user_id = ? AND l.language = ? AND l.is_published = 1
       ORDER BY ulp.started_at DESC LIMIT 1`,
    ).bind(userId, language).first<{ cefr_level: string; theme: string | null; accuracy: number | null }>(),
    env.DB.prepare(
      `SELECT skill, tier FROM user_badges WHERE user_id = ? GROUP BY skill ORDER BY MAX(unlocked_at) DESC LIMIT 10`,
    ).bind(userId).all<{ skill: string; tier: string }>(),
  ])

  // Active quest from most recent session
  const activeQuestRow = await env.DB.prepare(
    `SELECT q.name_en, c.name as char_name
     FROM sessions s
     JOIN quests q ON q.id = s.active_quest
     JOIN characters c ON c.id = q.character_id
     WHERE s.user_id = ? AND s.active_quest IS NOT NULL
     ORDER BY s.created_at DESC LIMIT 1`,
  ).bind(userId).first<{ name_en: string; char_name: string }>()

  // Vocab queries in parallel
  const [weakest, strongest, dueWords, studyWords] = await Promise.all([
    env.DB.prepare(
      `SELECT vm.lemma, COALESCE(wd.gloss, '') as gloss,
              CAST(ROUND(vm.mastery_level * 100) AS INTEGER) as pct
       FROM vocab_mastery vm
       LEFT JOIN word_definitions wd ON wd.lemma = vm.lemma AND wd.target_lang_code = ?
       WHERE vm.user_id = ? AND vm.language = ?
       ORDER BY vm.mastery_level ASC LIMIT 20`,
    ).bind(language, userId, language).all<{ lemma: string; gloss: string; pct: number }>(),
    env.DB.prepare(
      `SELECT vm.lemma, COALESCE(wd.gloss, '') as gloss,
              CAST(ROUND(vm.mastery_level * 100) AS INTEGER) as pct
       FROM vocab_mastery vm
       LEFT JOIN word_definitions wd ON wd.lemma = vm.lemma AND wd.target_lang_code = ?
       WHERE vm.user_id = ? AND vm.language = ?
       ORDER BY vm.mastery_level DESC LIMIT 20`,
    ).bind(language, userId, language).all<{ lemma: string; gloss: string; pct: number }>(),
    env.DB.prepare(
      `SELECT vi.lemma, COALESCE(wd.gloss, '') as gloss,
              CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct
       FROM user_vocab_progress uvp
       JOIN vocab_items vi ON vi.id = uvp.vocab_item_id
       LEFT JOIN word_definitions wd ON wd.lemma = vi.lemma AND wd.target_lang_code = ?
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = vi.lemma
       WHERE uvp.user_id = ? AND vi.language = ? AND uvp.due_at IS NOT NULL AND uvp.due_at <= ?
       ORDER BY uvp.due_at ASC LIMIT 20`,
    ).bind(language, userId, language, userId, language, now)
      .all<{ lemma: string; gloss: string; pct: number }>(),
    env.DB.prepare(
      `SELECT usl.lemma, COALESCE(usl.gloss, '') as gloss,
              CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct
       FROM user_study_list usl
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = usl.lemma
       WHERE usl.user_id = ?
       ORDER BY usl.last_touched_at DESC LIMIT 20`,
    ).bind(userId, language, userId).all<{ lemma: string; gloss: string; pct: number }>(),
  ])

  const result: Record<string, unknown> = {
    level: upRow?.level ?? 1,
    xp_current: upRow?.xp_current ?? 0,
    xp_to_next: upRow?.xp_to_next_level ?? 100,
    words_due: dueCount?.cnt ?? 0,
    points_balance: ptsRow?.current_balance ?? 0,
    current_lesson: curLessonRow
      ? { cefr_level: curLessonRow.cefr_level, theme: curLessonRow.theme, accuracy: curLessonRow.accuracy }
      : null,
    active_quest: activeQuestRow
      ? { name: activeQuestRow.name_en, char_name: activeQuestRow.char_name }
      : null,
    badges: (activeBadges.results ?? []).map((b) => ({
      skill: b.skill,
      tier_num: BADGE_TIER_NUM[b.tier] ?? 0,
    })),
    vocab: {
      weakest: weakest.results ?? [],
      strongest: strongest.results ?? [],
      due: dueWords.results ?? [],
      study: studyWords.results ?? [],
    },
  }

  if (isGerman) {
    // Lessons queries in parallel
    const [cefrRows, recentQuizzes, grammarTopicsRows] = await Promise.all([
      env.DB.prepare(
        `SELECT l.cefr_level,
                COUNT(*) as total,
                SUM(CASE WHEN ulp.status = 'completed' THEN 1 ELSE 0 END) as done,
                AVG(CASE WHEN ulp.status = 'completed' THEN ulp.accuracy ELSE NULL END) as avg_accuracy
         FROM lessons l
         LEFT JOIN user_lesson_progress ulp ON ulp.lesson_id = l.id AND ulp.user_id = ?
         WHERE l.language = ? AND l.is_published = 1
         GROUP BY l.cefr_level
         ORDER BY CASE l.cefr_level
           WHEN 'A1' THEN 1 WHEN 'A2' THEN 2 WHEN 'B1' THEN 3
           WHEN 'B2' THEN 4 WHEN 'C1' THEN 5 WHEN 'C2' THEN 6 ELSE 7 END`,
      ).bind(userId, language).all<{ cefr_level: string; total: number; done: number; avg_accuracy: number | null }>(),
      env.DB.prepare(
        `SELECT id, topic, title, score_correct, score_total, completed_at
         FROM quiz_attempts
         WHERE user_id = ? AND language = ? AND completed_at IS NOT NULL
         ORDER BY completed_at DESC LIMIT 5`,
      ).bind(userId, language).all<{ id: string; topic: string | null; title: string | null; score_correct: number; score_total: number; completed_at: number }>(),
      env.DB.prepare(
        `SELECT gt.id, gt.slug, gt.title_en, gt.sort_order,
                COALESCE(gp.status, 'not_started') as status,
                gp.last_drill_score
         FROM grammar_topics gt
         LEFT JOIN grammar_progress gp ON gp.topic_id = gt.id AND gp.user_id = ?
         WHERE gt.is_published = 1
         ORDER BY gt.sort_order`,
      ).bind(userId).all<{ id: string; slug: string; title_en: string; sort_order: number; status: string; last_drill_score: number | null }>(),
    ])

    // World queries in parallel
    const sessionRow = await env.DB.prepare(
      'SELECT current_region FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
    ).bind(userId).first<{ current_region: string | null }>()
    const currentRegionId = sessionRow?.current_region ?? null

    const [regionsRows, activeQuestDetailRow, collectiblesCount, fotosCount] = await Promise.all([
      env.DB.prepare(
        `SELECT r.id, r.name_en as name,
                CASE
                  WHEN ur.user_id IS NULL THEN 'locked'
                  WHEN ur.completed = 1 THEN 'completed'
                  WHEN r.id = ? THEN 'active'
                  ELSE 'unlocked'
                END as state
         FROM regions r
         LEFT JOIN user_regions ur ON ur.region_id = r.id AND ur.user_id = ?
         ORDER BY r.order_index`,
      ).bind(currentRegionId, userId).all<{ id: string; name: string; state: string }>(),
      env.DB.prepare(
        `SELECT q.name_en, c.name as char_name, reg.name_en as region_name,
                COALESCE(ucr.relationship_level, 0) as rel_level,
                COALESCE(ucr.interactions_count, 0) as conv_count
         FROM sessions s
         JOIN quests q ON q.id = s.active_quest
         JOIN characters c ON c.id = q.character_id
         JOIN regions reg ON reg.id = c.region_id
         LEFT JOIN user_character_relationships ucr
           ON ucr.user_id = s.user_id AND ucr.character_id = c.id
         WHERE s.user_id = ? AND s.active_quest IS NOT NULL
         ORDER BY s.created_at DESC LIMIT 1`,
      ).bind(userId).first<{ name_en: string; char_name: string; region_name: string; rel_level: number; conv_count: number }>(),
      env.DB.prepare('SELECT COUNT(*) as cnt FROM user_collectibles WHERE user_id = ?')
        .bind(userId).first<{ cnt: number }>(),
      env.DB.prepare('SELECT COUNT(*) as cnt FROM user_fotos WHERE user_id = ?')
        .bind(userId).first<{ cnt: number }>(),
    ])

    result.lessons = {
      cefr_progress: cefrRows.results ?? [],
      recent_quizzes: recentQuizzes.results ?? [],
      grammar_topics: grammarTopicsRows.results ?? [],
    }
    result.world = {
      regions: regionsRows.results ?? [],
      active_quest: activeQuestDetailRow
        ? {
            name: activeQuestDetailRow.name_en,
            char_name: activeQuestDetailRow.char_name,
            region_name: activeQuestDetailRow.region_name,
            rel_level: activeQuestDetailRow.rel_level,
            conv_count: activeQuestDetailRow.conv_count,
          }
        : null,
      collectibles_count: collectiblesCount?.cnt ?? 0,
      fotos_count: fotosCount?.cnt ?? 0,
    }
  }

  return Response.json(result)
}

// ---- Words progress route ----

// English glosses for published Goethe v3 chapter names (German → English).
// Used in /api/progress/words By-level tab.
const CHAPTER_GLOSS: Record<string, string> = {
  'Zahlen und Rechnen': 'Numbers and Arithmetic',
  'Uhrzeit': 'Telling Time',
  'Wochentage und Wochenende': 'Days and Weekend',
  'Tageszeiten und Datum': 'Times of Day and Dates',
  'Währungen und Maße': 'Currency and Measurements',
  'Farben': 'Colors',
  'Himmelsrichtungen': 'Compass Directions',
  'Länder und Nationalitäten': 'Countries and Nationalities',
  'Personalien und Identität': 'Personal Details and Identity',
  'Familie und Beziehungen': 'Family and Relationships',
  'Wohnen und Einrichten': 'Home and Furnishings',
  'Natur, Tiere und Wetter': 'Nature, Animals and Weather',
  'Reisen und Verkehr': 'Travel and Transport',
  'Essen und Trinken': 'Food and Drink',
  'Einkaufen und Kleidung': 'Shopping and Clothing',
  'Kommunikation und Dienstleistungen': 'Communication and Services',
  'Bildung und Sprache': 'Education and Language',
  'Arbeit und Beruf': 'Work and Career',
  'Freizeit und Hobbys': 'Leisure and Hobbies',
  'Alltag und Routinen': 'Everyday Life and Routines',
  'Körper und Gesundheit': 'Body and Health',
  'Gefühle und Eigenschaften': 'Feelings and Traits',
  'Menschen und Gesellschaft': 'People and Society',
  'Wetter und Jahreszeiten': 'Weather and Seasons',
  'Sport und Bewegung': 'Sports and Exercise',
  'Medien und Technologie': 'Media and Technology',
  'Wörter und Grammatik': 'Words and Grammar',
  'Zahlen, Zeit und Maße': 'Numbers, Time and Measures',
  'Natur und Umwelt': 'Nature and Environment',
  'Wirtschaft und Politik': 'Economy and Politics',
  'Ausbildung und Studium': 'Training and Studies',
  'Musik und Kunst': 'Music and Art',
  'Verkehr und Tourismus': 'Transport and Tourism',
  'Kleine Wörter': 'Short Words',
  'Verben und Ausdrücke': 'Verbs and Phrases',
  // Additional chapter names added 2026-12-11
  'Zahlen und Zeitmaße': 'Numbers and Measures',
  'Wochentage und Tageszeiten': 'Weekdays and Times of Day',
  'Monate, Jahreszeiten und Datum': 'Months, Seasons and Dates',
  'Jahreszeiten, Monate und Wochentage': 'Seasons, Months and Weekdays',
  'Länder, Nationalitäten und Sprachen': 'Countries, Nationalities and Languages',
  'Länder, Kontinente und Nationalitäten': 'Countries, Continents and Nationalities',
  'Berufe': 'Jobs and Professions',
  'Personalien und Familie': 'Personal Details and Family',
  'Alltagsleben und Routinen': 'Daily Life and Routines',
  'Alltagsroutinen und Gewohnheiten': 'Daily Routines and Habits',
  'Bildung und Schule': 'Education and School',
  'Einkaufen und Bezahlen': 'Shopping and Paying',
  'Einkaufen und Konsum': 'Shopping and Consumption',
  'Freizeit, Sport und Hobbys': 'Leisure, Sports and Hobbies',
  'Gesellschaft und Organisationen': 'Society and Organizations',
  'Gesellschaft und Soziales': 'Society and Social Life',
  'Gesundheit und Körper': 'Health and Body',
  'Kleidung und Aussehen': 'Clothing and Appearance',
  'Kleidung, Mode und Stil': 'Clothing, Fashion and Style',
  'Kommunikation und Medien': 'Communication and Media',
  'Kommunikation und digitale Medien': 'Communication and Digital Media',
  'Kultur, Kunst und Freizeit': 'Culture, Art and Leisure',
  'Lebensmittel und Ernährung': 'Food and Nutrition',
  'Medien und Information': 'Media and Information',
  'Persönlichkeit und Gefühle': 'Personality and Feelings',
  'Politische Begriffe': 'Political Terms',
  'Reisen und Tourismus': 'Travel and Tourism',
  'Restaurants und Esskultur': 'Restaurants and Food Culture',
  'Restaurants und Mahlzeiten': 'Restaurants and Meals',
  'Soziale Beziehungen und Familie': 'Social Relationships and Family',
  'Sport und Fitness': 'Sports and Fitness',
  'Tiere': 'Animals',
  'Verkehr und Transport': 'Traffic and Transport',
  'Werte und Normen': 'Values and Norms',
  'Wirtschaft und Finanzen': 'Economy and Finance',
  'Wohnen und Haushalt': 'Home and Household',
}

async function handleProgressWords(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id
  const url = new URL(request.url)
  const language = url.searchParams.get('language') || 'deu'
  const now = nowSec()

  // Run all queries in parallel
  const [dueCount, learningRows, studyRows, seenRows, chaptersRows, seenTotalRow] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM user_vocab_progress
       WHERE user_id = ? AND first_seen_at IS NOT NULL
         AND due_at IS NOT NULL AND due_at <= ?`,
    ).bind(userId, now).first<{ cnt: number }>(),

    env.DB.prepare(
      `SELECT vi.lemma,
              COALESCE(vi.gloss_en, wd.gloss, '') as gloss,
              CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct,
              CASE WHEN uvp.due_at IS NOT NULL AND uvp.due_at <= ? THEN 1 ELSE 0 END as is_due,
              COALESCE(uvp.correct_count, 0) + COALESCE(uvp.incorrect_count, 0) as seen_count,
              COALESCE(uvp.correct_count, 0) as used_count
       FROM user_vocab_progress uvp
       JOIN vocab_items vi ON vi.id = uvp.vocab_item_id
       LEFT JOIN word_definitions wd ON wd.lemma = vi.lemma AND wd.target_lang_code = ?
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = vi.lemma
       WHERE uvp.user_id = ? AND vi.language = ? AND uvp.first_seen_at IS NOT NULL
       ORDER BY is_due DESC, uvp.due_at ASC NULLS LAST, vm.mastery_level ASC NULLS LAST
       LIMIT 200`,
    ).bind(now, language, userId, language, userId, language)
      .all<{ lemma: string; gloss: string; pct: number; is_due: number; seen_count: number; used_count: number }>(),

    env.DB.prepare(
      // A lemma can be in vocab_items once per level, so the gloss is a
      // subquery: a join would list the word once for each.
      `SELECT usl.lemma,
              COALESCE((SELECT vi.gloss_en FROM vocab_items vi
                        WHERE vi.lemma = usl.lemma AND vi.language = ? AND vi.source = 'goethe'
                        ORDER BY vi.cefr_level LIMIT 1), usl.gloss, '') as gloss,
              CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct
       FROM user_study_list usl
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = usl.lemma
       WHERE usl.user_id = ?
       ORDER BY usl.last_touched_at DESC LIMIT 200`,
    ).bind(language, userId, language, userId).all<{ lemma: string; gloss: string; pct: number }>(),

    env.DB.prepare(
      `SELECT vi.lemma,
              COALESCE(vi.gloss_en, wd.gloss, '') as gloss,
              CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct,
              COALESCE(uvp.correct_count, 0) + COALESCE(uvp.incorrect_count, 0) as seen_count,
              COALESCE(uvp.correct_count, 0) as used_count,
              COALESCE(uvp.last_seen_at, 0) as last_seen_at
       FROM user_vocab_progress uvp
       JOIN vocab_items vi ON vi.id = uvp.vocab_item_id
       LEFT JOIN word_definitions wd ON wd.lemma = vi.lemma AND wd.target_lang_code = ?
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = vi.lemma
       WHERE uvp.user_id = ? AND vi.language = ? AND uvp.last_seen_at IS NOT NULL
       ORDER BY uvp.last_seen_at DESC LIMIT 500`,
    ).bind(language, userId, language, userId, language)
      .all<{ lemma: string; gloss: string; pct: number; seen_count: number; used_count: number; last_seen_at: number }>(),

    // Chapters: total + per-user seen/practicing/known counts
    env.DB.prepare(
      `SELECT l.id, l.cefr_level, l.theme,
              COUNT(lv.vocab_item_id) as total_words,
              SUM(CASE WHEN uvp.first_seen_at IS NOT NULL THEN 1 ELSE 0 END) as seen_count,
              SUM(CASE WHEN uvp.due_at IS NOT NULL THEN 1 ELSE 0 END) as practicing_count,
              SUM(CASE WHEN vm.mastery_level >= 0.9 THEN 1 ELSE 0 END) as known_count
       FROM lessons l
       JOIN lesson_vocab lv ON lv.lesson_id = l.id
       LEFT JOIN user_vocab_progress uvp ON uvp.vocab_item_id = lv.vocab_item_id AND uvp.user_id = ?
       LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = l.language
         AND vm.lemma = (SELECT vi2.lemma FROM vocab_items vi2 WHERE vi2.id = lv.vocab_item_id LIMIT 1)
       WHERE l.language = ? AND l.is_published = 1 AND l.source = 'goethe-v3'
       GROUP BY l.id
       ORDER BY CASE l.cefr_level WHEN 'A1' THEN 1 WHEN 'A2' THEN 2 WHEN 'B1' THEN 3 ELSE 4 END, l.ordinal`,
    ).bind(userId, userId, language)
      .all<{ id: number; cefr_level: string; theme: string; total_words: number; seen_count: number; practicing_count: number; known_count: number }>(),

    // Real total of all words the learner has ever seen (last_seen_at IS NOT NULL),
    // not capped by the LIMIT 500 on seenRows. Used for the Seen pill header count.
    env.DB.prepare(
      `SELECT COUNT(*) as cnt
       FROM user_vocab_progress uvp
       JOIN vocab_items vi ON vi.id = uvp.vocab_item_id
       WHERE uvp.user_id = ? AND vi.language = ? AND uvp.last_seen_at IS NOT NULL`,
    ).bind(userId, language).first<{ cnt: number }>(),
  ])

  // Build levels map
  const levels: Record<string, { total: number; chapters: unknown[] }> = {}
  for (const row of chaptersRows.results ?? []) {
    if (!levels[row.cefr_level]) levels[row.cefr_level] = { total: 0, chapters: [] }
    levels[row.cefr_level].total += row.total_words
    levels[row.cefr_level].chapters.push({
      id: row.id,
      name: row.theme,
      gloss: CHAPTER_GLOSS[row.theme] ?? '',
      total: row.total_words,
      seen: row.seen_count ?? 0,
      practicing: row.practicing_count ?? 0,
      known: row.known_count ?? 0,
    })
  }

  return Response.json({
    due_count: dueCount?.cnt ?? 0,
    seen_total: seenTotalRow?.cnt ?? 0,
    learning: (learningRows.results ?? []).map((r) => ({
      lemma: r.lemma,
      gloss: r.gloss,
      pct: r.pct,
      is_due: r.is_due === 1,
      seen_count: r.seen_count,
      used_count: r.used_count,
    })),
    study_list: studyRows.results ?? [],
    seen: (seenRows.results ?? []).map((r) => ({
      lemma: r.lemma,
      gloss: r.gloss,
      pct: r.pct,
      seen_count: r.seen_count,
      used_count: r.used_count,
    })),
    levels,
  })
}

// ---- Word progress (single lemma) ----
async function handleWordProgress(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id
  const url = new URL(request.url)
  const lemma = url.searchParams.get('lemma')
  const language = url.searchParams.get('language') || 'deu'
  if (!lemma) return jsonError('missing lemma', 400)
  const now = nowSec()

  const [masteryRow, progressRow, chapterRow] = await Promise.all([
    env.DB.prepare(
      `SELECT mastery_level FROM vocab_mastery
       WHERE user_id = ? AND language = ? AND lemma = ?`,
    ).bind(userId, language, lemma).first<{ mastery_level: number | null }>(),

    env.DB.prepare(
      `SELECT uvp.correct_count, uvp.incorrect_count,
              uvp.last_seen_at, uvp.due_at, uvp.first_seen_at
       FROM user_vocab_progress uvp
       JOIN vocab_items vi ON vi.id = uvp.vocab_item_id
       WHERE uvp.user_id = ? AND vi.lemma = ? AND vi.language = ?
       LIMIT 1`,
    ).bind(userId, lemma, language).first<{
      correct_count: number; incorrect_count: number;
      last_seen_at: number | null; due_at: number | null; first_seen_at: number | null
    }>(),

    env.DB.prepare(
      `SELECT l.theme
       FROM vocab_items vi
       JOIN lesson_vocab lv ON lv.vocab_item_id = vi.id
       JOIN lessons l ON l.id = lv.lesson_id
       WHERE vi.lemma = ? AND vi.language = ? AND l.is_published = 1 AND l.source = 'goethe-v3'
       LIMIT 1`,
    ).bind(lemma, language).first<{ theme: string }>(),
  ])

  const seenCount = (progressRow?.correct_count ?? 0) + (progressRow?.incorrect_count ?? 0)
  const usedCount = progressRow?.correct_count ?? 0
  const masteryPct = masteryRow?.mastery_level != null
    ? Math.round(masteryRow.mastery_level * 100)
    : (seenCount > 0 ? null : null)
  // "seen is never due" rule: due only when first_seen_at IS NOT NULL
  const isDue = !!(
    progressRow?.due_at != null &&
    progressRow.due_at <= now &&
    progressRow.first_seen_at != null
  )
  const chapterName = chapterRow?.theme ?? null
  const chapterGloss = chapterName ? (CHAPTER_GLOSS[chapterName] ?? null) : null

  return Response.json({
    seen_count: seenCount,
    used_count: usedCount,
    mastery_pct: masteryPct,
    chapter_name: chapterName,
    chapter_gloss: chapterGloss,
    last_seen_at: progressRow?.last_seen_at ?? null,
    is_due: isDue,
  })
}

// ---- Chapter word list ----
async function handleProgressWordsChapter(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id
  const url = new URL(request.url)
  const lessonIdStr = url.searchParams.get('lesson_id')
  if (!lessonIdStr) return jsonError('missing lesson_id', 400)
  const lessonId = parseInt(lessonIdStr, 10)
  if (isNaN(lessonId)) return jsonError('invalid lesson_id', 400)

  // Fetch the lesson's language from the lessons table
  const lesson = await env.DB
    .prepare('SELECT language FROM lessons WHERE id = ? AND is_published = 1 LIMIT 1')
    .bind(lessonId).first<{ language: string }>()
  if (!lesson) return jsonError('lesson not found', 404)
  const language = lesson.language

  const now = nowSec()
  const rows = await env.DB.prepare(
    `SELECT vi.lemma,
            COALESCE(vi.gloss_en, wd.gloss, '') as gloss,
            CAST(ROUND(COALESCE(vm.mastery_level, 0) * 100) AS INTEGER) as pct,
            CASE
              WHEN uvp.due_at IS NOT NULL AND uvp.due_at <= ? AND uvp.first_seen_at IS NOT NULL
              THEN 1 ELSE 0
            END as is_due,
            COALESCE(uvp.correct_count, 0) + COALESCE(uvp.incorrect_count, 0) as seen_count,
            COALESCE(uvp.correct_count, 0) as used_count
     FROM lesson_vocab lv
     JOIN vocab_items vi ON vi.id = lv.vocab_item_id
     LEFT JOIN word_definitions wd ON wd.lemma = vi.lemma AND wd.target_lang_code = ?
     LEFT JOIN vocab_mastery vm ON vm.user_id = ? AND vm.language = ? AND vm.lemma = vi.lemma
     LEFT JOIN user_vocab_progress uvp ON uvp.vocab_item_id = lv.vocab_item_id AND uvp.user_id = ?
     WHERE lv.lesson_id = ?
     ORDER BY vi.lemma ASC`,
  ).bind(now, language, userId, language, userId, lessonId)
    .all<{ lemma: string; gloss: string; pct: number; is_due: number; seen_count: number; used_count: number }>()

  return Response.json({
    words: (rows.results ?? []).map((r) => ({
      lemma: r.lemma,
      gloss: r.gloss,
      pct: r.pct,
      is_due: r.is_due === 1,
      seen_count: r.seen_count,
      used_count: r.used_count,
    })),
  })
}

// ---- Practice words route ----

async function handlePracticeWords(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  let body: Record<string, unknown>
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const lemmas = Array.isArray(body.lemmas) ? (body.lemmas as string[]).slice(0, 50) : []
  const format = typeof body.format === 'string' ? body.format : 'quiz'
  const language = typeof body.language === 'string' ? body.language : 'deu'
  const count = Math.max(1, Math.min(50, Number(body.count) || 12))

  if (lemmas.length === 0) return jsonError('No lemmas provided', 400)

  // Load vocab items with gloss and distractors for the given lemmas
  type VocabRow = { id: number; lemma: string; display: string; article: string | null; gloss_en: string | null; cefr_level: string; pos: string | null }
  const vocabRows: VocabRow[] = []
  for (const lemma of lemmas) {
    const row = await env.DB
      .prepare(`SELECT id, lemma, display, article, gloss_en, cefr_level, pos
                FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1`)
      .bind(lemma, language)
      .first<VocabRow>()
    if (row?.gloss_en) vocabRows.push(row)
    if (vocabRows.length >= count) break
  }

  if (vocabRows.length === 0) return jsonError('No vocab items found with glosses', 404)

  const widgetId = newId()
  const cefrLevel = vocabRows[0]?.cefr_level ?? 'A1'

  if (format === 'gender') {
    // Filter to nouns only
    const nouns = vocabRows.filter((r) => r.pos === 'noun' && r.article)
    if (nouns.length === 0) return jsonError('No nouns in word list for gender practice', 400)
    return Response.json({
      type: 'gender-pick',
      widget_id: widgetId,
      cefr_level: cefrLevel,
      cards: nouns.map((r) => ({
        card_id: newId(),
        noun: r.lemma,
        correct_article: r.article as string,
      })),
    })
  }

  if (format === 'flashcard') {
    // Build FlashcardMatchingWidget
    const cards = []
    for (const r of vocabRows) {
      const distractors = await env.DB
        .prepare('SELECT distractor_en FROM vocab_distractors WHERE vocab_item_id = ? LIMIT 3')
        .bind(r.id).all<{ distractor_en: string }>()
      const ds = (distractors.results ?? []).map((d) => d.distractor_en)
      if (ds.length < 2) continue // need at least 2 distractors for 3 options
      const correctAnswer = r.gloss_en!
      const word = r.article ? `${r.article} ${r.lemma}` : r.lemma
      const options = shuffle([correctAnswer, ...ds.slice(0, 3)])
      cards.push({ card_id: newId(), word, options, correct_index: options.indexOf(correctAnswer), correct_answer: correctAnswer })
    }
    return Response.json({
      type: 'flashcard-matching',
      widget_id: widgetId,
      cefr_level: cefrLevel,
      cards,
    })
  }

  if (format === 'typed') {
    // "Type the meaning": freeform items — user types the English gloss
    const items = []
    for (const r of vocabRows) {
      const word = r.article ? `${r.article} ${r.lemma}` : r.lemma
      items.push({
        item_id: newId(),
        kind: 'freeform' as const,
        prompt: `What does "${word}" mean in English?`,
        expected: r.gloss_en!,
      })
      if (items.length >= count) break
    }
    if (items.length === 0) return jsonError('No vocab items found', 404)
    return Response.json({
      type: 'generated-quiz',
      widget_id: widgetId,
      title: 'Type the Meaning',
      cefr_level: cefrLevel,
      items,
    })
  }

  if (format === 'blank') {
    // "Fill in the blank": user types the German word given its English meaning
    const items = []
    for (const r of vocabRows) {
      const word = r.article ? `${r.article} ${r.lemma}` : r.lemma
      items.push({
        item_id: newId(),
        kind: 'fill-blank' as const,
        sentence: `'${r.gloss_en}' auf Deutsch: ___.`,
        expected: word,
      })
      if (items.length >= count) break
    }
    if (items.length === 0) return jsonError('No vocab items found', 404)
    return Response.json({
      type: 'generated-quiz',
      widget_id: widgetId,
      title: 'Fill in the Blank',
      cefr_level: cefrLevel,
      items,
    })
  }

  // Default: quiz (mixed multiple-choice)
  const items = []
  for (const r of vocabRows) {
    const distractors = await env.DB
      .prepare('SELECT distractor_en FROM vocab_distractors WHERE vocab_item_id = ? LIMIT 3')
      .bind(r.id).all<{ distractor_en: string }>()
    const ds = (distractors.results ?? []).map((d) => d.distractor_en)
    if (ds.length < 2) continue
    const correctAnswer = r.gloss_en!
    const word = r.article ? `${r.article} ${r.lemma}` : r.lemma
    const options = shuffle([correctAnswer, ...ds.slice(0, 3)])
    items.push({
      item_id: newId(),
      kind: 'multiple-choice' as const,
      prompt: `What does "${word}" mean?`,
      options,
      correct_index: options.indexOf(correctAnswer),
      target_lemma: r.lemma,
    })
    if (items.length >= count) break
  }
  if (items.length === 0) return jsonError('Not enough vocab items with distractors', 404)
  return Response.json({
    type: 'generated-quiz',
    widget_id: widgetId,
    title: 'Vocabulary Practice',
    cefr_level: cefrLevel,
    items,
  })
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// ---- Letters routes ----

async function handleLettersList(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  const rows = await env.DB.prepare(
    `SELECT l.id,
            CAST(strftime('%s', l.sent_at) AS INTEGER) as sent_at,
            SUBSTR(l.content, 1, 100) as preview,
            CASE WHEN l.read_at IS NULL THEN 1 ELSE 0 END as unread,
            c.name as sender_name,
            r.name_en as sender_place,
            pp.id as pen_pal_id
     FROM pen_pal_letters l
     JOIN pen_pals pp ON pp.id = l.pen_pal_id
     JOIN characters c ON c.id = pp.character_id
     JOIN regions r ON r.id = pp.region_id
     WHERE l.user_id = ? AND l.sender = 'pen_pal'
     ORDER BY l.sent_at DESC
     LIMIT 50`,
  ).bind(userId).all<{
    id: string; sent_at: number; preview: string; unread: number;
    sender_name: string; sender_place: string; pen_pal_id: string
  }>()

  const letters = (rows.results ?? []).map((r) => ({
    id: r.id,
    sent_at: r.sent_at,
    preview: r.preview,
    unread: r.unread === 1,
    sender: { id: r.pen_pal_id, name: r.sender_name, place: r.sender_place },
  }))

  return Response.json({ letters })
}

async function handleLettersUnreadCount(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const row = await env.DB.prepare(
    `SELECT COUNT(*) as cnt FROM pen_pal_letters
     WHERE user_id = ? AND sender = 'pen_pal' AND read_at IS NULL`,
  ).bind(session.user.id).first<{ cnt: number }>()

  return Response.json({ count: row?.cnt ?? 0 })
}

async function handleLetterDetail(
  request: Request, env: Env, letterId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  const row = await env.DB.prepare(
    `SELECT l.id, l.content, l.content_en,
            CAST(strftime('%s', l.sent_at) AS INTEGER) as sent_at,
            c.name as sender_name, r.name_en as sender_place, pp.id as pen_pal_id
     FROM pen_pal_letters l
     JOIN pen_pals pp ON pp.id = l.pen_pal_id
     JOIN characters c ON c.id = pp.character_id
     JOIN regions r ON r.id = pp.region_id
     WHERE l.id = ? AND l.user_id = ? AND l.sender = 'pen_pal'`,
  ).bind(letterId, userId).first<{
    id: string; content: string; content_en: string | null; sent_at: number;
    sender_name: string; sender_place: string; pen_pal_id: string
  }>()

  if (!row) return jsonError('not found', 404)

  // Mark as read if not already
  await env.DB.prepare(
    `UPDATE pen_pal_letters SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL`,
  ).bind(letterId).run()

  return Response.json({
    id: row.id,
    content: row.content,
    content_en: row.content_en,
    sent_at: row.sent_at,
    sender: { id: row.pen_pal_id, name: row.sender_name, place: row.sender_place },
  })
}

async function handleLetterEnglish(
  request: Request, env: Env, letterId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  const row = await env.DB.prepare(
    'SELECT id, content, content_en FROM pen_pal_letters WHERE id = ? AND user_id = ? AND sender = ?',
  ).bind(letterId, userId, 'pen_pal').first<{
    id: string; content: string; content_en: string | null
  }>()

  if (!row) return jsonError('not found', 404)
  if (row.content_en) return Response.json({ content_en: row.content_en })

  // Translate with Claude
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const msg = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 2048,
    messages: [
      {
        role: 'user',
        content: `Translate the following letter to natural English. Return only the translated text, no preamble.\n\n${row.content}`,
      },
    ],
  })
  const contentEn = msg.content[0].type === 'text' ? msg.content[0].text.trim() : row.content

  // Cache
  await env.DB.prepare(
    'UPDATE pen_pal_letters SET content_en = ? WHERE id = ?',
  ).bind(contentEn, letterId).run()

  return Response.json({ content_en: contentEn })
}

async function handleLetterReply(
  request: Request, env: Env, letterId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)
  const userId = session.user.id

  let body: { content?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }
  const content = typeof body.content === 'string' ? body.content.trim() : ''
  if (!content) return jsonError('content required', 400)

  // Look up the original letter for pen_pal_id
  const original = await env.DB.prepare(
    'SELECT pen_pal_id FROM pen_pal_letters WHERE id = ? AND user_id = ?',
  ).bind(letterId, userId).first<{ pen_pal_id: string }>()
  if (!original) return jsonError('not found', 404)

  const penPalId = original.pen_pal_id
  const replyId = newId()

  await env.DB.batch([
    // Insert reply letter
    env.DB.prepare(
      `INSERT INTO pen_pal_letters (id, user_id, pen_pal_id, sender, content)
       VALUES (?, ?, ?, 'user', ?)`,
    ).bind(replyId, userId, penPalId, content),
    // Mark original as read (idempotent)
    env.DB.prepare(
      `UPDATE pen_pal_letters SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL`,
    ).bind(letterId),
    // Increment letters_sent and update last_interaction_at
    env.DB.prepare(
      `INSERT INTO user_pen_pals (user_id, pen_pal_id, letters_sent, letters_received, last_interaction_at)
       VALUES (?, ?, 1, 0, datetime('now'))
       ON CONFLICT(user_id, pen_pal_id) DO UPDATE SET
         letters_sent = letters_sent + 1,
         last_interaction_at = datetime('now')`,
    ).bind(userId, penPalId),
  ])

  return Response.json({ ok: true, reply_id: replyId })
}

// ---- Script-preference routes ----

async function handleScriptPreferenceGet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const url = new URL(request.url)
  const lang = url.searchParams.get('lang')
  if (!lang) return Response.json({ error: 'Missing lang' }, { status: 400 })
  const row = await env.DB
    .prepare('SELECT script_mode FROM user_script_preferences WHERE user_id = ? AND lang_code = ?')
    .bind(session.user.id, lang)
    .first<{ script_mode: string }>()
  return Response.json({ mode: row?.script_mode ?? null })
}

async function handleScriptPreferenceSet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json() as { lang?: string; mode?: string }
  if (!body.lang || !['native', 'romanized', 'both'].includes(body.mode ?? '')) {
    return Response.json({ error: 'Invalid body' }, { status: 400 })
  }
  await env.DB
    .prepare(
      `INSERT INTO user_script_preferences (user_id, lang_code, script_mode, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, lang_code) DO UPDATE SET
         script_mode = excluded.script_mode,
         updated_at = excluded.updated_at`,
    )
    .bind(session.user.id, body.lang, body.mode)
    .run()
  return Response.json({ ok: true })
}

// ---- Diagnostic client event log ----
// POST /api/client-log
// Accepts batched client-side events for go-live / WebSocket diagnostics.
// Gated to two instrumented user accounts only. Remove once the fix is confirmed.

const CLIENT_LOG_ALLOWED = new Set(['NSS9wakHfwMvHuFb', 'Ke7R-xQM84171fT0'])

interface ClientLogBody {
  arm?: unknown
  page_load_id?: unknown
  events?: unknown
}

interface ClientLogEvent {
  ts: number
  event: string
  data?: Record<string, unknown>
}

export async function handleClientLog(request: Request, env: Pick<Env, 'DB'>): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('Unauthorized', 401)
  if (!CLIENT_LOG_ALLOWED.has(session.user.id)) {
    return Response.json({ ok: true }) // silently accept from non-instrumented users
  }

  let body: ClientLogBody
  try {
    body = await request.json() as ClientLogBody
  } catch {
    return jsonError('Invalid JSON', 400)
  }

  const arm = typeof body.arm === 'string' && (body.arm === 'C' || body.arm === 'T1')
    ? body.arm
    : null
  const pageLoadId = typeof body.page_load_id === 'string' ? body.page_load_id.slice(0, 32) : null
  if (!arm || !pageLoadId) return jsonError('Bad request', 400)

  if (!Array.isArray(body.events) || body.events.length === 0) {
    return Response.json({ ok: true })
  }

  const events = (body.events as ClientLogEvent[]).slice(0, 100)
  const userId = session.user.id

  const inserts = events.map((e) =>
    env.DB.prepare(
      `INSERT INTO client_logs (user_id, page_load_id, arm, client_ts, event, data)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(
      userId,
      pageLoadId,
      arm,
      typeof e.ts === 'number' ? e.ts : Date.now(),
      typeof e.event === 'string' ? e.event.slice(0, 64) : 'unknown',
      e.data ? JSON.stringify(e.data).slice(0, 1024) : null,
    ),
  )

  await env.DB.batch(inserts)
  return Response.json({ ok: true })
}

// ---- Memories routes ----

async function handleMemoriesList(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = session.user.id

  const rows = await env.DB
    .prepare(
      `SELECT id, content, last_used_at, created_at
       FROM user_facts
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY
         CASE WHEN last_used_at IS NULL THEN 0 ELSE 1 END DESC,
         last_used_at DESC,
         created_at DESC`,
    )
    .bind(userId)
    .all<{ id: string; content: string; last_used_at: string | null; created_at: string }>()

  return Response.json({ facts: rows.results ?? [] })
}

async function handleMemoriesDeleteOne(
  request: Request,
  env: Env,
  factId: string,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = session.user.id

  const now = new Date().toISOString()
  const result = await env.DB
    .prepare(
      `UPDATE user_facts SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    )
    .bind(now, factId, userId)
    .run()

  if (!result.meta.rows_written) {
    return Response.json({ error: 'not found' }, { status: 404 })
  }
  return Response.json({ ok: true })
}

async function handleMemoriesDeleteAll(
  request: Request,
  env: Env,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = session.user.id

  const now = new Date().toISOString()
  await env.DB
    .prepare(
      `UPDATE user_facts SET deleted_at = ? WHERE user_id = ? AND deleted_at IS NULL`,
    )
    .bind(now, userId)
    .run()

  return Response.json({ ok: true })
}

async function handleMemoriesSettingsGet(
  request: Request,
  env: Env,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = session.user.id

  const enabled = await getMemoriesEnabled(env.DB, userId)
  return Response.json({ memories_enabled: enabled })
}

async function handleMemoriesSettingsSet(
  request: Request,
  env: Env,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const userId = session.user.id

  let body: { memories_enabled?: boolean }
  try {
    body = await request.json() as { memories_enabled?: boolean }
  } catch {
    return Response.json({ error: 'invalid JSON' }, { status: 400 })
  }
  if (typeof body.memories_enabled !== 'boolean') {
    return Response.json({ error: 'memories_enabled must be boolean' }, { status: 400 })
  }

  await setMemoriesEnabled(env.DB, userId, body.memories_enabled)
  return Response.json({ ok: true, memories_enabled: body.memories_enabled })
}

// ---- User settings (/api/settings) ----
// Lightweight settings bag — tts_speed and text_only_mode.

async function handleSettingsGet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const row = await env.DB
    .prepare('SELECT tts_speed, text_only_mode, ai_consent_version FROM users WHERE id = ?')
    .bind(session.user.id)
    .first<{ tts_speed: number | null; text_only_mode: number | null; ai_consent_version: number | null }>()

  const ttsSpeed = row?.tts_speed ?? 1.0
  return Response.json({
    tts_speed: ttsSpeed,
    text_only_mode: row?.text_only_mode === 1,
    ai_consent_version: row?.ai_consent_version ?? 0,
  })
}

async function handleSettingsSet(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { tts_speed?: unknown; text_only_mode?: unknown }
  try {
    body = await request.json() as { tts_speed?: unknown; text_only_mode?: unknown }
  } catch {
    return Response.json({ error: 'invalid JSON' }, { status: 400 })
  }

  // Partial update: each field is optional, but at least one must be valid.
  const hasSpeed = body.tts_speed !== undefined
  const hasTextOnly = body.text_only_mode !== undefined
  if (!hasSpeed && !hasTextOnly) {
    return Response.json({ error: 'tts_speed or text_only_mode required' }, { status: 400 })
  }
  if (hasSpeed && typeof body.tts_speed !== 'number') {
    return Response.json({ error: 'tts_speed must be a number' }, { status: 400 })
  }
  if (hasTextOnly && typeof body.text_only_mode !== 'boolean') {
    return Response.json({ error: 'text_only_mode must be a boolean' }, { status: 400 })
  }

  const out: { ok: true; tts_speed?: number; text_only_mode?: boolean } = { ok: true }
  if (hasSpeed) {
    // Clamp to ElevenLabs documented range.
    const speed = Math.max(0.7, Math.min(1.2, body.tts_speed as number))
    await env.DB
      .prepare('UPDATE users SET tts_speed = ? WHERE id = ?')
      .bind(speed, session.user.id)
      .run()
    out.tts_speed = speed
  }
  if (hasTextOnly) {
    const on = body.text_only_mode as boolean
    await env.DB
      .prepare('UPDATE users SET text_only_mode = ? WHERE id = ?')
      .bind(on ? 1 : 0, session.user.id)
      .run()
    out.text_only_mode = on
  }

  return Response.json(out)
}

// ---- POST /api/consent/ai (A3, Apple 5.1.2(i)) ----
// Records the learner's decision on the AI data-sharing disclosure.
// Accept stores the version and a server-generated timestamp on users;
// every decision (accept or decline) is appended to ai_consent_log.
// A version other than the current disclosure is refused so a stale
// page cannot record consent to text the learner never saw.

export async function handleAiConsent(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { decision?: unknown; version?: unknown }
  try {
    body = await request.json() as { decision?: unknown; version?: unknown }
  } catch {
    return Response.json({ error: 'invalid JSON' }, { status: 400 })
  }
  const decision = body.decision
  if (decision !== 'accept' && decision !== 'decline') {
    return Response.json({ error: 'decision must be accept or decline' }, { status: 400 })
  }
  const version = body.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return Response.json({ error: 'version must be a positive integer' }, { status: 400 })
  }
  if (version !== AI_CONSENT_VERSION) {
    return Response.json({ error: 'stale_version', current: AI_CONSENT_VERSION }, { status: 409 })
  }

  if (decision === 'accept') {
    await env.DB
      .prepare("UPDATE users SET ai_consent_version = ?, ai_consent_at = datetime('now') WHERE id = ?")
      .bind(version, session.user.id)
      .run()
  }
  await env.DB
    .prepare('INSERT INTO ai_consent_log (user_id, version, decision) VALUES (?, ?, ?)')
    .bind(session.user.id, version, decision)
    .run()

  return Response.json({ ok: true, decision, version })
}

// ---- POST /api/menu-feedback ----
// Accepts user feedback from the ... menu (Send feedback / Report a problem)
// and auto-submitted crash reports from error boundaries.
// Authenticated. Rate-limited per source:
//   menu:  5 submissions / user / 10 min
//   crash: 10 submissions / user / 10 min (auto-submit; must not silently drop)

interface MenuFeedbackBody {
  kind?: unknown
  text?: unknown
  site_version?: unknown
  user_agent?: unknown
  client_ts?: unknown
  // crash-specific (only present when kind='crash')
  crash_error?: unknown
  crash_stack?: unknown
  crash_route?: unknown
  crash_data?: unknown
}

export async function handleMenuFeedback(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('Unauthorized', 401)

  let body: MenuFeedbackBody
  try {
    body = await request.json() as MenuFeedbackBody
  } catch {
    return jsonError('Invalid JSON', 400)
  }

  const isCrash = body.kind === 'crash'
  const kind = isCrash ? 'crash' : (body.kind === 'bug' ? 'bug' : 'other')
  const source = isCrash ? 'crash' : 'menu'

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  // Crash reports can have empty text (auto-submitted with no user note)
  if (!isCrash && !text) return jsonError('Text is required', 400)
  if (text.length > 4000) return jsonError('Text too long', 400)

  const userId = session.user.id
  const tenMinutesAgo = nowSec() - 600
  const rateLimit = isCrash ? 10 : 5

  const recentCount = await env.DB
    .prepare(
      `SELECT COUNT(*) AS cnt FROM feedback
         WHERE user_id = ? AND source = ? AND created_at > ?`,
    )
    .bind(userId, source, tenMinutesAgo)
    .first<{ cnt: number }>()

  if ((recentCount?.cnt ?? 0) >= rateLimit) {
    return jsonError('Too many submissions. Please try again later.', 429)
  }

  const id = newId()
  const createdAt = nowSec()

  const siteVersion = typeof body.site_version === 'string'
    ? body.site_version.slice(0, 64)
    : null
  const userAgent = typeof body.user_agent === 'string'
    ? body.user_agent.slice(0, 512)
    : null
  const clientTs = typeof body.client_ts === 'number'
    ? Math.floor(body.client_ts / 1000)  // ms → s
    : null
  const crashError = isCrash && typeof body.crash_error === 'string'
    ? body.crash_error.slice(0, 1000)
    : null
  const crashStack = isCrash && typeof body.crash_stack === 'string'
    ? body.crash_stack.slice(0, 8000)
    : null
  const crashRoute = isCrash && typeof body.crash_route === 'string'
    ? body.crash_route.slice(0, 256)
    : null
  const crashData = isCrash && typeof body.crash_data === 'string'
    ? body.crash_data.slice(0, 2000)
    : null

  await env.DB
    .prepare(
      `INSERT INTO feedback
         (id, user_id, conversation_id, kind, summary, user_quote,
          source, site_version, user_agent, client_ts,
          crash_error, crash_stack, crash_route, crash_data,
          created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      userId,
      kind,
      (text || crashError || '').slice(0, 200), // summary
      text || null,                              // user_quote
      source,
      siteVersion,
      userAgent,
      clientTs,
      crashError,
      crashStack,
      crashRoute,
      crashData,
      createdAt,
    )
    .run()

  // Fire-and-forget instant alert — does not delay the response.
  ctx.waitUntil(
    maybeSendFeedbackAlert(env, {
      id,
      user_id: userId,
      user_email: session.user.email,
      kind,
      summary: (text || crashError || '').slice(0, 200) || null,
      user_quote: text || null,
      conversation_id: null,
      source,
      site_version: siteVersion,
      crash_error: crashError,
      crash_route: crashRoute,
      created_at: createdAt,
    }).catch((err) =>
      console.error('[iris] feedback alert error:', err instanceof Error ? err.message : String(err)),
    ),
  )

  return Response.json({ ok: true })
}

// ---- Character scene audio endpoint ----
// GET /api/character-scene/audio?script_id=<id>&line_id=<id>
// Returns the MP3 audio for a single scene line from the TTS cache.
// Auth-gated: session required (any signed-in user may fetch audio for
// any published script — the script content is non-sensitive).
async function handleSceneAudio(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url = new URL(request.url)
  const scriptId = url.searchParams.get('script_id')
  const lineId   = url.searchParams.get('line_id')
  if (!scriptId || !lineId) return jsonError('script_id and line_id required', 400)

  // Look up the script line to get text_de and voice_id.
  const scriptRow = await env.DB
    .prepare('SELECT lines, cefr_level FROM character_scene_scripts WHERE script_id = ?1 AND is_published = 1')
    .bind(scriptId)
    .first<{ lines: string; cefr_level: string }>()
  if (!scriptRow) return jsonError('script not found', 404)

  const lines = JSON.parse(scriptRow.lines) as Array<{
    line_id: string; speaker_id: string; text_de: string
  }>
  const line = lines.find((l) => l.line_id === lineId)
  if (!line) return jsonError('line not found', 404)

  const { SCENE_CAST } = await import('./character-scenes')
  const cast = SCENE_CAST[line.speaker_id as keyof typeof SCENE_CAST]
  if (!cast) return jsonError('unknown speaker', 400)

  const cached = await getCachedLineAudio(env.DB, cast.voice_id, line.text_de)
  if (!cached) return jsonError('audio not yet generated', 404)

  const mp3 = Uint8Array.from(atob(cached), (c) => c.charCodeAt(0))
  return new Response(mp3, {
    headers: {
      'Content-Type': 'audio/mpeg',
      // Cache for 1 year — pre-authored lines are immutable.
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}

// ---- Character scene seed endpoint ----
// POST /api/character-scene/seed — admin-only, seeds pre-authored scripts.
async function handleSceneSeed(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const adminIds = (env.ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!adminIds.includes(session.user.id)) return jsonError('forbidden', 403)

  const { inserted } = await seedPreAuthoredScripts(env.DB)
  return Response.json({ ok: true, inserted })
}

// ---- Problem reports ----
// POST /api/problem-report
// User-submitted bug reports with an optional client-side event log attachment.
// Rate limited to 3 reports per user per hour (counted via D1 query).

interface ProblemReportBody {
  user_text?: unknown
  event_log?: unknown
  page_load_id?: unknown
  conversation_id?: unknown
  build_id?: unknown
}

export async function handleProblemReport(request: Request, env: Pick<Env, 'DB'>): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('Unauthorized', 401)
  const userId = session.user.id

  let body: ProblemReportBody
  try {
    body = await request.json() as ProblemReportBody
  } catch {
    return jsonError('Invalid JSON', 400)
  }

  const userText = typeof body.user_text === 'string' ? body.user_text.trim() : ''
  if (!userText) return jsonError('user_text is required', 400)

  // Rate limit: 3 reports per user per hour.
  const oneHourAgo = Math.floor(Date.now() / 1000) - 3600
  const { results: recentRows } = await env.DB
    .prepare(`SELECT COUNT(*) AS cnt FROM problem_reports WHERE user_id = ? AND created_at > ?`)
    .bind(userId, oneHourAgo)
    .all<{ cnt: number }>()
  const recentCount = recentRows[0]?.cnt ?? 0
  if (recentCount >= 3) return jsonError('Rate limit exceeded. Try again later.', 429)

  const id = 'pr_' + crypto.randomUUID().replace(/-/g, '').slice(0, 24)
  const userAgent = request.headers.get('User-Agent')?.slice(0, 512) ?? null
  const conversationId = typeof body.conversation_id === 'string' ? body.conversation_id.slice(0, 128) : null
  const buildId = typeof body.build_id === 'string' ? body.build_id.slice(0, 64) : null
  const pageLoadId = typeof body.page_load_id === 'string' ? body.page_load_id.slice(0, 64) : null
  const eventLog = body.event_log != null ? JSON.stringify(body.event_log).slice(0, 65536) : null

  await env.DB.prepare(
    `INSERT INTO problem_reports
       (id, user_id, conversation_id, user_text, user_agent, build_id, page_load_id, event_log, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
  ).bind(id, userId, conversationId, userText.slice(0, 4096), userAgent, buildId, pageLoadId, eventLog, Math.floor(Date.now() / 1000)).run()

  return Response.json({ ok: true, id })
}
// ---- Grammar review (architect draft review — no auth needed) ----

function handleGrammarReview(): Response {
  const topics: Array<{
    num: number
    slug: string
    title: string
    explanation: string
    examples: Array<{ de: string; en: string }>
    transition: string
  }> = [
    {
      num: 1,
      slug: 'praesens-regular',
      title: 'Präsens: Regular Verbs',
      explanation:
        'German verbs change their ending depending on who is doing the action. For regular verbs, remove the "-en" from the infinitive (the dictionary form) and add the right ending. The endings are: ich -e, du -st, er/sie/es -t, wir -en, ihr -t, sie/Sie -en.',
      examples: [
        { de: 'Ich gehe nach Hause.', en: 'I go home.' },
        { de: 'Er spielt Fußball.', en: 'He plays soccer.' },
        { de: 'Wir lernen Deutsch.', en: 'We learn German.' },
      ],
      transition: 'Jetzt üben wir. I\'ll give you some verb conjugation practice.',
    },
    {
      num: 2,
      slug: 'praesens-sein-haben',
      title: 'Präsens: sein and haben',
      explanation:
        '"Sein" (to be) and "haben" (to have) are the two most important irregular verbs in German — they appear in almost every sentence. Sein: ich bin, du bist, er/sie/es ist, wir sind, ihr seid, sie/Sie sind. Haben: ich habe, du hast, er/sie/es hat, wir haben, ihr habt, sie/Sie haben.',
      examples: [
        { de: 'Ich bin müde.', en: 'I am tired.' },
        { de: 'Sie hat eine Katze.', en: 'She has a cat.' },
        { de: 'Wir sind in Berlin.', en: 'We are in Berlin.' },
      ],
      transition: 'Jetzt üben wir. I\'ll give you some fill-in-the-blank sentences.',
    },
    {
      num: 3,
      slug: 'gender-articles-nom',
      title: 'Gender and Articles (Nominative)',
      explanation:
        'Every German noun has a grammatical gender: masculine (der), feminine (die), or neuter (das). The gender must be memorized with the noun — it is not always predictable from the meaning. The indefinite articles are ein (m), eine (f), ein (n). When a noun is the subject of the sentence, use the nominative article.',
      examples: [
        { de: 'Der Mann ist groß.', en: 'The man is tall.' },
        { de: 'Eine Frau kauft Brot.', en: 'A woman buys bread.' },
        { de: 'Das Kind spielt.', en: 'The child plays.' },
      ],
      transition: "Jetzt üben wir. I'll test you on articles.",
    },
    {
      num: 4,
      slug: 'v2-word-order',
      title: 'V2 Word Order and Questions',
      explanation:
        'In German, the conjugated verb is always in the second position in a statement — no matter what comes first. This is called V2 word order. For yes/no questions, the verb comes first. For W-questions (wer, was, wo, wann, warum), the question word is first and the verb is second.',
      examples: [
        { de: 'Ich gehe heute ins Kino.', en: 'I go to the cinema today.' },
        { de: 'Heute gehe ich ins Kino.', en: 'Today I go to the cinema.' },
        { de: 'Gehst du mit?', en: 'Are you coming along?' },
      ],
      transition: "Jetzt üben wir. I'll give you some word-order practice.",
    },
    {
      num: 5,
      slug: 'accusative',
      title: 'Accusative Case',
      explanation:
        'When a noun is the direct object of a verb — the thing being acted on — it is in the accusative case. For feminine and neuter nouns the article does not change. For masculine nouns only: "der" becomes "den" and "ein" becomes "einen". This is the most common case change you will encounter.',
      examples: [
        { de: 'Ich sehe den Mann.', en: 'I see the man.' },
        { de: 'Sie kauft einen Apfel.', en: 'She buys an apple.' },
        { de: 'Er hat die Katze.', en: 'He has the cat.' },
      ],
      transition: "Jetzt üben wir. I'll give you some article practice.",
    },
    {
      num: 6,
      slug: 'negation',
      title: 'Negation: nicht and kein',
      explanation:
        'German has two ways to say "no" or "not". Use "nicht" to negate a verb, an adjective, or a noun that already has a definite article. Use "kein" (masculine/neuter) or "keine" (feminine and plural) where you would have used "ein/eine" in the positive. Use "keinen" for masculine nouns in accusative. Rule of thumb: if you would say "ein/eine", replace it with kein/keine; otherwise use nicht.',
      examples: [
        { de: 'Ich schlafe nicht.', en: 'I am not sleeping.' },
        { de: 'Ich habe keinen Hund.', en: "I don't have a dog." },
        { de: 'Das ist keine Schule.', en: 'That is not a school.' },
      ],
      transition: "Jetzt üben wir. I'll give you some negation practice.",
    },
    {
      num: 7,
      slug: 'modal-verbs',
      title: 'Modal Verbs',
      explanation:
        'Modal verbs express ability, necessity, or desire. The main A1 modals are können (can), müssen (must), and möchten (would like). With a modal verb, the conjugated modal goes in position 2 and the main verb in its infinitive form moves to the end of the sentence. This two-verb pattern is called the verb bracket.',
      examples: [
        { de: 'Ich kann gut schwimmen.', en: 'I can swim well.' },
        { de: 'Du musst jetzt schlafen.', en: 'You must sleep now.' },
        { de: 'Er möchte einen Kaffee trinken.', en: 'He would like to drink a coffee.' },
      ],
      transition: "Jetzt üben wir. I'll give you some modal verb practice.",
    },
    {
      num: 8,
      slug: 'separable-verbs',
      title: 'Separable Verbs',
      explanation:
        'Some German verbs have a detachable prefix. In a present-tense sentence, the prefix breaks off and moves to the end of the sentence; the conjugated part stays in position 2. Common examples: anrufen (to call), aufstehen (to get up), einkaufen (to shop), mitkommen (to come along).',
      examples: [
        { de: 'Ich rufe dich an.', en: 'I will call you.' },
        { de: 'Er steht um sieben auf.', en: 'He gets up at seven.' },
        { de: 'Wir kaufen heute ein.', en: 'We are shopping today.' },
      ],
      transition: "Jetzt üben wir. I'll give you some word-order practice with separable verbs.",
    },
    {
      num: 9,
      slug: 'dative-prepositions',
      title: 'Dative Prepositions',
      explanation:
        'Six common prepositions always require the dative case: mit (with), bei (at/with), nach (after/to), aus (from/out of), von (from/of), zu (to). After these prepositions, the articles change: der → dem, die → der, das → dem, ein → einem, eine → einer. You do not need the full dative table yet — just the forms that follow these six fixed prepositions.',
      examples: [
        { de: 'Ich fahre mit dem Bus.', en: 'I travel by bus.' },
        { de: 'Sie kommt aus der Schule.', en: 'She is coming from school.' },
        { de: 'Wir gehen zu dem Supermarkt.', en: 'We are going to the supermarket.' },
      ],
      transition: "Jetzt üben wir. I'll give you some article practice after dative prepositions.",
    },
    {
      num: 10,
      slug: 'perfekt',
      title: 'Perfekt (Past Tense)',
      explanation:
        'German uses the Perfekt tense to talk about past events in conversation. It is built from two parts: a conjugated auxiliary verb in position 2, and a past participle at the end of the sentence. Most verbs use "haben" as the auxiliary; verbs of motion or change of state (gehen, fahren, kommen) use "sein". Regular past participles are ge- + stem + -(e)t (e.g. gemacht, gelernt). Many common verbs are irregular (e.g. gegessen, getrunken, gesehen).',
      examples: [
        { de: 'Ich habe gegessen.', en: 'I ate / I have eaten.' },
        { de: 'Sie ist nach Hause gegangen.', en: 'She went home.' },
        { de: 'Wir haben Deutsch gelernt.', en: 'We learned German.' },
      ],
      transition: "Jetzt üben wir. I'll give you some Perfekt conjugation practice.",
    },
  ]

  const rows = topics
    .map(
      (t) => `
      <section class="topic">
        <h2>${t.num}. ${t.title}</h2>
        <div class="explanation">${t.explanation}</div>
        <table>
          <thead><tr><th>German</th><th>English</th></tr></thead>
          <tbody>
            ${t.examples.map((e) => `<tr><td lang="de">${e.de}</td><td>${e.en}</td></tr>`).join('')}
          </tbody>
        </table>
        <div class="transition"><strong>Voice transition:</strong> ${t.transition}</div>
        <div class="correction-box">
          <label>Correction / notes for topic ${t.num}:</label>
          <textarea rows="3" placeholder="ok — or describe what needs to change"></textarea>
        </div>
      </section>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Iris A1 Grammar — Lesson Draft Review</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 16px;
      line-height: 1.6;
      max-width: 680px;
      margin: 0 auto;
      padding: 16px;
      color: #111;
    }
    h1 { font-size: 1.3rem; margin-bottom: 4px; }
    .meta { color: #555; font-size: 0.9rem; margin-bottom: 24px; }
    .topic {
      border: 1px solid #ddd;
      border-radius: 8px;
      padding: 16px;
      margin-bottom: 24px;
    }
    h2 { font-size: 1.1rem; margin-top: 0; margin-bottom: 8px; }
    .explanation { margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th { text-align: left; font-size: 0.8rem; color: #555;
         border-bottom: 1px solid #ddd; padding: 4px 0; }
    td { padding: 6px 0; border-bottom: 1px solid #f0f0f0;
         font-size: 0.95rem; vertical-align: top; }
    td:first-child { font-weight: 500; padding-right: 12px; }
    td[lang="de"] { color: #1a1a2e; }
    .transition {
      font-size: 0.85rem; color: #555; margin-bottom: 12px;
      background: #f8f8f8; padding: 8px 10px; border-radius: 4px;
    }
    .correction-box label {
      display: block; font-size: 0.85rem; color: #666; margin-bottom: 4px;
    }
    textarea {
      width: 100%; font-size: 16px; padding: 8px;
      border: 1px solid #ccc; border-radius: 4px; resize: vertical;
    }
    .note {
      background: #fffbea; border: 1px solid #f5c518;
      border-radius: 6px; padding: 12px 14px; margin-bottom: 20px;
      font-size: 0.9rem;
    }
  </style>
</head>
<body>
  <h1>Iris A1 Grammar — Lesson Draft</h1>
  <p class="meta">Draft 2026-12-11 &middot; 10 topics &middot; Architect review</p>
  <div class="note">
    This is a draft for your review. Notes are not saved — reply to the
    originator inbox message with any corrections, referencing the topic
    number. The build directive goes to iris-worker after your approval.
  </div>
  ${rows}
</body>
</html>`

  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

// ---------------------------------------------------------------------------
// Test-only exports — imported only by tests/email-confirmation.test.ts
// These functions are already in the production bundle (called by the main
// handler) so exporting them adds no bundle size.
// ---------------------------------------------------------------------------
export { handleConfirmEmail, handleResendEmail }
