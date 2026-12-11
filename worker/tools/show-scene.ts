/// show_scene — delivers a character-scene widget to the client.
///
/// Gated by the iris-character-scenes weblab (enabled by FEATURE_GATED_TOOLS
/// in tools/index.ts). With the weblab off, this tool is never registered
/// in the tool list so Claude never calls it.
///
/// Pipeline:
///   1. Pick a pre-authored script matching the learner's level (or the
///      originator-specified script_id if provided).
///   2. Generate/fetch TTS audio for each line in the script.
///   3. Send a CharacterSceneWidget to the client via ctx.send().
///   4. Push a WidgetContentBlock so the turn persists on reload.
///   5. Return a short string for Claude to use in its follow-up comment.

import type {
  CharacterSceneWidget,
  WidgetContentBlock,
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
  buildSceneLines,
} from '../character-scenes'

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

  // Scripts are seeded by migration 0082. No seeding at tool-call time.

  // Pick the scene script.
  const script = requestedScriptId
    ? await getSceneScript(env.DB, requestedScriptId)
    : await selectSceneForLevel(env.DB, cefrLevel)

  if (!script) {
    return 'No scene available right now. Please describe the vocabulary or grammar point you want to illustrate instead.'
  }

  // Worker base URL for audio endpoint (same origin as the DO).
  // We pass '' and the client will prefix with the page's origin.
  const workerBaseUrl = ''

  // Generate/fetch TTS audio for each line.
  const lines = await buildSceneLines(env.DB, script, env.ELEVENLABS_API_KEY, workerBaseUrl)

  const widgetId = newId()
  const widget: CharacterSceneWidget = {
    type: 'character-scene',
    widget_id: widgetId,
    script_id: script.script_id,
    title_de: script.title_de,
    title_en: script.title_en,
    cefr_level: script.cefr_level,
    where_de: script.where_de,
    lines,
  }

  await abandonOtherSessions(env.DB, conversationId, widgetId, send)
  send({ type: 'widget', widget })

  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'character-scene',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  return `Scene delivered: "${script.title_de}" (${script.cefr_level}, ${lines.length} lines). The scene will play automatically. Comment on the vocabulary or grammar used after it plays, as your normal assistant turn.`
}
