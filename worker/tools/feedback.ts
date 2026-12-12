/// record_feedback tool — capture user wishes, bug reports, and feature
/// requests to D1 only after explicit user consent.
import type { ToolContext, ToolRegistration } from './shared'
import { newId, nowSec } from './shared'
import { maybeSendFeedbackAlert } from '../feedback-alert'

const VALID_KINDS = ['feature_request', 'bug', 'content_gap', 'other'] as const
type FeedbackKind = (typeof VALID_KINDS)[number]

function isValidKind(value: unknown): value is FeedbackKind {
  return VALID_KINDS.includes(value as FeedbackKind)
}

export const recordFeedbackTool: ToolRegistration = {
  tool: {
    name: 'record_feedback',
    description:
      "Save user feedback — a wish, a bug report, a feature request, or a gap in the content — to the feedback log. ONLY call this tool AFTER the user has explicitly said 'yes' (or equivalent) to Iris's offer to note their feedback. Never call it speculatively or before consent is given. Never call it for things the user is struggling with in German; those are teaching moments, not feedback.",
    input_schema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['feature_request', 'bug', 'content_gap', 'other'],
          description:
            "Category of feedback. 'feature_request': user wishes Iris could do something new. 'bug': something appears broken. 'content_gap': missing vocabulary, topic, or exercise content. 'other': anything else.",
        },
        summary: {
          type: 'string',
          description:
            "Iris's one-sentence restatement of the feedback in English. Keep it specific enough to be actionable: who wants what and in what context. Max 300 characters.",
        },
        user_quote: {
          type: 'string',
          description:
            "The user's exact words as they expressed the wish or complaint. Verbatim. Max 1000 characters.",
        },
      },
      required: ['kind', 'summary', 'user_quote'],
    },
  },

  execute: async (input: Record<string, unknown>, ctx: ToolContext): Promise<string> => {
    try {
      const kind = input.kind
      const summary = typeof input.summary === 'string' ? input.summary.trim() : ''
      const userQuote = typeof input.user_quote === 'string' ? input.user_quote.trim() : ''

      // --- Validate inputs ---
      if (!isValidKind(kind)) {
        return JSON.stringify({
          error: {
            code: 'INVALID_KIND',
            message: `kind must be one of: ${VALID_KINDS.join(', ')}. Got: ${String(kind)}`,
          },
        })
      }
      if (!summary) {
        return JSON.stringify({
          error: { code: 'INVALID_INPUT', message: "'summary' is required and must be non-empty" },
        })
      }
      if (!userQuote) {
        return JSON.stringify({
          error: {
            code: 'INVALID_INPUT',
            message: "'user_quote' is required and must be non-empty",
          },
        })
      }

      const id = newId()
      const now = nowSec()

      await ctx.env.DB.prepare(
        `INSERT INTO feedback
           (id, user_id, conversation_id, message_id, kind, summary, user_quote, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      )
        .bind(
          id,
          ctx.userId,
          ctx.conversationId,
          ctx.currentAssistantMsgId || null,
          kind,
          summary,
          userQuote,
          now,
        )
        .run()

      // Fire-and-forget instant alert — does not wait on the tool result.
      maybeSendFeedbackAlert(ctx.env, {
        id,
        user_id: ctx.userId,
        user_email: ctx.email,
        kind,
        summary,
        user_quote: userQuote,
        conversation_id: ctx.conversationId,
        source: 'iris',
        created_at: now,
      }).catch((err) =>
        console.error('[iris/record_feedback] alert error:', err instanceof Error ? err.message : String(err)),
      )

      return JSON.stringify({
        success: true,
        id,
        kind,
        message: 'Feedback recorded.',
      })
    } catch (error) {
      return JSON.stringify({
        error: {
          code: 'INTERNAL_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      })
    }
  },
}
