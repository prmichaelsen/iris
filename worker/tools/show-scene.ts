/// show_scene — delivers a character scene as transcript-native turn rows.
///
/// New architecture (iris-character-scenes weblab):
///   Each scene line is an ordinary D1 messages row (role='assistant',
///   character='lena'|'max'|'sophie') with a SceneLineBlock content block.
///   The scene is bracketed by __scene_start__ and __scene_end__ sentinel rows.
///   A hidden user-side __scene_note__ row gives the model the German lines
///   for follow-up commentary (revised K, 2026-12-12).
///
/// WS delivery: a single {type:'scene', ...} event (Q-A: single event).
/// clip_duration_ms: stored server-side at TTS time from Content-Length (Q-B).
///
/// Gated by iris-character-scenes weblab.

import type {
  SceneStartBlock,
  SceneLineBlock,
  SceneEndBlock,
} from '../../shared/types/widgets'
import {
  newId,
  abandonOtherSessions,
  type ToolContext,
  type ToolRegistration,
} from './shared'
import {
  selectSceneForLevel,
  getSceneScript,
  buildSceneTurnsForInsert,
} from '../character-scenes'
import { nowSec } from '../auth'

export const showSceneTool: ToolRegistration = {
  tool: {
    name: 'show_scene',
    description: `Show a short acted-out scene with the recurring cast (Lena, Max, Sophie) so the learner can observe natural German dialogue. Each character speaks in their own voice. Use this when the learner asks for an example conversation, dialogue, or back-and-forth between characters. Also use it when you judge that a scene would illustrate the current vocabulary or grammar point better than a text example (e.g. turn-taking, greetings, register differences). Never describe what the scene will look like — just call this tool and Iris's commentary comes before and after.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        script_id: {
          type: 'string',
          description: 'Optional: specific pre-authored script_id to show. Omit to auto-select by level.',
        },
        cefr_level: {
          type: 'string',
          enum: ['A1', 'A2', 'B1'],
          description: 'Learner\'s current CEFR level. Used to pick an appropriate scene. Default A1.',
        },
      },
      required: [],
    },
  },
  execute: executeShowScene,
}

async function executeShowScene(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  try {
    return await _runShowScene(input, ctx)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[show_scene] tool error:', msg)
    return `Scene unavailable right now (${msg}). Please describe the vocabulary or grammar point you want to illustrate instead.`
  }
}

async function _runShowScene(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, conversationId, send } = ctx
  const cefrLevel = (input.cefr_level as string) || 'A1'
  const requestedScriptId = input.script_id as string | undefined

  // Pick the scene script.
  const script = requestedScriptId
    ? await getSceneScript(env.DB, requestedScriptId)
    : await selectSceneForLevel(env.DB, cefrLevel)

  if (!script) {
    return 'No scene available right now. Please describe the vocabulary or grammar point you want to illustrate instead.'
  }

  const sceneId = newId()

  // Build all scene turns: TTS audio, clip_duration_ms, model note text.
  const { lineRows, modelNoteText } = await buildSceneTurnsForInsert(
    env.DB, script, env.ELEVENLABS_API_KEY, sceneId,
  )

  // Abandon any in-progress exercises (widget_sessions) the same way the old
  // widget approach did.
  await abandonOtherSessions(env.DB, conversationId, sceneId, send)

  const t = nowSec()

  // Build the rows to insert atomically.
  const startMsgId = newId()
  const endMsgId   = newId()
  const noteMsgId  = newId()

  const startBlock: SceneStartBlock = {
    type: 'scene_start',
    scene_id: sceneId,
    script_id: script.script_id,
    title_de: script.title_de,
    title_en: script.title_en,
    where_de: script.where_de,
    cefr_level: script.cefr_level,
  }

  const lineInserts = lineRows.map((lr) => {
    const block: SceneLineBlock = {
      type: 'scene_line',
      line_id: lr.lineId,
      scene_id: sceneId,
      text_de: lr.textDe,
      text_en: lr.textEn,
      audio_url: lr.audioUrl,
      clip_duration_ms: lr.clipDurationMs,
    }
    return env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, character, scene_id, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'complete', ?7, ?7)`,
    ).bind(newId(), conversationId, 'assistant', JSON.stringify([block]), lr.speakerId, sceneId, t)
  })

  const endBlock: SceneEndBlock = { type: 'scene_end', scene_id: sceneId }

  await env.DB.batch([
    // __scene_start__ row
    env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, character, scene_id, status, created_at, updated_at)
       VALUES (?1, ?2, 'assistant', ?3, '__scene_start__', ?4, 'complete', ?5, ?5)`,
    ).bind(startMsgId, conversationId, JSON.stringify([startBlock]), sceneId, t),

    // Per-line character rows
    ...lineInserts,

    // __scene_end__ row
    env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, character, scene_id, status, created_at, updated_at)
       VALUES (?1, ?2, 'assistant', ?3, '__scene_end__', ?4, 'complete', ?5, ?5)`,
    ).bind(endMsgId, conversationId, JSON.stringify([endBlock]), sceneId, t),

    // __scene_note__ — user-role model history note (not shown to client)
    env.DB.prepare(
      `INSERT INTO messages (id, conversation_id, role, content, character, scene_id, status, created_at, updated_at)
       VALUES (?1, ?2, 'user', ?3, '__scene_note__', ?4, 'complete', ?5, ?5)`,
    ).bind(noteMsgId, conversationId, modelNoteText, sceneId, t),

    // Update conversation timestamp
    env.DB.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
  ])

  // Send a single WS scene event to the client (Q-A: single event).
  send({
    type: 'scene',
    scene_id: sceneId,
    script_id: script.script_id,
    title_de: script.title_de,
    title_en: script.title_en,
    where_de: script.where_de,
    cefr_level: script.cefr_level,
    lines: lineRows.map((lr) => ({
      line_id: lr.lineId,
      speaker_id: lr.speakerId,
      text_de: lr.textDe,
      text_en: lr.textEn,
      audio_url: lr.audioUrl,
      clip_duration_ms: lr.clipDurationMs,
    })),
  })

  return `Scene delivered: "${script.title_de}" (${script.cefr_level}, ${lineRows.length} lines). The scene will play automatically. Comment on the vocabulary or grammar used after it plays, as your normal assistant turn.`
}
