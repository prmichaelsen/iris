/* @scry.entry
id: code.iris-gemini-live-tools~eb6c6954
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:voice", "voice", "topic:gemini-live", "gemini-live", "weblab:iris-gemini-live", "worker", "topic:tools"]
summary: >
  Tool execution for Gemini Live turns: the GeminiDoState view of the Durable Object, runGeminiToolCalls (same executor, widget sends, badges, tutorial state as the Claude loop in runTurn), applyCharSwitch and refreshStateFromSession. check_pronunciation is excluded because it needs the next recorded blob routed to Azure. Also: GEMINI_EXCLUDED_TOOLS, GeminiDoState, runGeminiToolCalls, applyCharSwitch, tools not ported to Gemini
rationale: >
  Lets Gemini call the same tools as Claude without a second copy of the tool executor.
applies: >
  adding a tool to Gemini turns, changing character switch state handling, debugging a tool called by Gemini
seeded_questions:
  - "Which tools are not available on Gemini Live?"
  - "How does a Gemini tool call reach Iris's tools?"
  - "runGeminiToolCalls"
@scry.entry.end */

import type Anthropic from '@anthropic-ai/sdk'
import type {
  ContentBlock, LessonCardContentBlock, ToolBadgeContentBlock, WidgetContentBlock,
} from '../shared/types/widgets'
import { executeToolCall, type Env } from './tools'
import { getCharacter, type Character } from './characters'
import {
  clearConversationState, getOrCreateConversationState, resetStrikes,
} from './conversation-state'
import { makeToolBadge, isActivityTool, activityLabel, activityIcon } from './tool-badge'
import type { GeminiFunctionCall } from './gemini-live'

/**
 * The slice of IrisConversationDO state a Gemini Live turn reads and
 * writes. The DO instance is cast to this shape (its fields are private
 * in TypeScript only), so the Gemini path shares the conversation's
 * state, history and broadcast with the ElevenLabs path instead of
 * keeping a second copy.
 */
export interface GeminiDoState {
  env: Env & { DB: D1Database }
  userId: string
  userEmail: string
  conversationId: string
  targetLang: { code: string; name: string; english: string } | null
  featureFlags: Map<string, boolean>
  activeCharacterId: string
  activeCharacter: Character
  activeVoiceId: string
  activeQuest: string | null
  currentRegion: string
  history: Anthropic.MessageParam[]
  tutorialMemory: string | null
  tutorialComplete: number
  userTtsSpeed: number
  activityCancelPending: boolean
  lastFailedActivityTool: string | null
  textOnlyMode: boolean
  pronunciationCheckWidgetId: string | null
  pronunciationCheckSessionId: string | null
  pronunciationCheckReferenceText: string
  pronunciationCheckAttemptIndex: number
  broadcastRaw(payload: Record<string, unknown>): void
  makeBroadcastWS(): WebSocket
  state: { waitUntil(p: Promise<unknown>): void }
}

export interface CharSwitch {
  characterId: string
  voiceId: string
  questId: string | null
  region: string
}

export interface ToolTurn {
  currentAssistantMsgId: string
  turnWidgetBlocks: WidgetContentBlock[]
  /** Blocks of the open bubble; badges and lesson cards are appended here. */
  contentBlocks: ContentBlock[]
}

export interface ToolRunResult {
  call: GeminiFunctionCall
  result: string
  /** The learner cancelled this activity while it loaded: no answer is owed to the model. */
  cancelled: boolean
}

/** Tools Gemini cannot run: pronunciation scoring needs the learner's next recorded blob routed to Azure. */
export const GEMINI_EXCLUDED_TOOLS = new Set(['check_pronunciation'])

/** True when `call` activates the quest that is already running. */
export function isRepeatQuestActivation(call: GeminiFunctionCall, activeQuest: string | null): boolean {
  return call.name === 'quests' && call.args.action === 'activate' && !!activeQuest && call.args.quest_id === activeQuest
}

/**
 * Runs the tool calls of one Gemini turn through the same executor and
 * with the same side effects as the Claude loop in runTurn: widget sends,
 * badges, tutorial state, character switches captured for the caller.
 */
export async function runGeminiToolCalls(
  dos: GeminiDoState, calls: GeminiFunctionCall[], turn: ToolTurn,
): Promise<{ results: ToolRunResult[]; charSwitch: CharSwitch | null }> {
  let charSwitch: CharSwitch | null = null
  const interceptSend = (payload: Record<string, unknown>): void => {
    if (payload.type === 'character_state') {
      charSwitch = {
        characterId: (payload.character_id as string) || dos.activeCharacterId,
        voiceId: (payload.voice_id as string) || dos.activeVoiceId,
        questId: (payload.quest_id as string | null) ?? null,
        region: (payload.region as string) || dos.currentRegion,
      }
    }
    if (payload.type === 'lesson-card') {
      turn.contentBlocks.push({
        type: 'lesson-card',
        topic_slug: payload.topic_slug as string,
        title_en: payload.title_en as string,
        explanation_en: payload.explanation_en as string,
        examples: payload.examples as Array<{ de: string; en: string }>,
      } satisfies LessonCardContentBlock)
    }
    if (payload.type === 'pronunciation_check_start') {
      if (typeof payload.widget_id === 'string' && typeof payload.reference_text === 'string') {
        dos.pronunciationCheckWidgetId = payload.widget_id
        dos.pronunciationCheckSessionId = payload.widget_id
        dos.pronunciationCheckReferenceText = payload.reference_text
        dos.pronunciationCheckAttemptIndex = 0
      }
      return
    }
    if (dos.activityCancelPending && payload.type === 'widget') return
    dos.broadcastRaw(payload)
  }

  const results: ToolRunResult[] = []
  for (const call of calls) {
    // A restarted session (after a character switch) can ask for the quest
    // that is already running; answer without running it again.
    if (isRepeatQuestActivation(call, dos.activeQuest)) {
      results.push({
        call, cancelled: false,
        result: JSON.stringify({
          skipped: true,
          note: `The quest ${dos.activeQuest} is already active and you are ${dos.activeCharacter.name}. Do not call quests again; speak your first line now, in character.`,
        }),
      })
      continue
    }
    if (isActivityTool(call.name)) {
      dos.broadcastRaw({ type: 'tool_start', label: activityLabel(call.name), icon: activityIcon(call.name) })
    }
    const result = await executeToolCall(call.name, call.args, {
      env: dos.env, userId: dos.userId, email: dos.userEmail || undefined,
      server: {} as unknown as WebSocket, send: interceptSend,
      targetLang: dos.targetLang, turnWidgetBlocks: turn.turnWidgetBlocks,
      conversationId: dos.conversationId, currentAssistantMsgId: turn.currentAssistantMsgId,
      conversationHistory: dos.history, ttsSpeed: dos.userTtsSpeed,
    })
    if (dos.activityCancelPending && isActivityTool(call.name)) {
      dos.activityCancelPending = false
      const cb: ToolBadgeContentBlock = {
        type: 'tool_badge', label: activityLabel(call.name) + ' · cancelled',
        status: 'cancelled', icon: activityIcon(call.name),
      }
      dos.broadcastRaw({ type: 'tool_badge', label: cb.label, status: cb.status, icon: cb.icon })
      turn.contentBlocks.push(cb)
      results.push({ call, result: 'The learner cancelled this activity.', cancelled: true })
      continue
    }
    if (call.name === 'update_tutorial_memory') {
      try {
        const r = JSON.parse(result) as { tutorial_memory?: string }
        if (typeof r.tutorial_memory === 'string') dos.tutorialMemory = r.tutorial_memory
      } catch { /* not JSON */ }
    } else if (call.name === 'complete_tutorial') {
      try {
        const r = JSON.parse(result) as { tutorial_complete?: boolean }
        if (r.tutorial_complete) dos.tutorialComplete = 1
      } catch { /* not JSON */ }
    }
    const badge = makeToolBadge(call.name, call.args, result)
    if (badge) {
      dos.broadcastRaw({
        type: 'tool_badge', label: badge.label, status: badge.status, icon: badge.icon,
        ...(badge.error_detail !== undefined && { error_detail: badge.error_detail }),
        ...(badge.error_heading !== undefined && { error_heading: badge.error_heading }),
        ...(badge.tool_name !== undefined && { tool_name: badge.tool_name }),
        ...(badge.tool_input !== undefined && { tool_input: badge.tool_input }),
      })
      turn.contentBlocks.push(badge)
      if (badge.status === 'error' && isActivityTool(call.name)) dos.lastFailedActivityTool = call.name
    }
    results.push({ call, result, cancelled: false })
  }
  return { results, charSwitch }
}

/**
 * Applies a character or quest change to the DO's state, as runTurn does
 * after its tools: strike and conversation-state resets, the new
 * character and voice, and the quest-completion notice. The caller owns
 * the message bubbles.
 */
export function applyCharSwitch(dos: GeminiDoState, sw: CharSwitch): void {
  const { characterId, voiceId, questId, region } = sw
  const questJustCompleted = !questId && !!dos.activeQuest
  const completedName = questJustCompleted ? dos.activeCharacter.name : null
  if (questId && questId !== dos.activeQuest) resetStrikes(dos.conversationId)
  if (!questId && dos.activeQuest) {
    clearConversationState(dos.conversationId)
    getOrCreateConversationState(dos.conversationId, characterId, undefined)
  }
  if (characterId !== dos.activeCharacterId) {
    dos.activeCharacter = getCharacter(characterId) || getCharacter('iris')!
    dos.activeCharacterId = characterId
    dos.activeVoiceId = voiceId
  } else if (voiceId !== dos.activeVoiceId) {
    dos.activeVoiceId = voiceId
  }
  dos.activeQuest = questId
  dos.currentRegion = region
  if (questJustCompleted && completedName) {
    dos.broadcastRaw({ type: 'quest_completion', quest_name: completedName })
  }
}

/**
 * Re-reads the session row for quest and region changes a tool committed
 * without a character_state event, as runTurn does.
 */
export async function refreshStateFromSession(dos: GeminiDoState): Promise<void> {
  const refreshed = await dos.env.DB
    .prepare('SELECT active_character, active_quest, current_region, active_voice_id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(dos.userId)
    .first<{ active_character: string | null; active_quest: string | null; current_region: string | null; active_voice_id: string | null }>()
  if (!refreshed) return
  const nextCid = refreshed.active_character || 'iris'
  const nextQ = refreshed.active_quest
  const nextR = refreshed.current_region || dos.currentRegion
  if (nextQ && nextQ !== dos.activeQuest) resetStrikes(dos.conversationId)
  if (!nextQ && dos.activeQuest) {
    clearConversationState(dos.conversationId)
    getOrCreateConversationState(dos.conversationId, nextCid, undefined)
  }
  if (nextCid !== dos.activeCharacterId) {
    dos.activeCharacter = getCharacter(nextCid) || getCharacter('iris')!
    dos.activeCharacterId = nextCid
    dos.activeVoiceId = refreshed.active_voice_id || dos.activeCharacter.voice_id
  } else if (refreshed.active_voice_id && refreshed.active_voice_id !== dos.activeVoiceId) {
    dos.activeVoiceId = refreshed.active_voice_id
  }
  dos.activeQuest = nextQ
  dos.currentRegion = nextR
}
