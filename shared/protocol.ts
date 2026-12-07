// Iris wire-protocol types — v2 architecture.
// ServerMessage = CoreServerMessage (from chat-core) | IrisSpecificMessage.
// Both client and worker import from this module.

import type { CoreServerMessage } from '@prmichaelsen/chat-core'
import type { Widget } from './types/widgets'

// ---- Widget session record (D1 widget_sessions row shape) ----

export interface WidgetSessionRecord {
  session_id: string
  widget_id: string
  widget_type: string
  message_id: string
  status: 'in_progress' | 'complete' | 'abandoned'
  result_json: string | null
}

// ---- Iris-specific server messages ----

type IrisSpecificMessage =
  | {
      type: 'character_state'
      character_id: string
      character_name: string
      voice_id: string
      quest_id: string | null
      region: string
    }
  | { type: 'response_text'; delta: string }
  | { type: 'partial_transcript'; text: string; is_final: boolean }
  | { type: 'transcript_partial'; text: string }
  | { type: 'tts_chunk'; data: ArrayBuffer; seq: number }
  | { type: 'tts_end'; speaker_id: string }
  | { type: 'bubble_audio_flush' }
  | { type: 'bubble_message_id'; id: string }
  | { type: 'tool_start'; label: string; icon: string }
  | { type: 'tool_badge'; label: string; status: 'success' | 'error'; icon: string }
  | { type: 'widget'; widget: Widget; turn_id: string }
  | { type: 'widget_in_progress'; sessions: WidgetSessionRecord[] }
  | { type: 'widget_item_graded'; session_id: string; item_index: number; correct: boolean; correct_answer: string }
  | { type: 'widget_result'; session_id: string; result: unknown }
  | { type: 'widget_cancel'; session_id: string }
  | { type: 'widget_abandoned'; session_id: string; widget_type: string; title: string; count: number }
  | { type: 'done'; message_id: string; audio: string | null; turn_id: string }
  | { type: 'loading_indicator'; show: boolean }
  | { type: 'history'; turns: unknown[] }
  | { type: 'user_chats'; value: boolean }
  | { type: 'transcript'; text: string }
  | { type: 'romanization'; text: string }
  | { type: 'script_preference_prompt' }
  | { type: 'timer_config'; duration_s: number; label: string }
  | { type: 'timer_start' }
  | { type: 'timer_stop' }
  | { type: 'strike'; count: number }
  | { type: 'quest_failed'; message: string }
  | { type: 'quest_completion'; quest_name: string; xp: number }
  | { type: 'live_started' }
  | { type: 'live_closed' }
  | { type: 'billing_blocked'; reason: string }

// Full iris server message = core (chat-core) + iris-specific
export type ServerMessage = CoreServerMessage | IrisSpecificMessage

// ---- Client → Server ----

export type ClientMessage =
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'cancel' }
  | { type: 'audio_chunk'; data: ArrayBuffer }
  | { type: 'widget_answer'; session_id: string; answer: unknown }
  | { type: 'widget_finish'; session_id: string; result: unknown }
  | { type: 'language_change'; code: string }
  | { type: 'script_mode'; enabled: boolean }
