/**
 * tutorial.ts — Tools for iris first-session tutorial tracking.
 *
 * Three tools:
 *   introduce_words         — mark vocab words as introduced before drilling
 *   update_tutorial_memory  — write a plain-English note of progress
 *   complete_tutorial       — mark the tutorial done for this user
 *
 * Both update_tutorial_memory and complete_tutorial update D1 directly.
 * The DO intercepts the JSON result to sync its in-memory tutorialMemory /
 * tutorialComplete fields without a re-read from D1.
 */
import { nowSec, type ToolRegistration } from './shared'

// ---- introduce_words ----

export const introduceWordsTool: ToolRegistration = {
  tool: {
    name: 'introduce_words',
    description: [
      'Mark a list of target-language words as introduced to this learner so they will',
      'appear in flashcards and drills. Call this AFTER Iris has explicitly taught or',
      'reviewed the words in conversation.',
      'For beginners (A1): call after teaching greetings/basics in STEP 2b.',
      'For non-beginners (A2/B1): call after reviewing the words they claim to know.',
      'Produce NO text before this tool call.',
    ].join(' '),
    input_schema: {
      type: 'object' as const,
      properties: {
        lemmas: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target-language lemmas Iris just taught or reviewed (e.g. ["hallo","danke","bitte"]).',
          minItems: 1,
          maxItems: 20,
        },
      },
      required: ['lemmas'],
    },
  },

  async execute(input, ctx) {
    const raw = input.lemmas
    if (!Array.isArray(raw) || raw.length === 0) {
      return JSON.stringify({ error: 'lemmas array is required' })
    }
    const lemmas = raw.filter((x): x is string => typeof x === 'string').slice(0, 20)
    if (lemmas.length === 0) return JSON.stringify({ error: 'lemmas must be strings' })

    const { env, userId, targetLang } = ctx
    if (!targetLang) return JSON.stringify({ error: 'no target language selected' })

    const now = nowSec()
    const introduced: string[] = []
    const notFound: string[] = []

    for (const lemma of lemmas) {
      const vocabItem = await env.DB
        .prepare('SELECT id FROM vocab_items WHERE lemma = ? AND language = ? LIMIT 1')
        .bind(lemma, targetLang.code)
        .first<{ id: number }>()

      if (!vocabItem) {
        notFound.push(lemma)
        continue
      }

      try {
        await env.DB
          .prepare(
            `INSERT INTO user_vocab_progress
             (user_id, vocab_item_id, ease, interval_days, due_at, last_seen_at,
              first_seen_at, correct_count, incorrect_count)
             VALUES (?, ?, 2.5, 0, ?, ?, ?, 0, 0)
             ON CONFLICT(user_id, vocab_item_id)
             DO UPDATE SET
               first_seen_at = COALESCE(user_vocab_progress.first_seen_at, excluded.first_seen_at)`,
          )
          .bind(userId, vocabItem.id, now, now, now)
          .run()
        introduced.push(lemma)
      } catch (err) {
        console.error('[tutorial] introduce_words DB error for lemma', lemma, err)
      }
    }

    return JSON.stringify({ introduced, not_found: notFound, count: introduced.length })
  },
}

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
