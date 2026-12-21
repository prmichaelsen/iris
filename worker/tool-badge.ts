/* @scry.entry
id: code.iris-tool-badge~04e839ee
kind: code
status: active
weight: 0.6
tags: ["scope:iris", "iris", "topic:tools", "tools", "topic:badges", "badges", "worker"]
summary: >
  makeToolBadge and the activity helpers (isActivityTool, activityLabel, activityIcon): the tool-badge content block built from a tool result, shared by the Claude turn loop and the Gemini turn runner. Also: tool badge, tool_badge content block, quest started badge, activity icon, makeBadge extracted
rationale: >
  One copy of badge rules for both turn engines.
applies: >
  changing a tool badge label, adding an activity tool, reading how tool results show as badges
seeded_questions:
  - "Where are tool badges built?"
  - "makeToolBadge"
@scry.entry.end */

import type { ToolBadgeContentBlock } from '../shared/types/widgets'

/** Build a tool_badge content block from a tool result, or null for internal tools. */
export function makeToolBadge(
  toolName: string,
  toolInput: Record<string, unknown>,
  resultJson: string,
): ToolBadgeContentBlock | null {
  let resultObj: Record<string, unknown> = {}
  try { resultObj = JSON.parse(resultJson) } catch {}
  const isErr = !!(resultObj.error)
  const errDetail = isErr && typeof resultObj.error === 'string' ? resultObj.error : undefined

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
      if (isErr) {
        const errMsg = extractErrDetail(resultObj.error)
        return { type: 'tool_badge', label: 'Could not start quest', status: 'error', icon: 'alert-circle',
          error_heading: "Couldn't start the quest",
          ...(errMsg && { error_detail: errMsg, tool_name: toolName, tool_input: toolInput }),
        }
      }
      const cn = (resultObj.character as { name?: string } | undefined)?.name ?? 'character'
      return { type: 'tool_badge', label: `Quest started: ${cn}`, status: 'success', icon: 'play-circle' }
    }
    if (action === 'complete') {
      if (isErr) {
        const errMsg = extractErrDetail(resultObj.error)
        return { type: 'tool_badge', label: 'Could not end quest', status: 'error', icon: 'alert-circle',
          error_heading: "Couldn't end the quest",
          ...(errMsg && { error_detail: errMsg, tool_name: toolName, tool_input: toolInput }),
        }
      }
      if (resultObj.skipped) return null
      return { type: 'tool_badge', label: 'Quest ended', status: 'success', icon: 'check-circle' }
    }
    return null
  }
  if (toolName === 'study_list') {
    const action = toolInput.action as string
    if (action === 'add') {
      if (isErr) {
        const errMsg = extractErrDetail(resultObj.error)
        return { type: 'tool_badge', label: 'Could not save to study list', status: 'error', icon: 'alert-circle',
          error_heading: "Couldn't save to study list",
          ...(errMsg && { error_detail: errMsg }),
        }
      }
      return { type: 'tool_badge', label: 'Saved to study list', status: 'success', icon: 'bookmark' }
    }
    if (action === 'remove') return { type: 'tool_badge', label: 'Removed from study list', status: 'success', icon: 'bookmark-x' }
    return null
  }
  if (toolName === 'flashcard' || toolName === 'flashcard_freeform')
    return { type: 'tool_badge', label: 'Flashcard', status: isErr ? 'error' : 'success', icon: 'layers', ...(isErr && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }) }
  if (toolName === 'generate_quiz')
    return { type: 'tool_badge', label: isErr ? 'Could not start quiz' : 'Quiz started', status: isErr ? 'error' : 'success', icon: 'list-checks', ...(isErr && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }) }
  if (toolName === 'definition')
    return { type: 'tool_badge', label: 'Definition card', status: isErr ? 'error' : 'success', icon: 'book-open', ...(isErr && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }) }
  if (toolName === 'fill_blank')
    return { type: 'tool_badge', label: 'Fill-in-the-blank', status: isErr ? 'error' : 'success', icon: 'pen-line', ...(isErr && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }) }
  if (toolName === 'start_race') {
    // not_enrolled: weblab gate refused this user. Iris's reply text
    // already explains; no badge needed (and the error chip would be
    // confusing since it implies a system failure).
    if (isErr && resultObj.error === 'not_enrolled') return null
    return { type: 'tool_badge', label: isErr ? 'Could not start race' : 'Race started', status: isErr ? 'error' : 'success', icon: 'timer', ...(isErr && { error_detail: errDetail, tool_name: toolName, tool_input: toolInput }) }
  }
  return null
}

// Helper: is this tool an activity that gets a spinner / cancel badge?
export const isActivityTool = (n: string): boolean =>
  n === 'flashcard' || n === 'flashcard_freeform' || n === 'generate_quiz' ||
  n === 'definition' || n === 'fill_blank' || n === 'start_race'
export const activityLabel = (n: string): string => {
  if (n === 'flashcard' || n === 'flashcard_freeform') return 'Flashcard'
  if (n === 'generate_quiz') return 'Quiz'
  if (n === 'definition') return 'Definition card'
  if (n === 'fill_blank') return 'Fill-in-the-blank'
  if (n === 'start_race') return 'Race'
  return 'Activity'
}
export const activityIcon = (n: string): string => {
  if (n === 'flashcard' || n === 'flashcard_freeform') return 'layers'
  if (n === 'generate_quiz') return 'list-checks'
  if (n === 'definition') return 'book-open'
  if (n === 'fill_blank') return 'pen-line'
  if (n === 'start_race') return 'timer'
  return 'layers'
}

