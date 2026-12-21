/* @scry.entry
id: code.iris-gemini-live-turn~dba2b248
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:gemini-live", "gemini-live", "weblab:iris-gemini-live", "worker", "topic:turn-engine"]
summary: >
  GeminiLiveRunner: runs Iris's live voice turns on Gemini Live end to end for the iris-gemini-live weblab. Shows captions and the learner's bubble, streams Iris's transcript text and audio to the page, saves both sides to the transcript (D1), runs Gemini's tool calls through Iris's tool executor, restarts the session when a quest switches the character (new prompt and voice), and logs spend with a total cap. Also: GeminiLiveRunner, gemini turn, character switch reopen session, goAway reopen, live_interrupted, gemini_live_usage, spend cap, IRIS_GEMINI_LIVE_CAP_USD
rationale: >
  Gemini replaces the speech-to-text, Claude and text-to-speech chain for T1 learners; this runner is the turn engine for that path, sharing the DO's history, state and broadcast with the ElevenLabs path.
applies: >
  changing how a Gemini turn is saved, debugging a Gemini character switch, changing the Gemini spend cap, porting a new tool to Gemini
seeded_questions:
  - "How does a Gemini Live turn get saved?"
  - "What happens when a quest changes the character on Gemini?"
  - "How is Gemini spend capped?"
  - "GeminiLiveRunner"
@scry.entry.end */

import type Anthropic from '@anthropic-ai/sdk'
import type { ContentBlock, TextContentBlock } from '../shared/types/widgets'
import { getTools, FEATURE_GATED_TOOLS, pickVocab, newId, nowSec } from './tools'
import { buildSystemPromptAsync, buildTutorialBlock, buildReofferBlock } from './system-prompt'
import { loadUserFacts, buildFactsBlock, getMemoriesEnabled } from './user-facts'
import {
  persistMessage, completeMessage, abandonMessage, appendMessageContent, deduplicateRepeatedText,
} from './db-helpers'
import { recordUserResponse } from './conversation-state'
import { stripEmoji } from './emoji-strip'
import { stripInlineMarkdown } from './char-label-strip'
import {
  GEMINI_LIVE_DEFAULT_MODEL, GEMINI_VOICE_NOTE, PcmBatcher, estimateUsageUsd, geminiVoiceFor,
  historyToGeminiTurns, type GeminiEvent, type GeminiFunctionCall, type GeminiTurn, type GeminiUsage,
} from './gemini-live'
import { openGeminiSession, type GeminiSessionHandle } from './gemini-live-session'
import {
  GEMINI_EXCLUDED_TOOLS, applyCharSwitch, refreshStateFromSession, runGeminiToolCalls,
  type CharSwitch, type GeminiDoState,
} from './gemini-live-tools'

/** Default total Gemini spend, in US dollars, the weblab may use before it refuses a new call. */
export const GEMINI_LIVE_DEFAULT_CAP_USD = 10

interface ActiveTurn {
  assistantMsgId: string
  heartbeat: ReturnType<typeof setInterval>
  fullText: string
  iterText: string
  blockText: string
  contentBlocks: ContentBlock[]
  widgetBlocks: import('../shared/types/widgets').WidgetContentBlock[]
  needSeparator: boolean
}

export type GeminiEnv = GeminiDoState['env'] & {
  GEMINI_API_KEY?: string
  IRIS_GEMINI_LIVE_MODEL?: string
  IRIS_GEMINI_LIVE_CAP_USD?: string
}

/** Tool-call ids go back to Claude-format history, which only allows [A-Za-z0-9_-]. */
export function safeToolId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '_') || 'call'
}

export class GeminiLiveRunner {
  private session: GeminiSessionHandle | null = null
  private generation = 0
  private chain: Promise<void> = Promise.resolve()
  private heard = ''
  private turn: ActiveTurn | null = null
  private reopenAfterTurn = false
  private readonly batcher: PcmBatcher
  /** Estimated paid-tier dollars this runner has spent. */
  usageUsd = 0

  constructor(
    private readonly dos: GeminiDoState,
    private readonly onClosed: (reason: string, detail?: Record<string, unknown>) => void,
    /** Seams for tests: how the socket opens and how the prompt is built. */
    private readonly seams: {
      connect?: typeof openGeminiSession
      config?: (dos: GeminiDoState) => Promise<{ systemPrompt: string; tools: Anthropic.Tool[]; voiceName: string }>
    } = {},
  ) {
    this.batcher = new PcmBatcher((wav) => {
      const ws = this.dos.makeBroadcastWS()
      ws.send(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) as ArrayBuffer)
    })
  }

  get open(): boolean { return !!this.session && !this.session.closed }

  private get env(): GeminiEnv { return this.dos.env as GeminiEnv }

  // ---- Session ----

  private async sessionConfig(): Promise<{ systemPrompt: string; tools: Anthropic.Tool[]; voiceName: string }> {
    const { env, userId, targetLang, featureFlags } = this.dos
    const vocab = targetLang ? await pickVocab(env.DB, userId, targetLang.code, 5) : []
    const memories = await getMemoriesEnabled(env.DB, userId)
    const facts = memories ? await loadUserFacts(env.DB, userId, '') : []
    const tutorialBlock = this.dos.tutorialComplete === 0
      ? buildTutorialBlock(targetLang, this.dos.tutorialMemory)
      : buildReofferBlock(targetLang, this.dos.tutorialMemory)
    const base = await buildSystemPromptAsync(
      targetLang, vocab, this.dos.activeCharacter, env.DB, userId,
      this.dos.activeCharacterId, this.dos.activeQuest || undefined, this.dos.currentRegion,
      buildFactsBlock(facts), tutorialBlock,
      featureFlags.get('iris-character-scenes') ?? false,
      featureFlags.get('iris-grammar-lessons') ?? false,
    )
    const enabled = new Set<string>(Object.values(FEATURE_GATED_TOOLS).filter((f) => featureFlags.get(f)))
    const questNote = this.dos.activeQuest
      ? `\n- The quest "${this.dos.activeQuest}" is already active and you are ${this.dos.activeCharacter.name}. Never call the quests tool to activate it again; just speak in character.`
      : ''
    return {
      systemPrompt: base + GEMINI_VOICE_NOTE + questNote,
      tools: getTools(targetLang, enabled).filter((t) => !GEMINI_EXCLUDED_TOOLS.has(t.name)),
      voiceName: geminiVoiceFor(this.dos.activeCharacterId),
    }
  }

  /** Spend so far against the cap, in US dollars. */
  private async spentUsd(): Promise<number> {
    const row = await this.dos.env.DB
      .prepare('SELECT COALESCE(SUM(est_usd), 0) AS usd FROM gemini_live_usage')
      .first<{ usd: number }>()
      .catch(() => null)
    return row?.usd ?? 0
  }

  private capUsd(): number {
    const n = Number(this.env.IRIS_GEMINI_LIVE_CAP_USD)
    return Number.isFinite(n) && n > 0 ? n : GEMINI_LIVE_DEFAULT_CAP_USD
  }

  private async openSession(extraContext: GeminiTurn[] = []): Promise<void> {
    // NOTE: the worker secret GEMINI_API_KEY is currently the box's shared key
    // (the Overseer's gemini-api-key.overseer-measurement), put there by the
    // originator's amended directive of 2026-12-21. The iris-gemini-live
    // weblab therefore stays originator-only; replace it with Iris's own key
    // before opening the weblab to anyone else.
    const apiKey = this.env.GEMINI_API_KEY
    if (!apiKey) throw new Error('gemini_not_configured')
    if ((await this.spentUsd()) >= this.capUsd()) throw new Error('gemini_spend_cap')
    const cfg = await (this.seams.config ? this.seams.config(this.dos) : this.sessionConfig())
    const gen = ++this.generation
    this.session = await (this.seams.connect ?? openGeminiSession)({
      apiKey,
      model: this.env.IRIS_GEMINI_LIVE_MODEL || GEMINI_LIVE_DEFAULT_MODEL,
      ...cfg,
      context: [...historyToGeminiTurns(this.dos.history), ...extraContext],
      onEvent: (ev) => this.enqueue(gen, ev),
      onClose: (info) => {
        if (gen !== this.generation) return
        this.session = null
        this.onClosed('gemini_closed', { code: info.code, reason: info.reason })
      },
    })
  }

  async start(): Promise<void> {
    await this.openSession()
  }

  sendPCM(pcm: ArrayBuffer): void {
    if (this.session && !this.session.closed) this.session.sendPCM(pcm)
  }

  /** A typed line, or an instruction from the app (a widget debrief, a help start). */
  sendLine(text: string, silent: boolean): void {
    if (!this.session || this.session.closed) return
    if (!silent) this.heard = text
    this.session.sendText(text)
  }

  stop(): void {
    this.generation++
    const s = this.session
    this.session = null
    try { s?.close() } catch { /* gone */ }
    this.chain = this.chain.then(() => this.finishTurn()).catch(() => { /* already logged */ })
  }

  // ---- Events (handled one at a time, in the order Gemini sent them) ----

  private enqueue(gen: number, ev: GeminiEvent): void {
    this.chain = this.chain.then(async () => {
      if (gen !== this.generation) return
      try { await this.handle(ev) } catch (err) {
        console.error('[iris gemini] event handler failed:', ev.kind, err instanceof Error ? err.message : err)
      }
    })
  }

  private async handle(ev: GeminiEvent): Promise<void> {
    // Event kinds only (no audio, no text): enough to follow a turn in the logs.
    if (ev.kind !== 'audio' && ev.kind !== 'inputText' && ev.kind !== 'outputText' && ev.kind !== 'usage') {
      console.log(`[iris gemini] event: ${ev.kind}${ev.kind === 'toolCall' ? ' ' + ev.calls.map((c) => c.name).join(',') : ''}`)
    }
    switch (ev.kind) {
      case 'inputText':
        this.heard += ev.text
        this.dos.broadcastRaw({ type: 'live_caption', text: this.heard })
        break
      case 'outputText':
        await this.ensureTurn()
        this.addText(ev.text)
        break
      case 'audio':
        await this.ensureTurn()
        this.batcher.push(ev.pcm)
        break
      case 'toolCall':
        await this.ensureTurn()
        await this.handleToolCall(ev.calls)
        break
      case 'interrupted':
        // The learner talked over the reply: drop queued audio, tell the page to stop playing.
        this.batcher.reset()
        this.dos.broadcastRaw({ type: 'live_interrupted' })
        await this.finishTurn()
        break
      case 'turnComplete':
        await this.finishTurn()
        break
      case 'goAway':
        if (this.turn) this.reopenAfterTurn = true
        else await this.reopen()
        break
      case 'usage':
        await this.recordUsage(ev.usage)
        break
      default:
        break
    }
  }

  // ---- A model turn ----

  private async ensureTurn(): Promise<void> {
    if (this.turn) return
    const { env, conversationId, userId } = this.dos
    const userText = this.heard.trim()
    this.heard = ''
    if (userText) {
      this.dos.broadcastRaw({ type: 'transcript', text: userText })
      this.dos.history.push({ role: 'user', content: userText })
      await persistMessage(env.DB, conversationId, 'user', userText, 'user')
      recordUserResponse(conversationId)
    }
    await env.DB
      .prepare(`UPDATE messages SET status = 'abandoned', updated_at = ? WHERE conversation_id = ? AND status = 'streaming'`)
      .bind(nowSec(), conversationId).run().catch(() => {})
    const id = newId()
    const t = nowSec()
    await env.DB
      .prepare(`INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
                VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`)
      .bind(id, conversationId, this.dos.activeCharacterId, t, t).run()
    const heartbeat = setInterval(() => {
      env.DB.prepare(`UPDATE messages SET updated_at = ? WHERE id = ? AND status = 'streaming'`)
        .bind(nowSec(), id).run().catch(() => {})
    }, 30_000)
    this.turn = {
      assistantMsgId: id, heartbeat, fullText: '', iterText: '', blockText: '',
      contentBlocks: [], widgetBlocks: [], needSeparator: false,
    }
    console.log(`[iris gemini] turn_start: user_id=${userId} msg_id=${id} user_len=${userText.length}`)
  }

  private addText(raw: string): void {
    const t = this.turn
    if (!t) return
    let text = stripInlineMarkdown(stripEmoji(raw))
    if (!text) return
    if (t.needSeparator && text.trim()) { text = `\n\n${text.trimStart()}`; t.needSeparator = false }
    t.iterText += text; t.fullText += text; t.blockText += text
    this.dos.broadcastRaw({ type: 'response_text', delta: text })
  }

  private flushTextBlock(t: ActiveTurn): void {
    if (t.blockText.trim()) {
      t.contentBlocks.push({ type: 'text', text: deduplicateRepeatedText(t.blockText) })
      t.blockText = ''
    }
  }

  private async handleToolCall(calls: GeminiFunctionCall[]): Promise<void> {
    const t = this.turn
    if (!t) return
    const { env, conversationId } = this.dos
    this.batcher.flush()
    this.flushTextBlock(t)
    const toolUse = calls.map((c) => ({ type: 'tool_use' as const, id: safeToolId(c.id), name: c.name, input: c.args }))
    const useContent: Anthropic.ContentBlockParam[] = [
      ...(t.iterText.trim() ? [{ type: 'text' as const, text: t.iterText }] : []),
      ...toolUse,
    ]
    this.dos.history.push({ role: 'assistant', content: useContent })
    await persistMessage(env.DB, conversationId, 'assistant', JSON.stringify(useContent) as unknown as ContentBlock[], '__tool_use__')
    t.iterText = ''

    const prevCharId = this.dos.activeCharacterId
    const { results, charSwitch } = await runGeminiToolCalls(this.dos, calls, {
      currentAssistantMsgId: t.assistantMsgId, turnWidgetBlocks: t.widgetBlocks, contentBlocks: t.contentBlocks,
    })
    const resultBlocks: Anthropic.ToolResultBlockParam[] = results.map((r) => ({
      type: 'tool_result', tool_use_id: safeToolId(r.call.id), content: r.result,
    }))
    this.dos.history.push({ role: 'user', content: resultBlocks })
    await persistMessage(env.DB, conversationId, 'user', JSON.stringify(resultBlocks) as unknown as ContentBlock[], '__tool_result__')
    t.needSeparator = true

    let sw: CharSwitch | null = charSwitch
    if (!sw) {
      await refreshStateFromSession(this.dos)
      if (this.dos.activeCharacterId !== prevCharId) {
        sw = { characterId: this.dos.activeCharacterId, voiceId: this.dos.activeVoiceId, questId: this.dos.activeQuest, region: this.dos.currentRegion }
      }
    }
    if (sw) {
      await this.switchCharacter(t, prevCharId, sw, results.map((r) => `${r.call.name}: ${r.result.slice(0, 200)}`))
      return
    }
    console.log(`[iris gemini] tool_results: ${results.map((r) => `${r.call.name}=${r.result.length}b`).join(',')}`)
    const note = results.some((r) => r.call.name === 'show_scene') ? await this.sceneNote() : ''
    this.session?.sendToolResponses(results.map((r) => ({
      id: r.call.id, name: r.call.name,
      response: { result: r.call.name === 'show_scene' && note ? `${r.result}\n\n${note}` : r.result },
    })))
  }

  /** The German lines of the scene just delivered: Claude gets them from a hidden history row, Gemini from the tool answer. */
  private async sceneNote(): Promise<string> {
    const row = await this.dos.env.DB
      .prepare(`SELECT content FROM messages WHERE conversation_id = ? AND character = '__scene_note__' ORDER BY created_at DESC LIMIT 1`)
      .bind(this.dos.conversationId).first<{ content: string }>().catch(() => null)
    return row?.content ?? ''
  }

  /** Character or quest change: close the outgoing bubble, open the next speaker's, restart the session with the new prompt and voice. */
  private async switchCharacter(t: ActiveTurn, prevCharId: string, sw: CharSwitch, summaries: string[]): Promise<void> {
    const { env, conversationId } = this.dos
    applyCharSwitch(this.dos, sw)
    if (t.contentBlocks.length > 0) {
      const hasSpecial = t.contentBlocks.some((b) => b.type !== 'text')
      const text = t.contentBlocks.filter((b): b is TextContentBlock => b.type === 'text').map((b) => b.text).join('')
      const content: ContentBlock[] | string = hasSpecial ? t.contentBlocks : text
      if (text.trim() || hasSpecial) {
        if (sw.characterId !== prevCharId) {
          await completeMessage(env.DB, conversationId, t.assistantMsgId, content)
          this.dos.broadcastRaw({ type: 'bubble_message_id', id: t.assistantMsgId })
          t.assistantMsgId = newId()
          const now = nowSec()
          await env.DB
            .prepare(`INSERT INTO messages (id, conversation_id, role, content, character, status, created_at, updated_at)
                      VALUES (?, ?, 'assistant', '', ?, 'streaming', ?, ?)`)
            .bind(t.assistantMsgId, conversationId, sw.characterId, now, now).run()
        } else {
          await appendMessageContent(env.DB, t.assistantMsgId, content)
        }
      }
      t.contentBlocks = []
    }
    this.batcher.flush()
    this.dos.broadcastRaw({ type: 'bubble_audio_flush' })
    const name = this.dos.activeCharacter.name
    await this.reopen(
      `[Scene change. ${summaries.join(' ')} You are now ${name}. Speak your first line as ${name} now, in character, without announcing the change.]`,
    )
  }

  /** Replace the Gemini session with a fresh one (new prompt and voice) and keep the conversation going. */
  private async reopen(instruction?: string): Promise<void> {
    const old = this.session
    this.generation++
    this.session = null
    try { old?.close() } catch { /* gone */ }
    const t = this.turn
    const partial: GeminiTurn[] = t && t.fullText.trim() ? [{ role: 'model', parts: [{ text: t.fullText }] }] : []
    try {
      await this.openSession(partial)
      if (instruction) (this.session as GeminiSessionHandle | null)?.sendText(instruction)
    } catch (err) {
      console.error('[iris gemini] reopen failed:', err instanceof Error ? err.message : err)
      this.onClosed('gemini_reopen_failed', { error: err instanceof Error ? err.message : String(err) })
    }
  }

  private async finishTurn(): Promise<void> {
    const t = this.turn
    if (!t) return
    this.turn = null
    clearInterval(t.heartbeat)
    this.batcher.flush()
    this.flushTextBlock(t)
    const { env, conversationId } = this.dos
    if (t.fullText.trim() || t.widgetBlocks.length > 0) {
      this.dos.history.push({ role: 'assistant', content: deduplicateRepeatedText(t.fullText) || '(widget interaction)' })
      const blocks: ContentBlock[] = [...t.contentBlocks, ...t.widgetBlocks]
      const hasSpecial = blocks.some((b) => b.type !== 'text')
      const text = blocks.filter((b): b is TextContentBlock => b.type === 'text').map((b) => b.text).join('\n\n')
      if (text.trim() || hasSpecial) {
        await completeMessage(env.DB, conversationId, t.assistantMsgId, hasSpecial ? blocks : text)
        this.dos.broadcastRaw({ type: 'bubble_message_id', id: t.assistantMsgId })
      } else {
        await abandonMessage(env.DB, t.assistantMsgId)
      }
    } else {
      await abandonMessage(env.DB, t.assistantMsgId)
    }
    this.dos.broadcastRaw({ type: 'done' })
    console.log(`[iris gemini] turn_done: user_id=${this.dos.userId} text_len=${t.fullText.length} spent_usd=${this.usageUsd.toFixed(4)}`)
    if (this.reopenAfterTurn) { this.reopenAfterTurn = false; await this.reopen() }
  }

  // ---- Spend ----

  private async recordUsage(u: GeminiUsage): Promise<void> {
    const usd = estimateUsageUsd(u)
    this.usageUsd += usd
    const { env, userId } = this.dos
    this.dos.state.waitUntil(
      env.DB
        .prepare('INSERT INTO gemini_live_usage (id, user_id, prompt_tokens, response_tokens, est_usd, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId(), userId, u.promptTokenCount ?? 0, u.responseTokenCount ?? 0, usd, nowSec())
        .run().catch((err) => console.warn('[iris gemini] usage insert failed:', err)),
    )
    if ((await this.spentUsd()) + usd >= this.capUsd()) {
      console.warn('[iris gemini] spend cap reached, closing the call')
      this.stop()
      this.onClosed('gemini_spend_cap')
    }
  }
}
