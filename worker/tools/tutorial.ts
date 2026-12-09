/**
 * tutorial.ts — Tools for iris first-session tutorial tracking.
 *
 * Two tools:
 *   update_tutorial_memory  — write a plain-English note of progress
 *   complete_tutorial       — mark the tutorial done for this user
 *
 * Both update D1 directly.  The DO intercepts the JSON result to sync
 * its in-memory tutorialMemory / tutorialComplete fields without a
 * re-read from D1.
 */
import type { ToolRegistration } from './shared'

// ---- update_tutorial_memory ----

export const updateTutorialMemoryTool: ToolRegistration = {
  tool: {
    name: 'update_tutorial_memory',
    description: [
      'Record progress through the first-session tutorial in plain English.',
      'Call this after each tutorial step (calibration done, flashcards shown,',
      'quest offered/declined/taken, wrap-up said).',
      'Keep the text concise — under 600 characters.',
      'Never call this after `complete_tutorial` has been called.',
      'Produce NO text before this tool call.',
    ].join(' '),
    input_schema: {
      type: 'object' as const,
      properties: {
        text: {
          type: 'string',
          description: 'Concise English note of tutorial steps completed so far. Under 600 chars.',
        },
      },
      required: ['text'],
    },
  },

  async execute(input, ctx) {
    const text = typeof input.text === 'string' ? input.text.slice(0, 600) : ''
    if (!text) return JSON.stringify({ error: 'text is required' })

    try {
      await ctx.env.DB
        .prepare('UPDATE users SET tutorial_memory = ? WHERE id = ?')
        .bind(text, ctx.userId)
        .run()
      return JSON.stringify({ tutorial_memory: text })
    } catch (err) {
      console.error('[tutorial] update_tutorial_memory failed:', err)
      return JSON.stringify({ error: 'db_error' })
    }
  },
}

// ---- complete_tutorial ----

export const completeTutorialTool: ToolRegistration = {
  tool: {
    name: 'complete_tutorial',
    description: [
      'Mark the first-session tutorial as complete for this user.',
      'Call this ONCE, after all checklist items are done',
      '(calibration, flashcards shown, quest offered if German, wrap-up said).',
      'After calling this, do NOT call update_tutorial_memory or complete_tutorial again.',
      'Produce NO text before this tool call.',
    ].join(' '),
    input_schema: {
      type: 'object' as const,
      properties: {},
      required: [],
    },
  },

  async execute(_input, ctx) {
    try {
      await ctx.env.DB
        .prepare('UPDATE users SET tutorial_complete = 1 WHERE id = ?')
        .bind(ctx.userId)
        .run()
      return JSON.stringify({ tutorial_complete: true })
    } catch (err) {
      console.error('[tutorial] complete_tutorial failed:', err)
      return JSON.stringify({ error: 'db_error' })
    }
  },
}
