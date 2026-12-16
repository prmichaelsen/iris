// Iris v2 shared types — TurnRecord, TurnSegment, WidgetRecord.
// Used by: client/store/conversation.ts, TurnBubble.tsx (Phase 2),
//          IrisConversationDO.ts (Phase 2).

import type { Widget, ContentBlock } from './types/widgets'

// ---- TurnSegment ----

/** A single segment within a TurnRecord bubble. */
export type TurnSegment =
  | { type: 'text'; text: string }
  | { type: 'badge'; label: string; status: 'success' | 'error'; icon: string }
  | { type: 'badge-loading'; label: string; icon: string }
  | { type: 'badge-cancelled'; label: string; icon: string }
  | {
      type: 'badge-error'
      label: string
      icon: string
      error_detail?: string
      error_heading?: string
      tool_name?: string
      tool_input?: Record<string, unknown>
    }
  | {
      /** Grammar lesson card — pre-authored rule + examples. No interactive state.
       *  `de` in each example may contain `**word**` to bold+underline an article. */
      type: 'lesson-card'
      topic_slug: string
      title_en: string
      explanation_en: string
      examples: Array<{ de: string; en: string }>
    }

// ---- WidgetRecord ----

/** A widget attached to a turn, with its D1 session state. */
export interface WidgetRecord {
  session_id: string
  widget: Widget
  status: 'in_progress' | 'complete' | 'abandoned'
  result?: unknown
}

// ---- TurnRecord ----

/**
 * Canonical turn shape for the v2 architecture.
 * Both the live streaming path (useLiveTurn) and the reload path
 * (D1 → loadHistory) produce TurnRecord.
 * TurnBubble accepts TurnRecord and has no knowledge of which path produced it.
 */
export interface TurnRecord {
  id: string                 // messageId from D1 (empty string while streaming)
  role: 'user' | 'assistant'
  speakerName: string        // e.g. 'Iris' | 'Karl'
  characterId: string
  segments: TurnSegment[]
  widgets: WidgetRecord[]
  status: 'streaming' | 'complete' | 'abandoned'
  createdAt: string
  /** Romanized (Latin-script) transliteration, present for romanization languages. */
  romanization?: string
  /**
   * Raw content_blocks from D1, carried through for scene turns.
   * scene_start, scene_line, scene_end blocks live here — the segments
   * array holds a text placeholder for search/a11y; renderers that need
   * audio_url or clip_duration_ms read rawBlocks instead.
   */
  rawBlocks?: ContentBlock[]
  /**
   * The learner cut this reply off (live mode, messages.cut_off). The
   * bubble draws an em dash after the last spoken word; the dash is
   * never stored in the segments.
   */
  cutOff?: boolean
}

// ---- ExerciseState ----

/** Active exercise state tracked by the Zustand store. */
export interface ExerciseState {
  session_id: string
  widget_type: string
  /** Full widget payload (available when server sent the widget message). */
  widget?: Widget
  /** Widget result, once the server sends widget_result. */
  result?: Record<string, unknown>
}
