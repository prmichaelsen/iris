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
import { EmojiStripBuffer, stripEmoji } from './emoji-strip'
import {
  preflightCheck,
  debitTurn,
  maybeGrantCompTopUp,
  grantWelcomeCredits,
  createCheckoutSession,
  handleStripeWebhook,
  getBillingPageData,
  getActivityPage,
  runExpiredCreditRefunds,
  CUSTOM_MIN_CENTS,
  CUSTOM_MAX_CENTS,
  PACKS,
  type PackId,
  type BillingActivityFilter,
} from './billing'
import { findLanguage } from '../client/languages'
import {
  buildClientBundle,
  runWeblabRolloutAdvances,
  FEATURE_KEYS_FOR_CLIENT,
} from './weblab'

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
import { runProviderAlerts, sendReactiveAlert } from './provider-checks'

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
    // 15-min cron: advance weblab rollout steps.
    // Configured via wrangler.toml [triggers] crons = ["*/15 * * * *"].
    await runWeblabRolloutAdvances(env.DB).catch((e) =>
      console.warn('[iris] runWeblabRolloutAdvances failed:', e),
    )

    // Daily cron (0 2 * * *): only run time-sensitive daily jobs at 02:00.
    // The 15-min cron also fires at 02:00 so guard with cron string check.
    if (event.cron === '0 2 * * *') {
      // Refund purchased credits still unused after 12 months.
      await runExpiredCreditRefunds(env)
      // Daily provider balance checks and secret expiry reminders.
      await runProviderAlerts(env).catch((e) =>
        console.warn('[iris] runProviderAlerts failed:', e),
      )
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/voice') {
      return handleWebSocket(request, env, ctx)
    }

    // v2 WebSocket route — routed to IrisConversationDO (one DO per user).
    // Gate: iris-architecture-v2 weblab flag (everyone still on v1).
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

    if (url.pathname === '/api/auth/signup' && request.method === 'POST') {
      return handleSignup(request, env, ctx)
    }
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      return handleLogin(request, env)
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      return handleLogout(request, env)
    }
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      return handleMe(request, env, ctx)
    }
    if (url.pathname === '/api/auth/reset-request' && request.method === 'POST') {
      return handlePasswordResetRequest(request, env)
    }
    if (url.pathname === '/api/auth/confirm-email' && request.method === 'GET') {
      return handleConfirmEmail(request, env)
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

    if (url.pathname === '/api/tts' && request.method === 'GET') {
      return handleTTSReplay(request, env)
    }

    if (url.pathname === '/api/quizzes' && request.method === 'GET') {
      return handleListQuizzes(request, env)
    }
    const quizDetailMatch = url.pathname.match(/^\/api\/quizzes\/([A-Za-z0-9]+)$/)
    if (quizDetailMatch && request.method === 'GET') {
      return handleGetQuiz(request, env, quizDetailMatch[1])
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
    if (url.pathname === '/api/billing/refund' && request.method === 'POST') {
      return handleBillingRefund(request, env)
    }

    if (url.pathname === '/api/progress' && request.method === 'GET') {
      return handleProgress(request, env)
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

    if (url.pathname === '/api/client-log' && request.method === 'POST') {
      return handleClientLog(request, env)
    }

    if (url.pathname === '/healthz') {
      return Response.json({ ok: true })
    }

    if (url.pathname === '/grammar-review' && request.method === 'GET') {
      return handleGrammarReview()
    }

    return env.ASSETS.fetch(request)
  },
}

// ---- Auth routes ----

interface AuthBody {
  email?: unknown
  password?: unknown
  lang?: unknown
}

async function handleSignup(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  let body: AuthBody
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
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

  // Fire-and-forget: grant welcome credits + send confirmation email.
  ctx.waitUntil(
    Promise.all([
      grantWelcomeCredits(env.DB, userId).catch((err) =>
        console.warn('[iris] welcome credits grant failed for new user:', err),
      ),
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

  const confirmLink = `https://askiris.site/api/auth/confirm-email?token=${encodeURIComponent(rawToken)}`
  await emailSvc.sendEmail({ to: email, template: 'signup-confirmation', locale, data: { email, confirmLink } })
  console.log('[iris] confirmation email sent to', email)
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  let body: AuthBody
  try {
    body = await request.json()
  } catch {
    return jsonError('Invalid JSON', 400)
  }
  const email = normalizeEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : null
  if (!email || !password) return jsonError('Email and password required', 400)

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
  if (!user) return jsonError('Invalid email or password', 401)
  const ok = await verifyPassword(password, user.password_hash)
  if (!ok) return jsonError('Invalid email or password', 401)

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
async function handlePasswordResetRequest(request: Request, env: Env): Promise<Response> {
  // Check if transactional email is configured before doing anything
  if (!env.MANDRILL_API_KEY) {
    return Response.json({ error: 'password_reset_unavailable' }, { status: 503 })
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
      const resetLink = `https://askiris.site/reset-password?token=${encodeURIComponent(rawToken)}`
      emailSvc.sendEmail({ to: email, template: 'reset-password', locale, data: { email, resetLink } })
        .catch((err) => console.warn('[iris] reset email send failed:', err))
      console.log('[iris] password reset email queued for', email)
    } else {
      console.log('[iris] password reset token created (no email service configured)')
    }
  }

  // Always return 200 (don't reveal whether email exists)
  return Response.json({ ok: true })
}

/**
 * Email confirmation — GET /api/auth/confirm-email?token=X
 *
 * Verifies the token, marks email_verified_at on the user, then
 * redirects to the home page with a ?confirmed=1 query param so the
 * UI can show a "Email confirmed" toast.
 */
async function handleConfirmEmail(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const rawToken = url.searchParams.get('token')
  if (!rawToken) return jsonError('Missing token', 400)

  const tokenHash = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken))),
  ).map((b) => b.toString(16).padStart(2, '0')).join('')

  const now = Math.floor(Date.now() / 1000)
  const row = await env.DB
    .prepare(
      `SELECT id, user_id FROM email_confirmation_tokens
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`,
    )
    .bind(tokenHash, now)
    .first<{ id: string; user_id: string }>()

  if (!row) {
    // Token invalid, expired, or already used — redirect to home with error flag
    return Response.redirect('https://askiris.site/?confirm_error=1', 302)
  }

  // Mark token used and confirm email atomically
  await env.DB.batch([
    env.DB.prepare('UPDATE email_confirmation_tokens SET used_at = ? WHERE id = ?').bind(now, row.id),
    env.DB.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?').bind(now, row.user_id),
  ])

  return Response.redirect('https://askiris.site/?confirmed=1', 302)
}

async function handleMe(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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
    user: { id: session.user.id, email: session.user.email, targetLang },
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

// ---- TTS replay endpoint ----
// Lazy TTS for history turns that have no cached audio blob.
// Auth-gated: session must own the conversation that contains the message.
async function handleTTSReplay(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return jsonError('unauthorized', 401)

  const url = new URL(request.url)
  const messageId = url.searchParams.get('message_id')
  const word = url.searchParams.get('word')

  // ---- Word pronunciation path ----
  // GET /api/tts?word=<lemma-with-article>
  // Speaks a German word (e.g. "fahren", "die Tüte") in Iris's voice.
  if (word !== null) {
    const text = word.trim()
    if (!text) return jsonError('word must not be empty', 400)
    if (text.length > 150) return jsonError('word too long', 400)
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
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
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
        // Cache for 24 h — word pronunciation is stable.
        'Cache-Control': 'private, max-age=86400',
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
    .bind(session.userId)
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

  const normalized = lemma.trim().toLowerCase().replace(/[.,!?;:"'()\[\]]/g, '')
  if (!normalized) return jsonError('lemma empty after normalization', 400)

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
    .bind(session.userId, normalized, gloss, INSERT_PRIORITY, now, now, INSERT_PRIORITY, now)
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
    .bind(session.userId, normalized)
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
  const data = await getBillingPageData(env.DB, session.user.id, { filter })
  return Response.json(data)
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

async function handleBillingRefund(request: Request, env: Env): Promise<Response> {
  const session = await getCurrentUser(env.DB, request)
  if (!session) return new Response('Unauthorized', { status: 401 })

  const key = env.STRIPE_SECRET_KEY
  if (!key) return jsonError('Stripe not configured', 503)

  let body: { payment_intent_id?: unknown }
  try { body = await request.json() } catch { return jsonError('Invalid JSON', 400) }

  const piId = typeof body.payment_intent_id === 'string' ? body.payment_intent_id.trim() : ''
  if (!piId.startsWith('pi_')) return jsonError('payment_intent_id required', 400)

  const resp = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ payment_intent: piId }).toString(),
  })

  if (!resp.ok) {
    const err = await resp.text()
    console.error('[iris] refund error:', err)
    return jsonError(`Refund failed: ${resp.status}`, 502)
  }

  const refund = await resp.json() as { id: string; status: string }
  return Response.json({ refund_id: refund.id, status: refund.status })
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
    const cards = content.cards as Array<{ card_id: string; sentence: string }>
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
        }
      }
      if (spec.kind === 'gender-pick') {
        const selectedArticle =
          ans && ans.kind === 'gender-pick' ? ans.selected_article : 'der'
        return {
          item_id: spec.item_id,
          kind: 'gender-pick',
          noun: spec.noun,
          correct_article: spec.correct_article,
          selected_article: selectedArticle,
          correct: isCorrect,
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

async function handleWebSocket(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response('Expected WebSocket', { status: 426 })
  }

  const session = await getCurrentUser(env.DB, request)
  if (!session) {
    return new Response('Unauthorized', { status: 401 })
  }
  const userId = session.user.id

  // Idempotently seed user_progress + user_points on every WS connect.
  // No-op if rows already exist (INSERT OR IGNORE). Guards against users
  // who signed up before the signup-time call was added, and ensures the
  // rows exist before any tool call that FKs to user_progress.
  await ensureUserProgress(env.DB, userId)

  // Idempotent welcome-credits retry: grantWelcomeCredits uses
  // INSERT OR IGNORE, so calling on every connect is safe. Guards
  // against the race where the signup-time call failed silently and
  // the user ended up with 0 credits and no way to get the grant again.
  grantWelcomeCredits(env.DB, userId).catch((err) =>
    console.warn('[iris billing] welcome-credits retry failed:', err),
  )

  const pair = new WebSocketPair()
  const client = pair[0]
  const server = pair[1]

  server.accept()
  console.log(`[iris] client connected (user=${session.user.email})`)

  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

  // Load the user's saved target language (set last time they picked one).
  const savedLang = await env.DB
    .prepare('SELECT target_lang_code AS code, target_lang_name AS name, target_lang_english AS english FROM users WHERE id = ?')
    .bind(userId)
    .first<{ code: string | null; name: string | null; english: string | null }>()
  let targetLang: { code: string; name: string; english: string } | null =
    savedLang && savedLang.code && savedLang.name && savedLang.english
      ? { code: savedLang.code, name: savedLang.name, english: savedLang.english }
      : null
  let nextLanguage: string | undefined = targetLang?.code

  // Load character state from session (or use default)
  const sessionState = await env.DB
    .prepare('SELECT active_character, active_quest, current_region, active_voice_id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(userId)
    .first<{
      active_character: string | null
      active_quest: string | null
      current_region: string | null
      active_voice_id: string | null
    }>()

  let activeCharacterId = sessionState?.active_character || 'iris'
  let activeQuest = sessionState?.active_quest || null
  let currentRegion = sessionState?.current_region || 'berlin'
  let activeVoiceId = sessionState?.active_voice_id || DEFAULT_VOICE_ID

  // Load the character definition
  let activeCharacter = getCharacter(activeCharacterId) || getCharacter('iris')!

  // Bug 2 fix: Heal inconsistent session state before notifying the client.
  // Karl (or any non-Iris character) is only valid while a quest is active.
  // If D1 shows no active quest but a non-Iris character, the session row is
  // stale — a D1 read-replica lag after quests:complete ran but before the
  // replica caught up. Default to Iris, which is always correct here.
  let healedToIris = false
  if (!activeQuest && activeCharacterId !== 'iris') {
    activeCharacterId = 'iris'
    activeCharacter = getCharacter('iris')!
    activeVoiceId = DEFAULT_VOICE_ID
    healedToIris = true
  }

  // Sync voice ID with character (in case they got out of sync)
  if (activeCharacter.voice_id !== activeVoiceId) {
    activeVoiceId = activeCharacter.voice_id
  }

  // Notify client of current character and voice
  server.send(
    JSON.stringify({
      type: 'character_state',
      character_id: activeCharacterId,
      character_name: activeCharacter.name,
      voice_id: activeVoiceId,
      quest_id: activeQuest,
      region: currentRegion,
    }),
  )

  // Find or create the conversation for the user's current language.
  // conversationId is mutable so language-switch can swap it in the WS handler.
  let conversationId = await getOrCreateConversationForLanguage(env.DB, userId, targetLang?.code ?? null)

  // Send the languages the user already has chats in (for Change Language sheet).
  await sendUserChats(env.DB, userId, server)

  // Initialize conversation state for strike tracking
  const conversationState = getOrCreateConversationState(conversationId, activeCharacterId, activeQuest || undefined)

  // Send timer config to client if this character uses timers
  const timerDuration = getCharacterTimerConfig(activeCharacterId)
  if (timerDuration !== null) {
    server.send(
      JSON.stringify({
        type: 'timer_config',
        enabled: true,
        duration_ms: timerDuration,
      }),
    )
  }

  // Load history from D1 (cap at most recent 100 turns to keep context manageable)
  const HISTORY_CAP = 100
  const fullHistory: Anthropic.MessageParam[] = await loadHistory(env.DB, conversationId)
  const history = fullHistory.slice(-HISTORY_CAP)
  console.log(`[iris] loaded ${fullHistory.length} prior messages for conversation ${conversationId}, sending last ${history.length}`)

  // If session state was healed (non-Iris character with no active quest),
  // inject a hidden user-side note so the model knows Iris is now speaking.
  // Not persisted to D1 — only in the in-memory context for this session.
  if (healedToIris) {
    history.push({ role: 'user', content: 'Iris is now speaking.' })
  }

  // Send the loaded history to the client so it can render past turns.
  // Uses loadHistoryForClient (capped to CLIENT_HISTORY_CAP visible rows) so the
  // payload stays under CF's 1MB WebSocket message limit.  Wrapped in try/catch
  // so an oversized payload never crashes the Worker and prevents all connections.
  if (history.length > 0) {
    try {
      const clientHistory = await loadHistoryForClient(env.DB, conversationId)
      server.send(
        JSON.stringify({
          type: 'history',
          turns: clientHistory.map((m) => {
            const charId = m.character || 'iris'
            const charDef = charId !== 'iris' ? getCharacter(charId) : null
            const speakerName = charDef ? charDef.name : (charId === 'iris' ? 'Iris' : charId)
            // Deduplicate repeated text before sending to client.
            const dedupedBlocks = m.content_blocks
              ? m.content_blocks.map((b) => {
                  if (b.type === 'text' && typeof (b as any).text === 'string') {
                    return { ...b, text: deduplicateRepeatedText((b as any).text as string) }
                  }
                  return b
                })
              : null
            return {
              role: m.role,
              text: dedupedBlocks
                ? dedupedBlocks.filter((b): b is import('../shared/types/widgets').TextContentBlock => b.type === 'text').map((b) => b.text).join('')
                : (isJson(m.content) || m.content === '(tool interaction)' ? '' : m.content),
              content_blocks: dedupedBlocks,
              speakerName: m.role === 'assistant' ? speakerName : undefined,
              messageId: m.id,
              characterId: m.role === 'assistant' ? charId : undefined,
              status: m.status || 'complete',
            }
          }),
        }),
      )
    } catch (err) {
      // History payload too large or D1 error — log and continue.
      // The connection still works; the user just won't see past history.
      console.error('[iris] loadHistoryForClient failed, skipping history send:', err)
    }
  }

  const send = (payload: Record<string, unknown>) => {
    try {
      server.send(JSON.stringify(payload))
    } catch (err) {
      if (payload.type === 'widget') {
        console.error('[iris] send: failed to deliver widget —', String(err))
      }
      /* socket closed */
    }
  }

  // Track in-flight widget_answer DB writes per widget so widget_finish
  // can wait for all writes to settle before querying widget_answers.
  // key = widget_id; value = array of still-pending write Promises.
  const pendingAnswerWrites: Map<string, Promise<void>[]> = new Map()

  // Resume: send any in-progress widget sessions so the client can resume at
  // the right card with earlier answers shown.
  {
    const inProgressRes = await env.DB
      .prepare(
        `SELECT * FROM widget_sessions
         WHERE conversation_id = ? AND status = 'in_progress'
         ORDER BY position ASC`,
      )
      .bind(conversationId)
      .all<WidgetSessionRow>()
    if (inProgressRes.results && inProgressRes.results.length > 0) {
      const sessionsWithAnswers = await Promise.all(
        inProgressRes.results.map(async (session) => {
          const answersRes = await env.DB
            .prepare(
              `SELECT item_index, answer, is_correct
               FROM widget_answers WHERE widget_session_id = ? ORDER BY item_index ASC`,
            )
            .bind(session.id)
            .all<{ item_index: number; answer: string; is_correct: number | null }>()
          // Build widget payload for client-side restore.
          // Strip correct_map (server-side grading only) and inject widget_id.
          // Sent even when current_item = 0 / no answers so zero-answer sessions
          // restore correctly after app-switch (a restore gated on answers.length
          // would silently miss the opened-but-not-started case).
          let widgetPayload: Record<string, unknown> | null = null
          try {
            const c = JSON.parse(session.content) as Record<string, unknown>
            const { correct_map: _, ...rest } = c
            widgetPayload = { ...rest, widget_id: session.id }
          } catch { /* malformed content — skip payload */ }
          return {
            widget_id: session.id,
            session_type: session.type,
            current_item: session.current_item,
            message_id: session.message_id,
            widget_payload: widgetPayload,
            answers: (answersRes.results || []).map((a) => ({
              item_index: a.item_index,
              answer: JSON.parse(a.answer) as unknown,
              is_correct: a.is_correct === null ? null : a.is_correct === 1,
            })),
          }
        }),
      )
      send({ type: 'widget_in_progress', sessions: sessionsWithAnswers })
    }
  }

  // Abandoned sessions: send their IDs so the client can render them
  // collapsed/read-only.
  {
    const abandonedRes = await env.DB
      .prepare(
        `SELECT id FROM widget_sessions
         WHERE conversation_id = ? AND status = 'abandoned'`,
      )
      .bind(conversationId)
      .all<{ id: string }>()
    if (abandonedRes.results && abandonedRes.results.length > 0) {
      send({
        type: 'widget_abandoned',
        widget_ids: abandonedRes.results.map((r) => r.id),
      })
    }
  }

  // Script display preference: 'native' | 'romanized' | 'both' | null (null = not yet set).
  // Only relevant for non-Latin-script languages. null triggers the first-use prompt.
  let scriptMode: 'native' | 'romanized' | 'both' | null = null
  if (targetLang?.code) {
    const langMeta = findLanguage(targetLang.code)
    if (langMeta?.romanization) {
      const prefRow = await env.DB
        .prepare('SELECT script_mode FROM user_script_preferences WHERE user_id = ? AND lang_code = ?')
        .bind(userId, targetLang.code)
        .first<{ script_mode: string }>()
      if (prefRow) {
        scriptMode = prefRow.script_mode as 'native' | 'romanized' | 'both'
      } else {
        // No preference yet — prompt the user to pick one before the first turn.
        send({
          type: 'script_preference_prompt',
          lang_code: targetLang.code,
          lang_name: targetLang.name,
          romanization_system: langMeta.romanization.system,
          example_native: langMeta.romanization.example_native,
          example_roman: langMeta.romanization.example_roman,
        })
      }
    }
  }

  // Shared turn pipeline: takes a finalized user transcript and runs the
  // Claude tool-loop, persists messages, streams TTS, and emits done.
  // Used by both PTT (after Scribe transcribes the held blob) and live mode
  // (on each committed_transcript from Scribe v2 Realtime).

  // Set to true by activity_cancel message; the tool loop checks after
  // executeToolCall completes to convert the result into a cancelled badge.
  let activityCancelPending = false
  // Last failed activity tool — stored so activity_retry can re-run it.
  let lastFailedActivityTool: string | null = null

  const runTurn = async (
    transcript: string,
    sttModel = 'scribe_v2_realtime',
    opts: { silent?: boolean; msgCharacter?: string } = {},
  ): Promise<void> => {
    const t_turn_start = Date.now()
    // Billing preflight — block the turn if the user has insufficient credits
    const preflight = await preflightCheck(env.DB, userId)
    console.log(`[iris-timing] preflight=${Date.now() - t_turn_start}ms balance=${preflight.balance} ok=${preflight.ok} userId=${userId}`)
    if (!preflight.ok) {
      send({ type: 'billing_blocked', balance: preflight.balance })
      send({ type: 'done' })
      return
    }

    if (!opts.silent) {
      send({ type: 'transcript', text: transcript })
    }
    history.push({ role: 'user', content: transcript })
    await persistMessage(env.DB, conversationId, 'user', transcript, opts.msgCharacter ?? 'user')
    console.log(`[iris-timing] user-persist=${Date.now() - t_turn_start}ms`)

    // Open a streaming row for this response before Iris starts talking.
    // The heartbeat keeps updated_at fresh so the 5-min stale check in
    // loadHistory never incorrectly marks an active turn as abandoned.
    let currentAssistantMsgId = newId()
    {
      const t = nowSec()
      await env.DB
        .prepare(
          `INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
           VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`,
        )
        .bind(currentAssistantMsgId, conversationId, activeCharacterId, t, t)
        .run()
      console.log(`[iris-timing] asst-insert=${Date.now() - t_turn_start}ms`)
    }
    let heartbeatTimer: ReturnType<typeof setInterval> | null = setInterval(() => {
      env.DB
        .prepare(`UPDATE messages SET updated_at = ? WHERE id = ? AND status = 'streaming'`)
        .bind(nowSec(), currentAssistantMsgId)
        .run()
        .catch(() => {})
    }, 30_000)
    const stopHeartbeat = () => {
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer)
        heartbeatTimer = null
      }
    }

    recordUserResponse(conversationId)
    // Track token usage across all Claude iterations for end-of-turn billing
    let turnInputTokens  = 0
    let turnOutputTokens = 0

    if (characterUsesTimer(activeCharacterId)) {
      send({ type: 'timer_stop' })
    }

    const vocab = targetLang
      ? await pickVocab(env.DB, userId, targetLang.code, 5)
      : []
    console.log(`[iris-timing] vocab=${Date.now() - t_turn_start}ms`)

    const tools = getTools(targetLang)
    let fullAssistantText = ''
    const turnWidgetBlocks: WidgetContentBlock[] = []

    // Content blocks (text + tool_badge interleaved) for per-turn persistence.
    // Declared `let` so it can be reset when a character switch requires a
    // separate D1 message for each speaker segment.
    let contentBlocks: ContentBlock[] = []
    // Text currently accumulating for the current TextContentBlock segment.
    let contentBlockText = ''
    // Per-voice segments for TTS. Flushed when a character switch occurs so
    // each speaker's text is TTS'd with the correct ElevenLabs voice.
    let voiceSegmentText = ''
    const voiceSegments: { text: string; voiceId: string }[] = []

    // ---- Streaming TTS state ----
    // Attempts ElevenLabs WebSocket input streaming for lower time-to-first-audio.
    // If the WS upgrade fails (e.g. model not supported) we fall back to the
    // voiceSegments batch approach (same as before).
    let streamingTTSHandle: StreamingTTSHandle | null = null
    // Buffer for text that arrives while the WS is still opening.
    let streamingTTSBuffer = ''
    // Promise that resolves to the handle or null (on failure) — prevents
    // multiple concurrent opens for the same segment.
    let streamingTTSOpenPromise: Promise<StreamingTTSHandle | null> | null = null
    // Set to true when the WebSocket upgrade fails; causes fallback to batch.
    let streamingTTSFailed = false
    // Timestamp for time-to-first-audio measurement (server side).
    const ttsStartedAt = Date.now()

    /** Open streaming TTS for the given voice if not already open. */
    const openSTTS = (voiceId: string): void => {
      if (streamingTTSFailed || streamingTTSHandle || streamingTTSOpenPromise) return
      streamingTTSOpenPromise = openStreamingTTS(server, voiceId, env)
        .then((handle) => {
          streamingTTSHandle = handle
          // Flush any text that arrived while the WS was opening.
          if (streamingTTSBuffer) {
            handle.sendText(streamingTTSBuffer)
            streamingTTSBuffer = ''
          }
          console.log(`[iris] streaming TTS opened, voice=${voiceId}`)
          return handle
        })
        .catch((err) => {
          console.warn('[iris] streaming TTS unavailable, falling back to batch:', err?.message ?? err)
          streamingTTSFailed = true
          streamingTTSBuffer = ''
          return null
        })
    }

    // Max wall-time we will wait for ElevenLabs to send is_final after EOS.
    // Without this guard, a hung ElevenLabs WS (no is_final, no close event)
    // keeps the CF Worker alive indefinitely → loadShed for all users.
    const FLUSH_STTS_TIMEOUT_MS = 15_000

    /**
     * Finish the current streaming TTS segment and wait for all audio to arrive.
     * After this resolves, the client has received all audio for this segment.
     * Resets state so the next segment opens a fresh connection.
     * Guards with a 15s timeout so a stalled ElevenLabs WS never blocks the Worker.
     */
    const flushSTTS = async (): Promise<void> => {
      const withTimeout = (p: Promise<void>): Promise<void> =>
        Promise.race([
          p,
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('flushSTTS timeout')), FLUSH_STTS_TIMEOUT_MS),
          ),
        ])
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
        console.warn('[iris] flushSTTS:', err instanceof Error ? err.message : err)
        streamingTTSHandle?.abort()
        streamingTTSHandle = null
        streamingTTSOpenPromise = null
      }
    }

    // Flush accumulated text into a TextContentBlock.
    // Deduplicates repeated paragraphs before storing to prevent cascade.
    const flushTextBlock = () => {
      if (contentBlockText.trim()) {
        contentBlocks.push({ type: 'text', text: deduplicateRepeatedText(contentBlockText) })
        contentBlockText = ''
      }
    }

    // Activity tools are those that produce a widget bubble.
    // These get a spinner / cancel / retry treatment.
    const isActivityTool = (toolName: string): boolean =>
      toolName === 'flashcard' || toolName === 'flashcard_freeform' ||
      toolName === 'generate_quiz' || toolName === 'definition' ||
      toolName === 'fill_blank'

    const getActivityStartLabel = (toolName: string): string => {
      if (toolName === 'flashcard' || toolName === 'flashcard_freeform') return 'Flashcard'
      if (toolName === 'generate_quiz') return 'Quiz'
      if (toolName === 'definition') return 'Definition card'
      if (toolName === 'fill_blank') return 'Fill-in-the-blank'
      return 'Activity'
    }

    const getActivityIcon = (toolName: string): string => {
      if (toolName === 'flashcard' || toolName === 'flashcard_freeform') return 'layers'
      if (toolName === 'generate_quiz') return 'list-checks'
      if (toolName === 'definition') return 'book-open'
      if (toolName === 'fill_blank') return 'pen-line'
      return 'layers'
    }

    // Return a user-visible badge for a tool call, or null for internal tools.
    const makeBadge = (
      toolName: string,
      toolInput: Record<string, unknown>,
      resultJson: string,
    ): ToolBadgeContentBlock | null => {
      let resultObj: Record<string, unknown> = {}
      try { resultObj = JSON.parse(resultJson) } catch { /* non-JSON */ }
      const isError = !!(resultObj.error)

      // Extract a user-readable error string from either a plain string error
      // or the nested {code, message} shape returned by quests/study_list.
      const extractErrDetail = (err: unknown): string | undefined => {
        if (typeof err === 'string') return err
        if (err && typeof err === 'object' && 'message' in err && typeof (err as Record<string, unknown>).message === 'string') {
          return (err as Record<string, unknown>).message as string
        }
        return undefined
      }

      if (toolName === 'quests') {
        const action = toolInput.action as string
        if (action === 'activate') {
          if (isError) {
            const errDetail = extractErrDetail(resultObj.error)
            return { type: 'tool_badge', label: 'Could not start quest', status: 'error', icon: 'alert-circle',
              error_heading: "Couldn't start the quest",
              ...(errDetail && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }),
            }
          }
          const charName = (resultObj.character as { name?: string } | undefined)?.name ?? 'character'
          return { type: 'tool_badge', label: `Quest started: ${charName}`, status: 'success', icon: 'play-circle' }
        }
        if (action === 'complete') {
          if (isError) {
            const errDetail = extractErrDetail(resultObj.error)
            return { type: 'tool_badge', label: 'Could not end quest', status: 'error', icon: 'alert-circle',
              error_heading: "Couldn't end the quest",
              ...(errDetail && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }),
            }
          }
          // Silent no-op when no active quest — skipped flag set by completeQuest
          if (resultObj.skipped) return null
          return { type: 'tool_badge', label: 'Quest ended', status: 'success', icon: 'check-circle' }
        }
        return null // list / details — no badge
      }
      if (toolName === 'study_list') {
        const action = toolInput.action as string
        if (action === 'add') {
          if (isError) {
            const errDetail = extractErrDetail(resultObj.error)
            return { type: 'tool_badge', label: 'Could not save to study list', status: 'error', icon: 'alert-circle',
              error_heading: "Couldn't save to study list",
              ...(errDetail && { error_detail: errDetail }),
            }
          }
          return { type: 'tool_badge', label: 'Saved to study list', status: 'success', icon: 'bookmark' }
        }
        if (action === 'remove') {
          return { type: 'tool_badge', label: 'Removed from study list', status: 'success', icon: 'bookmark-x' }
        }
        return null
      }
      if (toolName === 'flashcard' || toolName === 'flashcard_freeform') {
        const errorDetail = isError && typeof resultObj.error === 'string' ? resultObj.error : undefined
        return {
          type: 'tool_badge', label: 'Flashcard', status: isError ? 'error' : 'success', icon: 'layers',
          ...(isError && { error_detail: errorDetail, tool_name: toolName, tool_input: toolInput }),
        }
      }
      if (toolName === 'generate_quiz') {
        const errorDetail = isError && typeof resultObj.error === 'string' ? resultObj.error : undefined
        return {
          type: 'tool_badge', label: isError ? 'Could not start quiz' : 'Quiz started', status: isError ? 'error' : 'success', icon: 'list-checks',
          ...(isError && { error_detail: errorDetail, tool_name: toolName, tool_input: toolInput }),
        }
      }
      if (toolName === 'definition') {
        const errorDetail = isError && typeof resultObj.error === 'string' ? resultObj.error : undefined
        return {
          type: 'tool_badge', label: 'Definition card', status: isError ? 'error' : 'success', icon: 'book-open',
          ...(isError && { error_detail: errorDetail, tool_name: toolName, tool_input: toolInput }),
        }
      }
      if (toolName === 'fill_blank') {
        const errorDetail = isError && typeof resultObj.error === 'string' ? resultObj.error : undefined
        return {
          type: 'tool_badge', label: 'Fill-in-the-blank', status: isError ? 'error' : 'success', icon: 'pen-line',
          ...(isError && { error_detail: errorDetail, tool_name: toolName, tool_input: toolInput }),
        }
      }
      return null // internal tools: set_context, view_progress, regions, debug_state, pen_pals
    }

    for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
      let iterationText = ''
      let t_first_token = 0
      const t_sys_start = Date.now()
      const emojiStrip = new EmojiStripBuffer()
      const systemPrompt = await buildSystemPromptAsync(targetLang, vocab, activeCharacter, env.DB, userId, activeCharacterId, activeQuest || undefined, currentRegion)
      console.log(`[iris-timing] sysprompt=${Date.now() - t_turn_start}ms (sysbuild=${Date.now() - t_sys_start}ms) iter=${iteration}`)
      const stream = anthropic.messages.stream({
        model: MODEL,
        max_tokens: 1024,
        system: systemPrompt,
        messages: sanitizeToolMessages(history),
        ...(tools.length > 0 ? { tools } : {}),
      })

      stream.on('error', (err) => {
        console.error('[iris] stream error (tool-loop path):', err)
      })
      stream.on('text', (rawDelta) => {
        if (!t_first_token) {
          t_first_token = Date.now()
          console.log(`[iris-timing] first-token=${t_first_token - t_turn_start}ms iter=${iteration}`)
        }
        // Strip emoji first (streaming-safe; EmojiStripBuffer buffers partial
        // multi-codepoint sequences), then strip inline markdown (* and **).
        // The system prompt says no emoji and no asterisks, but the LLM
        // occasionally outputs them anyway.
        const emojiStripped = emojiStrip.push(rawDelta)
        if (!emojiStripped) return  // entire delta held as partial sequence tail
        const stripped = stripInlineMarkdown(emojiStripped)
        iterationText += stripped
        fullAssistantText += stripped
        contentBlockText += stripped
        voiceSegmentText += stripped
        if (stripped) send({ type: 'response_text', delta: stripped })

        // Feed text delta to streaming TTS — skip JSON-shaped content that
        // must never be spoken (widget blocks, leftover DB artefacts).
        if (
          stripped &&
          !streamingTTSFailed &&
          !stripped.trimStart().startsWith('[') &&
          !stripped.trimStart().startsWith('{')
        ) {
          if (streamingTTSHandle) {
            streamingTTSHandle.sendText(stripped)
          } else {
            // Buffer until WS opens; open lazily on first text.
            streamingTTSBuffer += stripped
            // widget_finish debrief is always Iris speaking (results recap),
            // even when an NPC character is currently active.
            openSTTS(opts.msgCharacter === '__widget_finish__' ? DEFAULT_VOICE_ID : activeVoiceId)
          }
        }
      })

      const finalMessage = await stream.finalMessage()

      // Flush any held partial sequence from the emoji stripper.
      {
        const tail = emojiStrip.flush()
        if (tail) {
          iterationText += tail
          fullAssistantText += tail
          contentBlockText += tail
          voiceSegmentText += tail
          send({ type: 'response_text', delta: tail })
        }
      }

      // Accumulate token usage for end-of-turn debit
      turnInputTokens  += finalMessage.usage?.input_tokens  ?? 0
      turnOutputTokens += finalMessage.usage?.output_tokens ?? 0

      const textBlocks = finalMessage.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('')
      if (textBlocks && !iterationText) {
        // Strip emoji from non-streamed fallback text too.
        const stripped = stripEmoji(textBlocks)
        fullAssistantText += stripped
        contentBlockText += stripped
        voiceSegmentText += stripped
      }

      const toolUseBlocks = finalMessage.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
      )

      if (finalMessage.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) {
        break
      }

      // Flush text accumulated before this tool batch into contentBlocks.
      flushTextBlock()

      // Emit tool_start for each activity tool so the client shows a loading
      // badge (with spinner) before the voice stream finishes playing.
      // Sent before flushSTTS so the badge appears while Iris is still speaking.
      for (const startBlock of toolUseBlocks) {
        if (isActivityTool(startBlock.name)) {
          send({ type: 'tool_start', label: getActivityStartLabel(startBlock.name), icon: getActivityIcon(startBlock.name) })
        }
      }

      // Flush streaming TTS audio for the pre-tool text so the user hears
      // the text that led up to the tool call before we execute the tool.
      await flushSTTS()
      // Reset streaming state; text after the tool call opens a fresh WS.
      streamingTTSFailed = false
      streamingTTSOpenPromise = null

      history.push({ role: 'assistant', content: finalMessage.content })
      // Persist the tool_use assistant message to D1 so that on the next
      // page load loadHistory returns the actual tool call evidence.
      // Character '__tool_use__' is the sentinel; loadHistoryForClient
      // filters these out so they never render as visible chat bubbles.
      await persistMessage(
        env.DB,
        conversationId,
        'assistant',
        JSON.stringify(finalMessage.content) as unknown as ContentBlock[],
        '__tool_use__',
      )

      // Wrap send to intercept character_state events emitted by tools.
      // This lets us update local closure variables immediately without
      // relying on a D1 re-read which may hit a stale read replica.
      let interceptedCharSwitch: {
        characterId: string
        voiceId: string
        questId: string | null
        region: string
      } | null = null
      const interceptSend = (payload: Record<string, unknown>) => {
        if (payload.type === 'character_state') {
          interceptedCharSwitch = {
            characterId: (payload.character_id as string) || activeCharacterId,
            voiceId: (payload.voice_id as string) || activeVoiceId,
            questId: (payload.quest_id as string | null) ?? null,
            region: (payload.region as string) || currentRegion,
          }
        }
        // If a cancel was received during tool execution, suppress the widget
        // so nothing arrives on the client after the cancelled badge.
        if (activityCancelPending && payload.type === 'widget') {
          console.log('[iris] interceptSend: suppressing widget — activityCancelPending=true')
          return
        }
        if (payload.type === 'widget') {
          console.log('[iris] interceptSend: forwarding widget widget_id=' + (payload.widget as Record<string, unknown>)?.widget_id)
        }
        send(payload)
      }

      const toolResults: Anthropic.ToolResultBlockParam[] = []
      let activityCancelled = false
      for (const block of toolUseBlocks) {
        const result = await executeToolCall(
          block.name,
          block.input as Record<string, unknown>,
          { env, userId, server, send: interceptSend, targetLang, turnWidgetBlocks, conversationId, currentAssistantMsgId, conversationHistory: history },
        )
        // After executeToolCall: check if cancel was requested (may have arrived
        // during the async tool execution via the message event handler).
        if (activityCancelPending && isActivityTool(block.name)) {
          activityCancelPending = false
          activityCancelled = true
          const cancelLabel = getActivityStartLabel(block.name) + ' · cancelled'
          const cancelBadge: ToolBadgeContentBlock = {
            type: 'tool_badge', label: cancelLabel, status: 'cancelled', icon: getActivityIcon(block.name),
          }
          send({ type: 'tool_badge', label: cancelBadge.label, status: cancelBadge.status, icon: cancelBadge.icon })
          contentBlocks.push(cancelBadge)
          // Don't push a tool_result — the orphaned tool_use in history will be
          // cleaned by sanitizeToolMessages on the next API call.
          continue
        }
        // Emit and persist a user-visible tool badge if applicable.
        const badge = makeBadge(block.name, block.input as Record<string, unknown>, result)
        if (badge) {
          send({
            type: 'tool_badge',
            label: badge.label,
            status: badge.status,
            icon: badge.icon,
            ...(badge.error_detail   !== undefined && { error_detail:   badge.error_detail }),
            ...(badge.error_heading  !== undefined && { error_heading:  badge.error_heading }),
            ...(badge.tool_name      !== undefined && { tool_name:      badge.tool_name }),
            ...(badge.tool_input     !== undefined && { tool_input:     badge.tool_input }),
          })
          contentBlocks.push(badge)
          if (badge.status === 'error' && isActivityTool(block.name)) {
            lastFailedActivityTool = block.name
          }
        }
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: result,
        })
      }

      // Cancel: break out of the iteration loop without pushing tool results
      // to history. The cancelled badge in contentBlocks will be persisted at
      // end-of-turn via completeMessage.
      if (activityCancelled) break

      history.push({ role: 'user', content: toolResults })
      // Persist the tool_result user message to D1 to match the tool_use row.
      // This pair is passed through intact by loadHistory and then cleaned by
      // sanitizeToolMessages before each API call.
      await persistMessage(
        env.DB,
        conversationId,
        'user',
        JSON.stringify(toolResults) as unknown as ContentBlock[],
        '__tool_result__',
      )

      // Apply character switch from the intercepted character_state event.
      // This is the primary state-sync path; it bypasses the D1 re-read which
      // can return stale data from a read replica and silently revert state.
      if (interceptedCharSwitch) {
        const { characterId, voiceId, questId, region } = interceptedCharSwitch

        // --- Bug 3 fix: persist current speaker's content blocks as a separate
        // D1 message BEFORE the character switch. This ensures that multi-speaker
        // turns (Iris text → Karl text → Iris debrief) are stored as individual
        // per-speaker messages rather than one merged message, which prevents
        // history replay from mislabeling past bubbles. ---
        if (contentBlocks.length > 0) {
          const hasSpecial = contentBlocks.some((b) => b.type !== 'text')
          const speakerText = contentBlocks
            .filter((b): b is import('../shared/types/widgets').TextContentBlock => b.type === 'text')
            .map((b) => b.text)
            .join('')
          if (speakerText.trim() || hasSpecial) {
            const speakerContent: ContentBlock[] | string = hasSpecial ? contentBlocks : speakerText
            if (characterId !== activeCharacterId) {
              // Character is changing: complete the streaming row for the outgoing
              // speaker and open a fresh streaming row for the incoming character.
              await completeMessage(env.DB, conversationId, currentAssistantMsgId, speakerContent)
              // Let the client associate this bubble with its message ID for
              // translate-swap D1 cache lookups.
              send({ type: 'bubble_message_id', id: currentAssistantMsgId })
              currentAssistantMsgId = newId()
              const t = nowSec()
              await env.DB
                .prepare(
                  `INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
                   VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`,
                )
                .bind(currentAssistantMsgId, conversationId, characterId, t, t)
                .run()
            } else {
              // Voice/quest switch without character change: flush accumulated
              // content to the streaming row but leave it open.
              await appendMessageContent(env.DB, currentAssistantMsgId, speakerContent)
            }
          }
          contentBlocks = []
        }

        // Close the voice segment for the current speaker before the switch.
        if (voiceSegmentText.trim()) {
          voiceSegments.push({ text: voiceSegmentText, voiceId: activeVoiceId })
        }
        voiceSegmentText = ''

        // Flush streaming TTS audio for this speaker before switching voice.
        // After flushSTTS() all audio for this speaker has arrived at the client.
        // Then signal the bubble boundary so the client assigns the audio correctly.
        await flushSTTS()
        if (!streamingTTSFailed) {
          send({ type: 'bubble_audio_flush' })
        }
        // Reset so the next speaker opens a fresh WS with the new voiceId.
        streamingTTSFailed = false
        streamingTTSOpenPromise = null

        if (questId && questId !== activeQuest) {
          resetStrikes(conversationId)
        }
        if (!questId && activeQuest) {
          clearConversationState(conversationId)
          getOrCreateConversationState(conversationId, characterId, undefined)
        }

        if (characterId !== activeCharacterId) {
          const nextCharacter = getCharacter(characterId) || getCharacter('iris')!
          activeCharacter = nextCharacter
          activeCharacterId = characterId
          activeVoiceId = voiceId
        } else if (voiceId !== activeVoiceId) {
          activeVoiceId = voiceId
        }
        activeQuest = questId
        currentRegion = region
      } else {
        // No character_state event: re-read DB for region / quest updates that
        // tools may have committed without sending a character_state event.
        const refreshed = await env.DB
          .prepare(
            'SELECT active_character, active_quest, current_region, active_voice_id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
          )
          .bind(userId)
          .first<{
            active_character: string | null
            active_quest: string | null
            current_region: string | null
            active_voice_id: string | null
          }>()

        if (refreshed) {
          const nextCharacterId = refreshed.active_character || 'iris'
          const nextQuest = refreshed.active_quest
          const nextRegion = refreshed.current_region || currentRegion

          if (nextQuest && nextQuest !== activeQuest) {
            resetStrikes(conversationId)
          }
          if (!nextQuest && activeQuest) {
            clearConversationState(conversationId)
            getOrCreateConversationState(conversationId, nextCharacterId, undefined)
          }

          if (nextCharacterId !== activeCharacterId) {
            const nextCharacter = getCharacter(nextCharacterId) || getCharacter('iris')!
            activeCharacter = nextCharacter
            activeCharacterId = nextCharacterId
            activeVoiceId = refreshed.active_voice_id || nextCharacter.voice_id
          } else if (refreshed.active_voice_id && refreshed.active_voice_id !== activeVoiceId) {
            activeVoiceId = refreshed.active_voice_id
          }
          activeQuest = nextQuest
          currentRegion = nextRegion
        }
      }
    }

    // Flush any text remaining after the final iteration (no-tool case).
    flushTextBlock()

    // Push the final voice segment (covers no-tool case and the last character's text).
    // widget_finish debrief always uses Iris's voice for the results recap.
    if (voiceSegmentText.trim()) {
      voiceSegments.push({ text: voiceSegmentText, voiceId: opts.msgCharacter === '__widget_finish__' ? DEFAULT_VOICE_ID : activeVoiceId })
    }

    stopHeartbeat()

    if (fullAssistantText.trim() || turnWidgetBlocks.length > 0) {
      // Deduplicate before pushing to in-session history. If the LLM streamed
      // "X\n\nX" this turn (a known repetition pattern), subsequent turns in
      // the same session would otherwise see "X\n\nX" in memory and reproduce it.
      history.push({ role: 'assistant', content: deduplicateRepeatedText(fullAssistantText) || '(widget interaction)' })
      // Complete the streaming row for the final (or only) speaker.
      // Earlier speakers' rows were already completed in the interceptedCharSwitch
      // block, so contentBlocks here holds only the last speaker's accumulated blocks.
      const persistBlocks: ContentBlock[] = [...contentBlocks, ...turnWidgetBlocks]
      if (persistBlocks.length > 0) {
        const hasSpecialBlocks = persistBlocks.some((b) => b.type !== 'text')
        const finalSpeakerText = persistBlocks
          .filter((b): b is import('../shared/types/widgets').TextContentBlock => b.type === 'text')
          .map((b) => b.text)
          .join('')
        if (finalSpeakerText.trim() || hasSpecialBlocks) {
          const finalContent: ContentBlock[] | string = hasSpecialBlocks ? persistBlocks : finalSpeakerText
          await completeMessage(env.DB, conversationId, currentAssistantMsgId, finalContent)
          // Signal to the client so it can key translate-swap cache lookups.
          // Sent before `done` so the client can include it on the final Turn.
          send({ type: 'bubble_message_id', id: currentAssistantMsgId })
        } else {
          await abandonMessage(env.DB, currentAssistantMsgId)
        }
      } else {
        // No new content for the last speaker — earlier speakers' rows covered
        // all the text. Abandon the empty streaming row for the last speaker.
        await abandonMessage(env.DB, currentAssistantMsgId)
      }
    } else {
      // Empty turn — no text and no widgets produced. Abandon the streaming row.
      await abandonMessage(env.DB, currentAssistantMsgId)
    }

    // ---- TTS path ----
    // Streaming path: flush the last segment's WS stream and wait for all audio.
    // Batch fallback path: TTS each collected voice segment in order.
    if (!streamingTTSFailed) {
      // Streaming TTS: audio has been forwarded live during generation.
      // flushSTTS() ensures all remaining audio for the final segment arrives.
      try {
        await flushSTTS()
        const elapsed = Date.now() - ttsStartedAt
        console.log(`[iris] streaming TTS complete, total=${elapsed}ms`)
      } catch (ttsErr) {
        console.error('[iris] streaming TTS flush failed:', ttsErr)
        const kind = ttsErr instanceof IrisProviderError ? ttsErr.kind : 'temporary'
        send({ type: 'error', message: friendlyMessage(kind, 'tts') })
        maybeSendBillingAlert(ttsErr, env)
      }
    } else {
      // Batch fallback: TTS per voice segment so each speaker's audio arrives
      // for its own bubble. bubble_audio_flush between segments lets the client
      // assign each blob to the correct character bubble.
      if (voiceSegments.length > 0) {
        for (let i = 0; i < voiceSegments.length; i++) {
          const seg = voiceSegments[i]
          if (!seg.text.trim()) continue
          // Bug 1/5 guard: never send JSON-shaped content to TTS — it would be
          // spoken aloud as raw JSON. This can happen when loadHistory returns
          // content blocks that the model echoes back verbatim.
          if (seg.text.trimStart().startsWith('[') || seg.text.trimStart().startsWith('{')) {
            console.warn('[iris] skipping TTS segment that looks like JSON')
            continue
          }
          try {
            await streamTTS(seg.text, server, env, seg.voiceId)
          } catch (ttsErr) {
            console.error('[iris] TTS failed in runTurn (segment):', ttsErr)
            const kind = ttsErr instanceof IrisProviderError ? ttsErr.kind : 'temporary'
            send({ type: 'error', message: friendlyMessage(kind, 'tts') })
            maybeSendBillingAlert(ttsErr, env)
          }
          if (i < voiceSegments.length - 1) {
            // Flush this bubble's accumulated audio before the next segment.
            send({ type: 'bubble_audio_flush' })
          }
        }
      }
    }

    // Debit credits for this turn (non-blocking — billing failure doesn't
    // interrupt the conversation; a warning is logged server-side).
    // STT seconds estimated from transcript word count at ~150 wpm.
    const sttSecondsEst = (transcript.trim().split(/\s+/).length / 150) * 60
    debitTurn(env.DB, userId, conversationId, targetLang?.code, {
      claudeModel:        MODEL,
      claudeInputTokens:  turnInputTokens,
      claudeOutputTokens: turnOutputTokens,
      ttsChars:           fullAssistantText.length,
      ttsModel:           ELEVENLABS_TTS_MODEL,
      sttSeconds:         sttSecondsEst,
      sttModel:           sttModel,
    }).then(() =>
      // After each debit, check if the user's auto-comp flag should trigger a
      // complimentary top-up. Fire-and-forget — billing failures don't block conversation.
      maybeGrantCompTopUp(env.DB, userId).catch((err) =>
        console.warn('[iris] comp top-up failed:', err),
      ),
    ).catch((err) => console.warn('[iris] billing debit failed:', err))

    if (characterUsesTimer(activeCharacterId)) {
      send({ type: 'timer_start' })
    }

    if (vocab.length > 0) {
      await markVocabSeen(env.DB, userId, vocab).catch((err) =>
        console.warn('[iris] markVocabSeen failed:', err),
      )
    }

    // Post-turn romanization sidecar: generate transliterated text if the
    // user has chosen 'romanized' or 'both' display mode for this language.
    if (fullAssistantText.trim() && (scriptMode === 'romanized' || scriptMode === 'both')) {
      try {
        const langMeta = targetLang ? findLanguage(targetLang.code) : null
        const romanSystem = langMeta?.romanization?.system ?? 'romanization'
        const romanResp = await anthropic.messages.create({
          model: ROMANIZATION_MODEL,
          max_tokens: 512,
          system: `Romanize the following ${targetLang?.english ?? 'text'} text into Latin script using ${romanSystem}. Output only the romanized text. No explanations, no native script, no extra formatting.`,
          messages: [{ role: 'user', content: fullAssistantText }],
        })
        const romanText = romanResp.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('')
        if (romanText.trim()) {
          send({ type: 'romanization', text: romanText.trim() })
        }
      } catch (err) {
        console.warn('[iris] romanization sidecar failed:', err)
      }
    }

    send({ type: 'done' })
  }

  // Live mode (Scribe v2 Realtime). When active, the client streams 16 kHz
  // Int16 LE PCM frames over the existing WS, the worker forwards them to
  // ElevenLabs, and each committed_transcript triggers runTurn.
  //
  // Turns are serialized: while one runTurn is streaming TTS back, any
  // committed transcripts that arrive queue up rather than interleaving.
  // Barge-in is driven from the client — partial_transcript events stop
  // the current playback there. (Aborting in-flight TTS upstream would
  // need a refactor of streamTTS to support cancellation; deferred.)
  let liveSTT: RealtimeSTTHandle | null = null
  let liveStarting = false
  let liveTurnChain: Promise<void> = Promise.resolve()

  // Echo gate: while the client is playing TTS through laptop speakers, the
  // mic picks up Iris's own voice. Browser AEC helps but doesn't fully kill
  // it. The client sends `playback_state` events around playBlob; we suppress
  // upstream PCM and inbound STT events while the gate is closed (plus a
  // grace window for in-flight buffers after playback ends).
  const ECHO_GRACE_MS = 800
  let micSuppressUntil = 0
  const micSuppressed = () => Date.now() < micSuppressUntil

  const stopLive = () => {
    if (!liveSTT) return
    liveSTT.close()
    liveSTT = null
  }

  const startLive = async () => {
    stopLive()
    liveStarting = true
    try {
      liveSTT = await openRealtimeSTT({
        env,
        // Omit language_code for realtime STT — scribe_v2_realtime does not
        // support secondary_language_codes, and forcing language_code='de'
        // causes English insertions to be transcribed as German phonetics
        // (e.g. "loaf" → "Love", "Sesam-Schrippen" → "Sesame-Sirren").
        // Auto-detect reliably picks German when the user is practicing German,
        // and correctly transcribes English code-switches.
        language: undefined,
        onPartial: (text) => {
          if (micSuppressed()) return
          send({ type: 'transcript_partial', text })
        },
        onCommitted: (text) => {
          if (micSuppressed()) return
          // Filter non-speech transcription tags (e.g. "[Wassergeräusch]", "[Noise]").
          if (/^\[.+\]$/.test(text.trim())) return
          liveTurnChain = liveTurnChain
            .then(() => runTurn(text))
            .catch((err) => {
              console.error('[iris] live turn failed:', err)
              const msg = err instanceof IrisProviderError
                ? friendlyMessage(err.kind, err.source)
                : friendlyMessage(classifyAnthropicError(err), 'ai')
              send({ type: 'error', message: msg })
              send({ type: 'done' })
              maybeSendBillingAlert(err, env)
            })
          ctx.waitUntil(liveTurnChain)
        },
        onError: (msg) => send({ type: 'error', message: msg }),
        onClose: () => {
          liveSTT = null
          send({ type: 'live_closed' })
        },
      })
      send({ type: 'live_started' })
    } catch (err) {
      console.error('[iris] live start failed:', err)
      let startErrMsg: string
      if (err instanceof IrisProviderError) {
        startErrMsg = friendlyMessage(err.kind, err.source)
      } else if (err instanceof Error && err.message.startsWith('realtime STT upgrade failed:')) {
        const statusMatch = err.message.match(/failed: (\d+)/)
        const status = statusMatch ? parseInt(statusMatch[1], 10) : 0
        startErrMsg = friendlyMessage(classifyElevenLabsStatus(status, err.message), 'stt')
      } else {
        startErrMsg = friendlyMessage('temporary', 'stt')
      }
      send({ type: 'error', message: startErrMsg })
      send({ type: 'live_closed' })
    } finally {
      liveStarting = false
    }
  }

  server.addEventListener('message', async (event: MessageEvent) => {
    const data = event.data

    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data)
        if (msg.type === 'reset') {
          // Item 10: gate reset to E2E test accounts only.
          const allowedIds = (env.IRIS_E2E_USER_IDS ?? '')
            .split(',').map((s: string) => s.trim()).filter(Boolean)
          if (!allowedIds.includes(userId)) {
            console.warn(`[iris] reset rejected for userId=${userId} — not a test account`)
            return
          }
          // Reset in-memory state immediately — this is the critical part.
          history.length = 0
          activeCharacterId = 'iris'
          activeCharacter = getCharacter('iris')!
          activeQuest = null
          activeVoiceId = DEFAULT_VOICE_ID
          clearConversationState(conversationId)
          // Await DB cleanup before sending reset_ack so the next connection
          // that loads history from D1 sees a clean slate (not the stale messages
          // from the session that just ended). The in-memory state was already
          // cleared above; the await here only ensures D1 is consistent before
          // the client proceeds. Session-character state is best-effort (fire-and-forget).
          //
          // Order matters: widget_answers → widget_sessions → messages (FK deps).
          await env.DB.batch([
            env.DB.prepare(
              `DELETE FROM widget_answers
               WHERE widget_session_id IN (
                 SELECT id FROM widget_sessions WHERE conversation_id = ?
               )`
            ).bind(conversationId),
            env.DB.prepare(
              'DELETE FROM widget_sessions WHERE conversation_id = ?'
            ).bind(conversationId),
            env.DB.prepare(
              'DELETE FROM messages WHERE conversation_id = ?'
            ).bind(conversationId),
          ]).catch((err: unknown) => console.error('[iris] reset: DB delete failed:', err))
          updateSessionCharacterState(env.DB, userId, {
            active_character: 'iris',
            active_quest: null,
            active_voice_id: DEFAULT_VOICE_ID,
          }).catch((err) => console.error('[iris] reset: failed to clear session state:', err))
          // Notify client that reset is complete, including the resulting character.
          // This allows tests to wait for confirmation instead of using a blind timeout.
          send({ type: 'reset_ack', active_character: activeCharacterId })
          console.log(`[iris] reset complete: activeCharacterId=${activeCharacterId}`)
        } else if (msg.type === 'timeout') {
          // User failed to respond in time (client-side timeout detection)
          const state = incrementStrike(conversationId)
          if (!state) return

          console.log(`[iris] timeout strike ${state.strikes}/${state.maxStrikes} for conversation ${conversationId}`)

          // Notify client of strike count
          send({ type: 'strike', strikes: state.strikes, max_strikes: state.maxStrikes })

          if (state.strikes >= state.maxStrikes) {
            // Quest failed — inject failure message into history
            // Karl will say "NÄCHSTER!" via the quest conditions prompt
            const failureMessage = 'The user did not respond in time. This is strike 3.'
            history.push({ role: 'user', content: failureMessage })
            await persistMessage(env.DB, conversationId, 'user', failureMessage, 'system')

            // Trigger assistant response (Karl will say NÄCHSTER!)
            const vocab = targetLang ? await pickVocab(env.DB, userId, targetLang.code, 5) : []
            const tools = getTools(targetLang)
            const stream = anthropic.messages.stream({
              model: MODEL,
              max_tokens: 512,
              system: await buildSystemPromptAsync(targetLang, vocab, activeCharacter, env.DB, userId, activeCharacterId, activeQuest || undefined, currentRegion),
              messages: sanitizeToolMessages(history),
              ...(tools.length > 0 ? { tools } : {}),
            })

            let failureText = ''
            stream.on('text', (delta) => {
              failureText += delta
              send({ type: 'response_text', delta })
            })
            stream.on('error', (err) => {
              console.error('[iris] stream error (failure path):', err)
            })

            await stream.finalMessage()

            if (failureText.trim()) {
              history.push({ role: 'assistant', content: failureText })
              await persistMessage(env.DB, conversationId, 'assistant', failureText, activeCharacterId)
              try {
                await streamTTS(failureText, server, env, activeVoiceId)
              } catch (ttsErr) {
                // TTS failure on quest-fail path: don't block quest_failed event
                console.error('[iris] TTS failed in timeout handler:', ttsErr)
              }
            }

            send({ type: 'quest_failed', reason: 'timeout', strikes: state.strikes })
            send({ type: 'done' })
          }
          return
        } else if (msg.type === 'widget_response') {
          // Legacy message — no-op under the records model (Step D handles per-item grading).
        } else if (msg.type === 'widget_cancel') {
          // No-op: widgets are non-blocking; cancels are handled client-side.
          // widget_sessions row stays as 'in_progress'; future resume will start over.
        } else if (msg.type === 'widget_answer') {
          // Per-item answer: grade, INSERT widget_answers (idempotent), UPDATE progress.
          const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
          const itemIndex = typeof msg.item_index === 'number' ? msg.item_index : null
          const clientAnswerId = typeof msg.client_answer_id === 'string' ? msg.client_answer_id : null
          if (!widgetId || itemIndex === null || !clientAnswerId) return
          const session = await env.DB
            .prepare(
              `SELECT * FROM widget_sessions WHERE id = ? AND status = 'in_progress'`,
            )
            .bind(widgetId)
            .first<WidgetSessionRow>()
          if (!session) return
          let content: Record<string, unknown>
          try { content = JSON.parse(session.content) as Record<string, unknown> }
          catch { content = {} }
          const { isCorrect, gradingData } = await gradeWidgetItem(
            session.type, content, itemIndex, msg.answer, anthropic,
          )
          // Track this write so widget_finish can wait for it to settle.
          const writeP: Promise<void> = env.DB.batch([
            env.DB
              .prepare(
                `INSERT INTO widget_answers
                 (id, widget_session_id, item_index, client_answer_id, answer, is_correct, grading_data, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT DO NOTHING`,
              )
              .bind(
                newId(),
                widgetId,
                itemIndex,
                clientAnswerId,
                JSON.stringify(msg.answer),
                isCorrect === null ? null : isCorrect ? 1 : 0,
                gradingData ? JSON.stringify(gradingData) : null,
                nowSec(),
              ),
            env.DB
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
          if (!pendingAnswerWrites.has(widgetId)) pendingAnswerWrites.set(widgetId, [])
          pendingAnswerWrites.get(widgetId)!.push(writeP)
          await writeP
          // For generated-quiz: send grading result back immediately so the client
          // can show inline highlights right after answering (phone 1).
          if (session.type === 'generated-quiz' && gradingData) {
            send({
              type: 'widget_item_graded',
              widget_id: widgetId,
              item_index: itemIndex,
              client_answer_id: clientAnswerId,
              is_correct: isCorrect,
              grading_data: gradingData,
            })
          }
        } else if (msg.type === 'widget_finish') {
          // Status guard: exactly one debrief turn, idempotent on duplicate finish.
          const widgetId = typeof msg.widget_id === 'string' ? msg.widget_id : null
          if (!widgetId) return
          // Wait for any in-flight widget_answer writes to settle before querying.
          // widget_answer handlers are async and may still be awaiting their DB
          // batch when this handler runs; querying now would miss those rows.
          const pending = pendingAnswerWrites.get(widgetId) ?? []
          if (pending.length > 0) {
            await Promise.allSettled(pending)
            pendingAnswerWrites.delete(widgetId)
          }
          const session = await env.DB
            .prepare(
              `SELECT * FROM widget_sessions WHERE id = ? AND conversation_id = ?`,
            )
            .bind(widgetId, conversationId)
            .first<WidgetSessionRow>()
          if (!session || session.status !== 'in_progress') return
          const finalScore = await computeFinalScore(env.DB, widgetId)
          await env.DB
            .prepare(
              `UPDATE widget_sessions
               SET status = 'finished', score = ?, finished_at = ?
               WHERE id = ?`,
            )
            .bind(finalScore, nowSec(), widgetId)
            .run()
          // Send results to client immediately (before debrief turn).
          const widgetResult = await buildWidgetResult(env.DB, session, finalScore)
          // For generated-quiz: generate "To work on" note from almost+wrong items.
          if (session.type === 'generated-quiz' && widgetResult.items) {
            type ItemLike = { kind: string; correct: boolean; almost?: boolean; typed_answer?: string; expected?: string; reason?: string; replacement?: string; feedback?: string }
            const items = widgetResult.items as ItemLike[]
            const imperfect = items.filter((it) =>
              (it.kind === 'fill-blank' || it.kind === 'freeform') && (!it.correct || it.almost)
            )
            if (imperfect.length > 0) {
              try {
                const mistakeLines = imperfect.map((it) => {
                  const verdict = it.almost ? 'almost' : 'wrong'
                  const detail = it.reason
                    ? `reason: "${it.reason}"`
                    : it.feedback
                      ? `feedback: "${it.feedback}"`
                      : ''
                  const correction = it.replacement
                    ? `typed "${it.typed_answer}", correct "${it.replacement}"`
                    : `typed "${it.typed_answer}", expected "${it.expected}"`
                  return `- ${verdict}: ${correction}${detail ? '; ' + detail : ''}`
                }).join('\n')
                const workOnPrompt = `A German learner just finished a quiz with these mistakes:\n\n${mistakeLines}\n\nWrite a short "to work on" note for the learner.\nRules:\n- If there are 2+ distinct error types: use a bulleted list (max 3 bullets, start each with "- ").\n- If only one error type or one item: write a single plain sentence (no bullet).\n- Each point is concrete with the corrected example in quotes.\n- Write in English.\n- Be brief and actionable. No praise. No "you should".\n\nReturn JSON only: {"work_on": "..."}\nNo prose, no markdown fences.`
                const workOnResp = await anthropic.messages.create({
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
                console.warn('[iris] work_on generation failed:', err)
              }
            }
          }
          // Award XP for the finished activity (before sending so result carries XP).
          try {
            const wr = widgetResult as Record<string, unknown>
            const wScore = typeof wr.score === 'number' ? wr.score : 0
            const wTotal = typeof wr.total === 'number' ? wr.total : 0
            // Retakes (widget_id ends with '-retake') are not first attempts.
            const isFirstAttempt = !widgetId.endsWith('-retake')
            const { earned: xpEarned, breakdown: xpBreakdown } =
              computeActivityXp({ score: wScore, total: wTotal, isFirstAttempt })
            const xpResult = await awardActivityXp(
              env.DB,
              userId,
              widgetId,
              xpBreakdown,
            )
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
            console.warn('[iris] widget_finish: XP award failed:', err)
          }
          send(widgetResult)
          // Persist quiz attempt to quiz_attempts for Progress page history.
          if (session.type === 'generated-quiz' && targetLang) {
            try {
              const quizContent = JSON.parse(session.content) as {
                title?: string
                topic_hint?: string
                cefr_level?: string
                specs?: QuizItemSpec[]
              }
              const quizItems = widgetResult.items as GeneratedQuizItemResult[] | undefined
              if (quizContent.specs && quizItems && quizItems.length > 0) {
                ctx.waitUntil(
                  storeQuizAttempt(
                    env.DB,
                    userId,
                    targetLang.code,
                    quizContent.topic_hint,
                    quizContent.cefr_level ?? 'A2',
                    session.created_at,
                    quizContent.specs,
                    quizItems,
                    quizContent.title,
                  ).catch((err) => {
                    console.warn('[iris] widget_finish: storeQuizAttempt failed:', err)
                  })
                )
              }
            } catch (err) {
              console.warn('[iris] widget_finish: failed to parse session content for quiz storage:', err)
            }
          }
          // Persist result into the message's content_blocks so it survives reload.
          // The WidgetContentBlock.response field drives the result vs. active state.
          try {
            const msgRow = await env.DB
              .prepare(`SELECT content FROM messages WHERE id = ?`)
              .bind(session.message_id)
              .first<{ content: string }>()
            if (msgRow?.content?.startsWith('[')) {
              const blocks = JSON.parse(msgRow.content) as ContentBlock[]
              const updated = blocks.map((b) => {
                if (b.type === 'widget' && (b as WidgetContentBlock).widget_id === widgetId) {
                  // Store the result in the .result field (not .response — that's for user answers).
                  // The client reads wb.result on history reload to restore finished widget state.
                  return { ...b, result: widgetResult, status: 'completed' } as WidgetContentBlock
                }
                return b
              })
              await env.DB
                .prepare(`UPDATE messages SET content = ?, updated_at = ? WHERE id = ?`)
                .bind(JSON.stringify(updated), nowSec(), session.message_id)
                .run()
            }
          } catch (err) {
            console.warn('[iris] widget_finish: failed to update message content_blocks:', err)
          }
          // Debrief turn: inject system context silently (not shown in UI).
          // Use correctCount/total (integers) so Iris says "9 von 10", not "0.9".
          const debriefScore = (widgetResult as Record<string, unknown>).score as number ?? 0
          const debriefTotal = (widgetResult as Record<string, unknown>).total as number ?? 0
          const debriefText = `[widget_finished: ${JSON.stringify({ widget_id: widgetId, score: debriefScore, total: debriefTotal })}]`
          const debriefP = runTurn(debriefText, 'widget', {
            silent: true,
            msgCharacter: '__widget_finish__',
          })
          ctx.waitUntil(debriefP)
          await debriefP
        } else if (msg.type === 'widget_retake') {
          // Retake: treat as a new voice turn asking Iris to restart the same quiz.
          const retakeText = 'Please start another round of the same type of quiz.'
          history.push({ role: 'user', content: retakeText })
          await persistMessage(env.DB, conversationId, 'user', retakeText, 'user')

          // Re-use the same tool-use loop as a normal voice turn.
          // Open a streaming assistant row so widget tool calls have a message_id to reference.
          const retakeMsgId = newId()
          {
            const t = nowSec()
            await env.DB.prepare(
              `INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
               VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`
            ).bind(retakeMsgId, conversationId, activeCharacterId, t, t).run()
          }

          const vocab = targetLang ? await pickVocab(env.DB, userId, targetLang.code, 5) : []
          const tools = getTools(targetLang)
          const turnWidgetBlocks: WidgetContentBlock[] = []
          let fullAssistantText = ''

          for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
            const stream = anthropic.messages.stream({
              model: MODEL,
              max_tokens: 1024,
              system: await buildSystemPromptAsync(targetLang, vocab, activeCharacter, env.DB, userId, activeCharacterId, activeQuest || undefined, currentRegion),
              messages: sanitizeToolMessages(history),
              ...(tools.length > 0 ? { tools } : {}),
            })
            stream.on('text', (delta) => {
              fullAssistantText += delta
              send({ type: 'response_text', delta })
            })
            stream.on('error', (err) => {
              console.error('[iris] stream error (main path):', err)
            })
            const finalMessage = await stream.finalMessage()
            const toolUseBlocks = finalMessage.content.filter(
              (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
            )
            if (finalMessage.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) break
            history.push({ role: 'assistant', content: finalMessage.content })
            await persistMessage(
              env.DB, conversationId, 'assistant',
              JSON.stringify(finalMessage.content) as unknown as ContentBlock[],
              '__tool_use__',
            )
            const toolResults: Anthropic.ToolResultBlockParam[] = []
            for (const block of toolUseBlocks) {
              const result = await executeToolCall(
                block.name,
                block.input as Record<string, unknown>,
                { env, userId, server, send, targetLang, turnWidgetBlocks, conversationId, currentAssistantMsgId: retakeMsgId, conversationHistory: history },
              )
              toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: result })
            }
            history.push({ role: 'user', content: toolResults })
            await persistMessage(
              env.DB, conversationId, 'user',
              JSON.stringify(toolResults) as unknown as ContentBlock[],
              '__tool_result__',
            )
          }

          if (fullAssistantText.trim() || turnWidgetBlocks.length > 0) {
            const blocks: ContentBlock[] = []
            if (fullAssistantText.trim()) blocks.push({ type: 'text', text: fullAssistantText })
            blocks.push(...turnWidgetBlocks)
            history.push({ role: 'assistant', content: fullAssistantText || '(widget interaction)' })
            const finalContent = turnWidgetBlocks.length > 0 ? JSON.stringify(blocks) : fullAssistantText
            await completeMessage(env.DB, conversationId, retakeMsgId, finalContent)
            send({ type: 'bubble_message_id', id: retakeMsgId })
          } else {
            await abandonMessage(env.DB, retakeMsgId)
          }
          if (fullAssistantText.trim()) {
            try {
              await streamTTS(fullAssistantText, server, env, activeVoiceId)
            } catch (ttsErr) {
              console.error('[iris] TTS failed in widget_retake:', ttsErr)
              const kind = ttsErr instanceof IrisProviderError ? ttsErr.kind : 'temporary'
              send({ type: 'error', message: friendlyMessage(kind, 'tts') })
            }
          }
          send({ type: 'done' })
          return
        } else if (msg.type === 'activity_cancel') {
          // Set the flag; the in-flight runTurn will check it after
          // executeToolCall completes to convert the result to a cancelled badge.
          activityCancelPending = true
        } else if (msg.type === 'activity_retry') {
          // Re-run the last failed activity tool via a synthetic user turn.
          if (!lastFailedActivityTool) return
          const retryTool = lastFailedActivityTool
          lastFailedActivityTool = null
          const retryText = `Please try creating the ${retryTool.replace(/_/g, ' ')} activity again.`
          const retryP = runTurn(retryText, 'retry')
          ctx.waitUntil(retryP)
          await retryP
        } else if (msg.type === 'script_preference_set') {
          if (
            typeof msg.lang === 'string' &&
            (msg.mode === 'native' || msg.mode === 'romanized' || msg.mode === 'both')
          ) {
            scriptMode = msg.mode as 'native' | 'romanized' | 'both'
            await env.DB
              .prepare(
                `INSERT INTO user_script_preferences (user_id, lang_code, script_mode, updated_at)
                 VALUES (?, ?, ?, datetime('now'))
                 ON CONFLICT(user_id, lang_code) DO UPDATE SET
                   script_mode = excluded.script_mode,
                   updated_at = excluded.updated_at`,
              )
              .bind(userId, msg.lang, msg.mode)
              .run()
          }
        } else if (msg.type === 'language') {
          if (msg.code === 'auto' || !msg.code) {
            nextLanguage = undefined
            targetLang = null
            await env.DB
              .prepare('UPDATE users SET target_lang_code = NULL, target_lang_name = NULL, target_lang_english = NULL WHERE id = ?')
              .bind(userId)
              .run()
          } else if (typeof msg.code === 'string' && typeof msg.name === 'string' && typeof msg.english === 'string') {
            nextLanguage = msg.code
            targetLang = { code: msg.code, name: msg.name, english: msg.english }
            await env.DB
              .prepare('UPDATE users SET target_lang_code = ?, target_lang_name = ?, target_lang_english = ? WHERE id = ?')
              .bind(msg.code, msg.name, msg.english, userId)
              .run()
          }
          // Switch to (or create) the conversation for the new language.
          // This persists the new lang's history to the client immediately.
          const newConvId = await getOrCreateConversationForLanguage(
            env.DB, userId, targetLang?.code ?? null,
          )
          if (newConvId !== conversationId) {
            conversationId = newConvId
            // Load new conversation history into the in-memory buffer
            const freshHistory = await loadHistory(env.DB, conversationId)
            history.length = 0
            history.push(...freshHistory.slice(-HISTORY_CAP))
          }
          // Send updated history to client
          const newClientHistory = await loadHistoryForClient(env.DB, conversationId)
          send({
            type: 'history',
            turns: newClientHistory.map((m) => {
              const charId2 = m.character || 'iris'
              const charDef2 = charId2 !== 'iris' ? getCharacter(charId2) : null
              const speakerName2 = charDef2 ? charDef2.name : (charId2 === 'iris' ? 'Iris' : charId2)
              const dedupedBlocks2 = m.content_blocks
                ? m.content_blocks.map((b) => {
                    if (b.type === 'text' && typeof (b as any).text === 'string') {
                      return { ...b, text: deduplicateRepeatedText((b as any).text as string) }
                    }
                    return b
                  })
                : null
              return {
                role: m.role,
                text: dedupedBlocks2
                  ? dedupedBlocks2.filter((b): b is import('../shared/types/widgets').TextContentBlock => b.type === 'text').map((b) => b.text).join('')
                  : (isJson(m.content) || m.content === '(tool interaction)' ? '' : m.content),
                content_blocks: dedupedBlocks2,
                speakerName: m.role === 'assistant' ? speakerName2 : undefined,
                messageId: m.id,
                characterId: m.role === 'assistant' ? charId2 : undefined,
              }
            }),
          })
          // Update the client's user_chats list (may include a new language)
          await sendUserChats(env.DB, userId, server)
          // Reload script preference for the new language.
          scriptMode = null
          if (targetLang?.code) {
            const newLangMeta = findLanguage(targetLang.code)
            if (newLangMeta?.romanization) {
              const newPrefRow = await env.DB
                .prepare('SELECT script_mode FROM user_script_preferences WHERE user_id = ? AND lang_code = ?')
                .bind(userId, targetLang.code)
                .first<{ script_mode: string }>()
              if (newPrefRow) {
                scriptMode = newPrefRow.script_mode as 'native' | 'romanized' | 'both'
              } else {
                send({
                  type: 'script_preference_prompt',
                  lang_code: targetLang.code,
                  lang_name: targetLang.name,
                  romanization_system: newLangMeta.romanization.system,
                  example_native: newLangMeta.romanization.example_native,
                  example_roman: newLangMeta.romanization.example_roman,
                })
              }
            }
          }
          // Switching languages mid-call requires a new STT session — its
          // language_code is fixed at connection time.
          if (liveSTT) {
            stopLive()
            await startLive()
          }
        } else if (msg.type === 'live_start') {
          await startLive()
        } else if (msg.type === 'live_stop') {
          stopLive()
          send({ type: 'live_closed' })
        } else if (msg.type === 'playback_state') {
          // Client toggles the echo gate around playBlob().
          if (msg.playing) {
            micSuppressUntil = Number.MAX_SAFE_INTEGER
          } else {
            micSuppressUntil = Date.now() + ECHO_GRACE_MS
          }
        } else if (msg.type === 'text_input' && typeof msg.text === 'string' && msg.text.trim()) {
          // Debug/accessibility path: text message bypasses STT.
          // Used by E2E tests and keyboard-only users.
          const textTurn = runTurn(msg.text.trim())
          ctx.waitUntil(textTurn)
          await textTurn
        }
      } catch (msgErr) {
        console.error('[iris] string message handler error:', msgErr)
      }
      return
    }

    try {
      // Cloudflare Workers delivers binary WS frames as Blob (despite some
      // docs saying ArrayBuffer). Browsers default to Blob too unless you
      // set ws.binaryType = 'arraybuffer'. Coerce here.
      let buf: ArrayBuffer
      if (data instanceof Blob) {
        buf = await data.arrayBuffer()
      } else if (data instanceof ArrayBuffer) {
        buf = data
      } else {
        console.warn(`[iris] unexpected message data type: ${typeof data}`)
        return
      }

      // Live mode: stream PCM up to ElevenLabs, transcripts come back via
      // the onPartial / onCommitted callbacks above.
      if (liveSTT) {
        // Skip frames captured while Iris is talking to the speakers — the
        // mic is hearing her own voice. The grace window covers in-flight
        // audio that's already in the speaker→mic→Scribe pipeline.
        if (micSuppressed()) return
        liveSTT.sendPCM(buf)
        return
      }
      // Handshake in progress: drop incoming PCM rather than letting it
      // fall through to Scribe v1's file endpoint, which would reject raw
      // PCM as a corrupt file. The client buffers chunks during this window
      // and resends after `live_started` arrives.
      if (liveStarting) {
        return
      }

      // PTT path: one complete blob = one turn.
      const audio = new Uint8Array(buf)
      const t_stt_start = Date.now()
      const transcript = await transcribe(audio, nextLanguage, env)
      console.log(`[iris-timing] stt=${Date.now() - t_stt_start}ms len=${audio.length}`)
      if (!transcript.trim()) {
        send({ type: 'error', message: 'No speech detected' })
        send({ type: 'done' })
        return
      }
      // Filter non-speech transcription tags (e.g. "[Wassergeräusch]", "[Noise]").
      if (/^\[.+\]$/.test(transcript.trim())) {
        return
      }
      const pttTurn = runTurn(transcript, 'scribe_v3')
      ctx.waitUntil(pttTurn)
      await pttTurn
    } catch (err) {
      console.error('[iris] turn failed:', err)
      const msg = err instanceof IrisProviderError
        ? friendlyMessage(err.kind, err.source)
        : friendlyMessage(classifyAnthropicError(err), 'ai')
      send({ type: 'error', message: msg })
      send({ type: 'done' })
    }
  })

  server.addEventListener('close', () => {
    stopLive()
    console.log('[iris] client disconnected')
  })

  return new Response(null, { status: 101, webSocket: client })
}

async function transcribe(
  audio: Uint8Array,
  language: string | undefined,
  env: Env,
): Promise<string> {
  const res = await fetchWithRetry(`${ELEVEN_API}/speech-to-text`, () => {
    const form = new FormData()
    form.append('file', new Blob([audio], { type: 'application/octet-stream' }), 'audio')
    // scribe_v3 supports secondary_language_codes for bilingual/code-switching audio.
    // Iris users are English-native learners — their German speech will frequently
    // contain English insertions (e.g. "ein loaf", "Sesam-Schrippen" mispronounced
    // toward English). Declaring English as a secondary language tells the model to
    // transcribe those insertions phonetically as English rather than forcing German
    // phonetics onto them.
    form.append('model_id', 'scribe_v3')
    if (language) {
      // Normalize ISO-639-2 three-letter codes (deu, fra, spa) to ISO-639-1 two-letter
      // codes (de, fr, es) — ElevenLabs Scribe uses ISO-639-1.
      const ISO3_TO_ISO1: Record<string, string> = {
        deu: 'de', fra: 'fr', spa: 'es', ita: 'it', por: 'pt',
        nld: 'nl', pol: 'pl', rus: 'ru', jpn: 'ja', zho: 'zh',
        ara: 'ar', kor: 'ko', hin: 'hi', swe: 'sv', dan: 'da',
        nor: 'no', fin: 'fi', tur: 'tr', ell: 'el', ces: 'cs',
        ron: 'ro', hun: 'hu', ukr: 'uk', vie: 'vi', tha: 'th',
      }
      const langCode = ISO3_TO_ISO1[language] ?? language
      form.append('language_code', langCode)
      // For German learners (native English), add English as secondary so code-switching
      // works. Extend this list if iris adds other target languages with English speakers.
      if (langCode === 'de') form.append('secondary_language_codes', 'en')
    }
    return {
      method: 'POST',
      headers: { 'xi-api-key': env.ELEVENLABS_API_KEY },
      body: form,
    }
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    const rawMsg = `Scribe ${res.status}: ${body.slice(0, 200)}`
    console.error('[iris] STT upstream error:', rawMsg)
    throw new IrisProviderError(classifyElevenLabsStatus(res.status, body), 'stt', rawMsg)
  }
  const json = (await res.json()) as {
    text?: string
    language_code?: string
    language_probability?: number
  }
  console.log(
    `[iris] scribe: lang=${json.language_code} p=${json.language_probability?.toFixed(2)} text="${(json.text ?? '').slice(0, 60)}"`,
  )
  return (json.text ?? '').trim()
}

async function streamTTS(text: string, ws: WebSocket, env: Env, voiceId: string = DEFAULT_VOICE_ID): Promise<void> {
  const url = `${ELEVEN_API}/text-to-speech/${voiceId}/stream?output_format=mp3_44100_128`
  const res = await fetchWithRetry(url, () => ({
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
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '')
    const rawMsg = `TTS ${res.status}: ${body.slice(0, 200)}`
    console.error('[iris] TTS upstream error:', rawMsg)
    throw new IrisProviderError(classifyElevenLabsStatus(res.status, body), 'tts', rawMsg)
  }
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    try {
      ws.send(value)
    } catch {
      return
    }
  }
}

async function fetchWithRetry(
  url: string,
  buildInit: () => RequestInit,
  attempts = 4,
): Promise<Response> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, buildInit())
      if (res.status === 429 || res.status >= 500) {
        if (i < attempts - 1) {
          const backoffMs = 600 * Math.pow(2, i) + Math.random() * 300
          console.warn(
            `[iris] ${url.split('/').slice(-2).join('/')} ${res.status}, retry in ${Math.round(backoffMs)}ms`,
          )
          await sleep(backoffMs)
          continue
        }
      }
      return res
    } catch (err) {
      lastErr = err
      if (i < attempts - 1) await sleep(600 * Math.pow(2, i))
    }
  }
  throw lastErr ?? new Error('fetchWithRetry exhausted')
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}


async function markVocabSeen(
  db: D1Database,
  userId: string,
  cards: VocabCard[],
): Promise<void> {
  const now = nowSec()
  const stmts = cards.map((c) =>
    db
      .prepare(
        `INSERT INTO user_vocab_progress (user_id, vocab_item_id, last_seen_at, due_at, correct_count)
         SELECT ?, v.id, ?, ? + 86400, 0
         FROM vocab_items v
         WHERE v.lemma = ? AND v.language = 'deu' AND v.source = 'goethe'
         LIMIT 1
         ON CONFLICT (user_id, vocab_item_id)
         DO UPDATE SET last_seen_at = excluded.last_seen_at`,
      )
      .bind(userId, now, now, c.lemma),
  )
  await db.batch(stmts)
}

// ---- Conversation persistence (D1) ----

/** @deprecated Use getOrCreateConversationForLanguage instead */
async function getOrCreateActiveConversation(db: D1Database, userId: string): Promise<string> {
  const existing = await db
    .prepare('SELECT id FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1')
    .bind(userId)
    .first<{ id: string }>()
  if (existing) return existing.id

  const id = newId()
  const t = nowSec()
  await db
    .prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, userId, null, t, t)
    .run()
  return id
}

/**
 * Find or create the most recent conversation for a (user, language) pair.
 * langCode = null means the user has not picked a language yet.
 * Language is fixed at conversation creation; this function never changes
 * lang_code on an existing row.
 */
async function getOrCreateConversationForLanguage(
  db: D1Database,
  userId: string,
  langCode: string | null,
): Promise<string> {
  if (langCode) {
    const existing = await db
      .prepare('SELECT id FROM conversations WHERE user_id = ? AND lang_code = ? ORDER BY updated_at DESC LIMIT 1')
      .bind(userId, langCode)
      .first<{ id: string }>()
    if (existing) return existing.id
    const id = newId()
    const t = nowSec()
    await db
      .prepare('INSERT INTO conversations (id, user_id, title, lang_code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, userId, null, langCode, t, t)
      .run()
    return id
  } else {
    const existing = await db
      .prepare('SELECT id FROM conversations WHERE user_id = ? AND lang_code IS NULL ORDER BY updated_at DESC LIMIT 1')
      .bind(userId)
      .first<{ id: string }>()
    if (existing) return existing.id
    const id = newId()
    const t = nowSec()
    await db
      .prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, userId, null, t, t)
      .run()
    return id
  }
}

/**
 * Send a user_chats WS message listing the ISO 639-3 lang codes
 * the user already has conversations in (most recently used first).
 */
async function sendUserChats(db: D1Database, userId: string, ws: WebSocket): Promise<void> {
  const rows = await db
    .prepare(`
      SELECT lang_code, MAX(updated_at) AS last_used
      FROM conversations
      WHERE user_id = ? AND lang_code IS NOT NULL
      GROUP BY lang_code
      ORDER BY last_used DESC
    `)
    .bind(userId)
    .all<{ lang_code: string }>()
  try {
    ws.send(JSON.stringify({
      type: 'user_chats',
      lang_codes: (rows.results || []).map((r) => r.lang_code),
    }))
  } catch { /* socket closed */ }
}

interface HistoryMessage {
  id?: string
  role: 'user' | 'assistant'
  content: string
  content_blocks?: ContentBlock[] | null
  status?: string | null
}

// Phrases that indicate an Iris assistant message where the model narrated a
// tool action without actually calling the tool. These are historical errors
// from before the TOOL HALLUCINATION IS FORBIDDEN prompt was enforced, or
// from before the "never blame user's device" rule was added. Sanitizing them
// prevents the model from imitating the pattern in future turns.
const HALLUCINATION_PATTERNS = [
  // Quest/character switch narration (original set)
  /nochmal\s+aktiviert/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+karl/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+mila/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+karl/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+mila/i,
  /switching\s+(into|to)\s+karl/i,
  /switching\s+(into|to)\s+mila/i,
  /karl\s+ist\s+(jetzt\s+)?bereit/i,
  /als\s+karl\s+(spreche|antwort)/i,
  // Quiz narration without tool call
  /\bsiehst\s+du\s+es\s+jetzt\b/i,              // "Siehst du es jetzt?" (quiz visible check)
  /\banzeigeproblem\b/i,                          // "Anzeigeproblem" (blame user's device)
  /\bapp\s+kurz\s+zu\s+schlie[sß]en\b/i,         // "App kurz zu schließen" (reload suggestion)
  /\bneu\s+zu\s+[öo]ffnen\b/i,                   // "neu zu öffnen" (reload suggestion)
  /\bich\s+hab(?:e\s+es|[']\s*s)\s+gestartet\b/i, // "Ich hab's/habe es gestartet" (false quiz start)
  /quiz\s+(wurde\s+)?(schon\s+)?gestartet/i,      // "Quiz gestartet" (false quiz start)
  /\b(nochmals?|nochmal)\s+gestartet\b/i,         // "nochmal gestartet" (false retry)
  /\bdisplay\s+(problem|issue)\b/i,               // "display problem" (blame user's device EN)
  /\breload\s+(the\s+)?app\b/i,                   // "reload the app" (reload suggestion EN)
  /\brestart\s+(the\s+)?app\b/i,                  // "restart the app" (reload suggestion EN)
]

function hasHallucinationPattern(text: string): boolean {
  return HALLUCINATION_PATTERNS.some((re) => re.test(text))
}

/**
 * Remove consecutive duplicate paragraphs from text.
 *
 * The LLM can generate repeated text ("X\n\nX") when it has been fed back
 * contaminated history (a previous turn that already contained duplicated
 * text). This creates a self-reinforcing cascade: persisted ×2 text feeds
 * back through loadHistory, the model reproduces it, it escalates to ×4, etc.
 *
 * Applying this to all text that re-enters history breaks the cascade by
 * normalising each history message to a single copy before the next API call.
 *
 * Example: "Klar!\n\nKlar!" → "Klar!"
 *          "A\n\nB\n\nA"   → "A\n\nB\n\nA"  (non-consecutive — kept)
 */
function deduplicateRepeatedText(text: string): string {
  const paras = text.split('\n\n')
  const out: string[] = []
  for (const p of paras) {
    if (p.trim() && out[out.length - 1]?.trim() !== p.trim()) {
      out.push(p)
    }
  }
  return out.join('\n\n')
}

export async function loadHistory(db: D1Database, conversationId: string): Promise<Anthropic.MessageParam[]> {
  // Mark streaming rows older than 5 minutes as abandoned. Any row still
  // 'streaming' at connect time means the isolate died mid-turn. Runs once
  // per connection so both loadHistory and loadHistoryForClient see correct
  // status without a redundant second UPDATE.
  const STALE_THRESHOLD_S = 300
  const staleCutoff = nowSec() - STALE_THRESHOLD_S
  await db
    .prepare(
      `UPDATE messages SET status = 'abandoned', updated_at = ?
       WHERE conversation_id = ? AND status = 'streaming'
         AND (
           (updated_at IS NOT NULL AND updated_at < ?)
           OR (updated_at IS NULL AND created_at < ?)
         )`,
    )
    .bind(nowSec(), conversationId, staleCutoff, staleCutoff)
    .run()
    .catch(() => {})

  const result = await db
    .prepare(
      `SELECT role, content, character FROM messages
       WHERE conversation_id = ? AND status = 'complete'
       ORDER BY created_at ASC`,
    )
    .bind(conversationId)
    .all<{ role: 'user' | 'assistant'; content: string; character: string | null }>()

  const rows = result.results || []
  const params: Anthropic.MessageParam[] = []

  for (const r of rows) {
    // Tool message: persisted with sentinel character IDs '__tool_use__' or
    // '__tool_result__'. Pass the raw blocks through so the model sees actual
    // tool call evidence in history. The sanitizeToolMessages call before every
    // API request handles any orphaned pairs from truncation.
    if (r.character === '__tool_use__' || r.character === '__tool_result__') {
      if (r.content.startsWith('[')) {
        try {
          const blocks = JSON.parse(r.content)
          // Sanitize text blocks: deduplicate repeated paragraphs that were
          // generated by the cascade (LLM echoing ×2 history → stores ×2 →
          // feeds ×2 back → generates ×4 on the next similar request).
          // Only assistant text blocks are affected; tool_use/tool_result
          // structures are left untouched.
          const sanitized = (blocks as any[]).map((b: any) => {
            if (b.type === 'text' && typeof b.text === 'string') {
              return { ...b, text: deduplicateRepeatedText(b.text) }
            }
            return b
          })
          params.push({ role: r.role, content: sanitized as any })
        } catch {
          // Malformed JSON — skip the message rather than surface broken content
        }
      }
      continue
    }

    // Bug 1 fix: extract plain text from content blocks before feeding to
    // Claude. Previously this returned raw JSON (e.g. '[{"type":"text",...}]')
    // which the model could echo back verbatim, surfacing JSON in chat bubbles
    // and in TTS voice segments.
    let content = r.content
    if (r.content.startsWith('[')) {
      try {
        const blocks = JSON.parse(r.content) as Array<{ type: string; text?: string }>
        const text = blocks
          .filter((b) => b.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text as string)
          .join('')
        // Deduplicate repeated paragraphs — same cascade-break applied here as
        // in the __tool_use__ path above, for visible-bubble rows whose stored
        // text already contains "X\n\nX" from an earlier contaminated turn.
        content = deduplicateRepeatedText(text.trim()) || '(tool interaction)'
      } catch {
        // Not valid JSON — leave content as-is; isJson guard on client handles display
      }
    }

    if (r.role === 'assistant') {
      // Speaker identity is communicated via quest tool-result speaker notes
      // (injected at quest start/complete) and via a hidden user-side note when
      // the session heals stale character state at connect. The [Name:] prefix
      // approach caused the model to echo the prefix in new replies.
      const charId = r.character

      // Hallucination sanitizer: replace iris-character messages that contain
      // known narration patterns (e.g. "nochmal aktiviert", "wechsle zu Karl")
      // from before TOOL HALLUCINATION IS FORBIDDEN was enforced. The model
      // imitates these patterns when it sees them in conversation history.
      // Replace them so they can't be used as a template.
      if ((!charId || charId === 'iris') && hasHallucinationPattern(content)) {
        content = '(prior assistant turn sanitized — contained a narration error)'
      }
    }

    params.push({ role: r.role, content })
  }

  return params
}

interface HistoryMessageWithCharacter extends HistoryMessage {
  character?: string | null
}

// CLIENT_HISTORY_CAP caps the rows returned to the client for rendering.
// Avoids loading hundreds of rows with large content_blocks (widget JSON) that
// would exceed CF's 1MB WebSocket message limit and cause loadShed at connect time.
// 100 messages matches the AI HISTORY_CAP, which is what the user just experienced.
const CLIENT_HISTORY_CAP = 100

function loadHistoryForClient(db: D1Database, conversationId: string): Promise<HistoryMessageWithCharacter[]> {
  // Filter internal tool messages in SQL (not JS) and cap to CLIENT_HISTORY_CAP most-recent
  // visible rows. Fetching DESC then reversing gives ascending display order without
  // loading thousands of rows.
  return db
    .prepare(
      `SELECT id, role, content, character, status
       FROM messages
       WHERE conversation_id = ?
         AND character NOT IN ('__tool_use__', '__tool_result__', '__widget_finish__')
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(conversationId, CLIENT_HISTORY_CAP)
    .all<{ id: string; role: 'user' | 'assistant'; content: string; character: string | null; status: string | null }>()
    .then((result) =>
      (result.results || [])
        .reverse() // DESC → ASC for display
        .map((r) => {
          let contentBlocks: ContentBlock[] | null = null
          if (r.content.startsWith('[')) {
            try {
              contentBlocks = JSON.parse(r.content) as ContentBlock[]
            } catch {}
          }
          return { id: r.id, role: r.role, content: r.content, content_blocks: contentBlocks, character: r.character, status: r.status }
        }),
    )
}

async function persistMessage(
  db: D1Database,
  conversationId: string,
  role: 'user' | 'assistant',
  content: string | ContentBlock[],
  characterId: string = 'iris',
  status: 'complete' | 'streaming' | 'abandoned' = 'complete',
  clientMsgId: string | null = null,
): Promise<string> {
  const id = newId()
  const t = nowSec()
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  await db.batch([
    db
      .prepare(
        'INSERT INTO messages (id, conversation_id, role, content, character, status, client_msg_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(id, conversationId, role, serialized, characterId, status, clientMsgId, t, t),
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
  ])
  return id
}

async function updateMessage(
  db: D1Database,
  messageId: string,
  content: string | ContentBlock[],
): Promise<void> {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  await db.prepare('UPDATE messages SET content = ? WHERE id = ?').bind(serialized, messageId).run()
}

/**
 * Flush accumulated content to a streaming assistant row without closing it.
 * Used during character-voice switches where the character does not change.
 */
async function appendMessageContent(
  db: D1Database,
  messageId: string,
  content: string | ContentBlock[],
): Promise<void> {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  await db
    .prepare('UPDATE messages SET content = ?, updated_at = ? WHERE id = ? AND status = ?')
    .bind(serialized, nowSec(), messageId, 'streaming')
    .run()
    .catch(() => {})
}

/**
 * Complete a streaming assistant row: write final content and flip status.
 * Also bumps conversation.updated_at so the conversation list stays sorted.
 */
async function completeMessage(
  db: D1Database,
  conversationId: string,
  messageId: string,
  content: string | ContentBlock[],
): Promise<void> {
  const serialized = typeof content === 'string' ? content : JSON.stringify(content)
  const t = nowSec()
  await db.batch([
    db
      .prepare(`UPDATE messages SET content = ?, status = 'complete', updated_at = ? WHERE id = ?`)
      .bind(serialized, t, messageId),
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
  ])
}

/**
 * Mark a streaming row abandoned when the isolate died before the turn could
 * complete. Partial content (if any) is preserved for "Incomplete reply" UI.
 * Fire-and-forget safe — errors are swallowed so cleanup never breaks callers.
 */
async function abandonMessage(db: D1Database, messageId: string): Promise<void> {
  await db
    .prepare(`UPDATE messages SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'streaming'`)
    .bind(nowSec(), messageId)
    .run()
    .catch(() => {})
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
    const [cefrRows, recentQuizzes] = await Promise.all([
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
