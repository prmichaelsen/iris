/**
 * Iris v2 state machine — pure transition function.
 *
 * No browser imports. No side effects. No React.
 * Only store.send(event) may change machineState.status.
 *
 * Base events (connected, disconnect, error, retry) are delegated to
 * baseTransitionMachine from @prmichaelsen/chat-core.
 * Iris-specific events are handled directly.
 *
 * State transitions (§2.1 of design.iris-chat-architecture):
 *
 *   Connecting  + connected        → Idle
 *   Connecting  + error            → Error
 *   Idle        + startTalk        → Listening
 *   Speaking    + startTalk        → Listening (PTT barge-in: stops playback, starts next turn)
 *   Idle        + disconnect       → Reconnecting
 *   Idle        + error            → Error
 *   Listening   + stopTalk         → Thinking
 *   Idle        + sendText         → Thinking (text-only mode: a typed turn)
 *   Listening   + cancelTalk       → Idle
 *   Listening   + disconnect       → Reconnecting
 *   Thinking    + tts_play_start   → Speaking(name)
 *   Thinking    + turn_done        → Idle  (no audio was sent)
 *   Thinking    + tool_start       → ActivityPreparing(activity)
 *   Thinking    + disconnect       → Reconnecting
 *   Speaking    + tts_drained (no pending)   → Idle
 *   Speaking    + tts_drained (pending)      → ActivityPreparing(pending)
 *   Speaking    + tool_start       → Speaking (sets pendingActivity)
 *   Speaking    + character_switch → Speaking(name)
 *   Speaking    + disconnect       → Reconnecting
 *   ActivityPreparing + activity_complete → Thinking
 *   ActivityPreparing + activity_cancel   → Idle
 *   ActivityPreparing + disconnect        → Reconnecting
 *   Reconnecting + connected       → Idle
 *   Reconnecting + error           → Error
 *   Error + retry                  → Reconnecting
 *   any + disconnect               → Reconnecting
 *   any + error                    → Error
 */

import { baseTransitionMachine } from '@prmichaelsen/chat-core'
import type { BaseMachineEvent } from '@prmichaelsen/chat-core'

// ---- Types ----

export type MachineStatus =
  | 'Connecting'
  | 'Reconnecting'
  | 'Idle'
  | 'Listening'
  | 'Thinking'
  | 'Speaking'
  | 'ActivityPreparing'
  | 'Error'

/**
 * Iris conversation machine state.
 *
 * BaseMachineState is a structural subset of MachineState: the base statuses
 * (Connecting, Reconnecting, Idle, Error) are present in MachineStatus.
 * We do NOT use `extends BaseMachineState` because TypeScript would reject
 * the wider MachineStatus; instead we cast at the baseTransitionMachine
 * call site.
 */
export interface MachineState {
  status: MachineStatus
  speakerName?: string        // set when status === 'Speaking'
  pendingActivity?: string    // set while Speaking, consumed on tts_drained
  activityType?: string       // set when status === 'ActivityPreparing'
  errorMessage?: string
}

/** Iris-specific events (beyond the four base events). */
type IrisEvent =
  | { type: 'startTalk' }
  | { type: 'stopTalk' }
  | { type: 'cancelTalk' }
  | { type: 'sendText' }
  | { type: 'tts_play_start'; speakerName: string }
  | { type: 'tts_drained' }
  | { type: 'turn_done' }
  | { type: 'tool_start'; activity: string }
  | { type: 'activity_complete' }
  | { type: 'activity_cancel' }
  | { type: 'character_switch'; speakerName: string }

export type MachineEvent = BaseMachineEvent | IrisEvent

// ---- Transition function ----

/**
 * Pure state transition function for the iris conversation machine.
 * Delegates base connection events to baseTransitionMachine; handles
 * iris-specific events directly.
 */
export function transitionMachine(
  state: MachineState,
  event: MachineEvent,
): MachineState {
  // `disconnect` and `error` apply from any state — handle before delegating.
  // `baseTransitionMachine` only knows Connecting/Reconnecting/Idle/Error, so
  // iris-specific states (Listening, Thinking, Speaking, ActivityPreparing)
  // would be returned unchanged by it.
  if (event.type === 'disconnect') {
    return { status: 'Reconnecting' }
  }
  if (event.type === 'error') {
    return { status: 'Error', errorMessage: event.message }
  }

  // Delegate remaining base events (connected, retry) to chat-core.
  if (event.type === 'connected' || event.type === 'retry') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const next = baseTransitionMachine(state as any, event)
    return next as MachineState
  }

  // Iris-specific transitions
  switch (event.type) {
    case 'startTalk':
      if (state.status === 'Idle') {
        return { status: 'Listening' }
      }
      // PTT barge-in: allow pressing the talk button while Iris is Speaking.
      // The caller (startTalk in IrisAppV2) stops active playback first, then
      // sends this event so the machine enters Listening for the new turn.
      if (state.status === 'Speaking') {
        return { status: 'Listening' }
      }
      return state

    case 'stopTalk':
      if (state.status === 'Listening') {
        return { status: 'Thinking' }
      }
      return state

    case 'sendText':
      // Text-only mode: a typed turn goes straight to Thinking. Only from
      // Idle; the composer is disabled in every other state.
      if (state.status === 'Idle') {
        return { status: 'Thinking' }
      }
      return state

    case 'cancelTalk':
      if (state.status === 'Listening') {
        return { status: 'Idle' }
      }
      return state

    case 'tts_play_start':
      if (state.status === 'Thinking') {
        return { status: 'Speaking', speakerName: event.speakerName }
      }
      return state

    case 'tts_drained':
      if (state.status === 'Speaking') {
        if (state.pendingActivity) {
          return { status: 'ActivityPreparing', activityType: state.pendingActivity }
        }
        return { status: 'Idle' }
      }
      return state

    case 'turn_done':
      // Fires from the `done` message handler when no TTS audio was ever
      // sent in that turn. Without this, a text-only or tool-only turn
      // leaves the machine stuck in Thinking indefinitely.
      if (state.status === 'Thinking') {
        return { status: 'Idle' }
      }
      return state

    case 'tool_start':
      if (state.status === 'Speaking') {
        // Audio is in flight — do NOT jump to ActivityPreparing yet.
        // Set pendingActivity; tts_drained will transition to ActivityPreparing.
        return { ...state, pendingActivity: event.activity }
      }
      if (state.status === 'Thinking') {
        // No audio in flight — go directly to ActivityPreparing.
        return { status: 'ActivityPreparing', activityType: event.activity }
      }
      return state

    case 'activity_complete':
      if (state.status === 'ActivityPreparing') {
        return { status: 'Thinking' }
      }
      return state

    case 'activity_cancel':
      if (state.status === 'ActivityPreparing') {
        return { status: 'Idle' }
      }
      return state

    case 'character_switch':
      if (state.status === 'Speaking') {
        return {
          status: 'Speaking',
          speakerName: event.speakerName,
          pendingActivity: state.pendingActivity,
        }
      }
      return state

    default: {
      const _exhaustive: never = event
      return state
    }
  }
}
