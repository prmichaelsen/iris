import Anthropic from '@anthropic-ai/sdk'
import type { ToolContext, ToolRegistration } from './shared'

import { flashcardTool } from './flashcard'
import { flashcardFreeformTool } from './flashcard-freeform'
import { executeGenderPick } from './gender-pick'
import { definitionTool } from './definition'
import { fillBlankTool } from './fill-blank'
import { setContextTool, viewProgressTool, debugStateTool } from './gamification'
import { regionsTool } from './regions'
import { questsTool } from './quests'
import { sendPenPalLetterTool, checkPenPalAttentionTool } from './pen-pals'
import { studyListTool } from './study-list'
import { generateQuizTool } from './generate-quiz'
import { introduceWordsTool, updateTutorialMemoryTool, completeTutorialTool } from './tutorial'
import { recordFeedbackTool } from './feedback'
import { conjugationTool } from './conjugation'
import { raceTool } from './race'
import { pronunciationCheckTool } from './pronunciation-check'
import { showSceneTool } from './show-scene'
import { startGrammarLessonTool } from './grammar-lesson'

// Tools that require a specific weblab feature to be enabled.
// Key = tool name, value = feature key (must be in treatment 'T1').
// EXPORTED so IrisConversationDO can iterate over all entries and evaluate
// every feature at loadStateFromD1 time — no new gated tool can be missed.
export const FEATURE_GATED_TOOLS: Record<string, string> = {
  check_pronunciation: 'iris-pronunciation-check',
  show_scene: 'iris-character-scenes',
  start_grammar_lesson: 'iris-grammar-lessons',
}

const TOOL_REGISTRY: ToolRegistration[] = [
  flashcardTool,
  flashcardFreeformTool,
  definitionTool,
  fillBlankTool,
  setContextTool,
  viewProgressTool,
  debugStateTool,
  regionsTool,
  questsTool,
  sendPenPalLetterTool,
  checkPenPalAttentionTool,
  studyListTool,
  generateQuizTool,
  introduceWordsTool,
  updateTutorialMemoryTool,
  completeTutorialTool,
  recordFeedbackTool,
  conjugationTool,
  raceTool,
  pronunciationCheckTool,
  showSceneTool,
  startGrammarLessonTool,
]

export function getTools(
  targetLang: { code: string } | null,
  enabledFeatures?: Set<string>,
): Anthropic.Tool[] {
  if (!targetLang) return []
  return TOOL_REGISTRY
    .filter((r) => {
      const featureKey = FEATURE_GATED_TOOLS[r.tool.name]
      if (featureKey) {
        return enabledFeatures?.has(featureKey) ?? false
      }
      return true
    })
    .map((r) => r.tool)
}

export async function executeToolCall(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  if (name === 'flashcard') {
    const mode = input.mode as string
    if (mode === 'gender-pick') {
      return executeGenderPick(input, ctx)
    } else if (mode === 'matching') {
      return flashcardTool.execute(input, ctx)
    } else {
      return `Unknown flashcard mode: ${mode}`
    }
  }
  const reg = TOOL_REGISTRY.find((r) => r.tool.name === name)
  if (!reg) return `Unknown tool: ${name}`
  return reg.execute(input, ctx)
}

export type { ToolContext, ToolRegistration } from './shared'
export { pickVocab, updateSm2, newId, nowSec, ensureUserProgress, type Env, type VocabCard } from './shared'
export { gradeItemAsync, normalizeGerman, storeQuizAttempt, qualityFilter, type QuizItemSpec } from './generate-quiz'
export { gradeVerbForms, normalizeConjugation } from './conjugation'
