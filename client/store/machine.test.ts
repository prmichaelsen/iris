/**
 * Unit tests for iris v2 state machine (§2.1 of design.iris-chat-architecture).
 *
 * No browser. No React. No mocks. Pure transition-function tests.
 * Enumerates all valid transitions from §2.1; asserts invalid transitions
 * return the unchanged state.
 */

import { describe, test, expect } from 'vitest'
import { transitionMachine } from './machine'
import type { MachineState } from './machine'

// ---- Helpers ----

const connecting: MachineState = { status: 'Connecting' }
const idle: MachineState = { status: 'Idle' }
const listening: MachineState = { status: 'Listening' }
const thinking: MachineState = { status: 'Thinking' }
const speaking = (name = 'Iris'): MachineState => ({ status: 'Speaking', speakerName: name })
const speakingWithPending = (pending: string): MachineState => ({
  status: 'Speaking',
  speakerName: 'Iris',
  pendingActivity: pending,
})
const activityPreparing = (type = 'flashcard'): MachineState => ({
  status: 'ActivityPreparing',
  activityType: type,
})
const reconnecting: MachineState = { status: 'Reconnecting' }
const error = (msg = 'oops'): MachineState => ({ status: 'Error', errorMessage: msg })

// ---- Base connection transitions (delegated to baseTransitionMachine) ----

describe('base machine transitions', () => {
  test('Connecting + connected → Idle', () => {
    expect(transitionMachine(connecting, { type: 'connected' })).toEqual({ status: 'Idle' })
  })

  test('Connecting + error → Error', () => {
    expect(transitionMachine(connecting, { type: 'error', message: 'net' })).toEqual({
      status: 'Error',
      errorMessage: 'net',
    })
  })

  test('Idle + disconnect → Reconnecting', () => {
    expect(transitionMachine(idle, { type: 'disconnect' })).toEqual({ status: 'Reconnecting' })
  })

  test('Reconnecting + connected → Idle', () => {
    expect(transitionMachine(reconnecting, { type: 'connected' })).toEqual({ status: 'Idle' })
  })

  test('Reconnecting + error → Error', () => {
    expect(transitionMachine(reconnecting, { type: 'error', message: 'timeout' })).toEqual({
      status: 'Error',
      errorMessage: 'timeout',
    })
  })

  test('Error + retry → Reconnecting', () => {
    expect(transitionMachine(error(), { type: 'retry' })).toEqual({ status: 'Reconnecting' })
  })
})

// ---- Talk lifecycle ----

describe('talk lifecycle', () => {
  test('Idle + startTalk → Listening', () => {
    expect(transitionMachine(idle, { type: 'startTalk' })).toEqual({ status: 'Listening' })
  })

  test('Listening + stopTalk → Thinking', () => {
    expect(transitionMachine(listening, { type: 'stopTalk' })).toEqual({ status: 'Thinking' })
  })

  test('Listening + cancelTalk → Idle', () => {
    expect(transitionMachine(listening, { type: 'cancelTalk' })).toEqual({ status: 'Idle' })
  })

  test('startTalk ignored when not Idle or Speaking', () => {
    expect(transitionMachine(thinking, { type: 'startTalk' })).toEqual(thinking)
  })

  test('Speaking + startTalk → Listening (PTT barge-in)', () => {
    // User pressed talk button while Iris was speaking. The caller stops
    // active playback first; the machine transitions to Listening so the
    // new turn proceeds through Listening → Thinking → Speaking normally.
    expect(transitionMachine(speaking(), { type: 'startTalk' })).toEqual({ status: 'Listening' })
    expect(transitionMachine(speakingWithPending('quiz'), { type: 'startTalk' })).toEqual({ status: 'Listening' })
  })

  test('stopTalk ignored when not Listening', () => {
    expect(transitionMachine(idle, { type: 'stopTalk' })).toEqual(idle)
    expect(transitionMachine(thinking, { type: 'stopTalk' })).toEqual(thinking)
  })
})

// ---- TTS audio lifecycle ----

describe('TTS audio lifecycle', () => {
  test('Thinking + tts_play_start → Speaking(name)', () => {
    expect(transitionMachine(thinking, { type: 'tts_play_start', speakerName: 'Karl' })).toEqual({
      status: 'Speaking',
      speakerName: 'Karl',
    })
  })

  test('Speaking + tts_drained (no pendingActivity) → Idle', () => {
    expect(transitionMachine(speaking('Iris'), { type: 'tts_drained' })).toEqual({ status: 'Idle' })
  })

  test('Speaking + tts_drained (with pendingActivity) → ActivityPreparing', () => {
    expect(transitionMachine(speakingWithPending('flashcard'), { type: 'tts_drained' })).toEqual({
      status: 'ActivityPreparing',
      activityType: 'flashcard',
    })
  })

  test('tts_play_start ignored when not Thinking', () => {
    expect(transitionMachine(idle, { type: 'tts_play_start', speakerName: 'Iris' })).toEqual(idle)
    expect(transitionMachine(speaking(), { type: 'tts_play_start', speakerName: 'Karl' })).toEqual(speaking())
  })

  test('tts_drained ignored when not Speaking', () => {
    expect(transitionMachine(idle, { type: 'tts_drained' })).toEqual(idle)
    expect(transitionMachine(thinking, { type: 'tts_drained' })).toEqual(thinking)
  })
})

// ---- turn_done (Fix C) ----

describe('turn_done', () => {
  test('Thinking + turn_done → Idle (no audio was sent)', () => {
    expect(transitionMachine(thinking, { type: 'turn_done' })).toEqual({ status: 'Idle' })
  })

  test('turn_done ignored when not Thinking', () => {
    expect(transitionMachine(idle, { type: 'turn_done' })).toEqual(idle)
    expect(transitionMachine(speaking(), { type: 'turn_done' })).toEqual(speaking())
  })

  test('stale-status race structurally eliminated — transitionMachine is a pure function', () => {
    // store.send(event) routes through transitionMachine. Because transitionMachine
    // is a pure function that reads state from the store at dispatch time, the
    // stale-closure bug (D3) cannot occur.
    const s1 = transitionMachine(thinking, { type: 'tts_play_start', speakerName: 'Iris' })
    const s2 = transitionMachine(s1, { type: 'tts_drained' })
    expect(s2).toEqual({ status: 'Idle' })
  })
})

// ---- tool_start (Fix A) ----

describe('tool_start (Fix A)', () => {
  test('tool_start while Speaking → Speaking with pendingActivity', () => {
    expect(
      transitionMachine(speaking('Iris'), { type: 'tool_start', activity: 'flashcard' }),
    ).toEqual({ status: 'Speaking', speakerName: 'Iris', pendingActivity: 'flashcard' })
  })

  test('tool_start while Thinking → ActivityPreparing (no audio in flight)', () => {
    expect(transitionMachine(thinking, { type: 'tool_start', activity: 'quiz' })).toEqual({
      status: 'ActivityPreparing',
      activityType: 'quiz',
    })
  })

  test('tool_start while Speaking does NOT jump to ActivityPreparing', () => {
    const result = transitionMachine(speaking('Iris'), { type: 'tool_start', activity: 'flashcard' })
    expect(result.status).toBe('Speaking')
  })

  test('tool_start ignored in other states', () => {
    expect(transitionMachine(idle, { type: 'tool_start', activity: 'x' })).toEqual(idle)
    expect(transitionMachine(listening, { type: 'tool_start', activity: 'x' })).toEqual(listening)
  })
})

// ---- ActivityPreparing ----

describe('ActivityPreparing', () => {
  test('activity_complete → Thinking', () => {
    expect(transitionMachine(activityPreparing(), { type: 'activity_complete' })).toEqual({
      status: 'Thinking',
    })
  })

  test('activity_cancel → Idle', () => {
    expect(transitionMachine(activityPreparing(), { type: 'activity_cancel' })).toEqual({
      status: 'Idle',
    })
  })

  test('activity_complete ignored when not ActivityPreparing', () => {
    expect(transitionMachine(idle, { type: 'activity_complete' })).toEqual(idle)
    expect(transitionMachine(thinking, { type: 'activity_complete' })).toEqual(thinking)
  })
})

// ---- character_switch ----

describe('character_switch', () => {
  test('Speaking + character_switch → Speaking(new name), preserves pendingActivity', () => {
    const state = speakingWithPending('quiz')
    expect(transitionMachine(state, { type: 'character_switch', speakerName: 'Karl' })).toEqual({
      status: 'Speaking',
      speakerName: 'Karl',
      pendingActivity: 'quiz',
    })
  })

  test('Speaking + character_switch (no pending) → Speaking(new name)', () => {
    expect(
      transitionMachine(speaking('Iris'), { type: 'character_switch', speakerName: 'Karl' }),
    ).toEqual({ status: 'Speaking', speakerName: 'Karl', pendingActivity: undefined })
  })

  test('character_switch ignored when not Speaking', () => {
    expect(transitionMachine(idle, { type: 'character_switch', speakerName: 'Karl' })).toEqual(idle)
    expect(transitionMachine(thinking, { type: 'character_switch', speakerName: 'Karl' })).toEqual(
      thinking,
    )
  })
})

// ---- disconnect from any state ----

describe('disconnect from any state', () => {
  test('Listening + disconnect → Reconnecting', () => {
    expect(transitionMachine(listening, { type: 'disconnect' })).toEqual({ status: 'Reconnecting' })
  })

  test('Thinking + disconnect → Reconnecting', () => {
    expect(transitionMachine(thinking, { type: 'disconnect' })).toEqual({ status: 'Reconnecting' })
  })

  test('Speaking + disconnect → Reconnecting', () => {
    expect(transitionMachine(speaking(), { type: 'disconnect' })).toEqual({ status: 'Reconnecting' })
  })

  test('ActivityPreparing + disconnect → Reconnecting', () => {
    expect(transitionMachine(activityPreparing(), { type: 'disconnect' })).toEqual({
      status: 'Reconnecting',
    })
  })
})

// ---- error from any state ----

describe('error from any state', () => {
  test('Idle + error → Error', () => {
    expect(transitionMachine(idle, { type: 'error', message: 'net' })).toEqual({
      status: 'Error',
      errorMessage: 'net',
    })
  })

  test('Speaking + error → Error', () => {
    expect(transitionMachine(speaking(), { type: 'error', message: 'net' })).toEqual({
      status: 'Error',
      errorMessage: 'net',
    })
  })

  test('Thinking + error → Error', () => {
    expect(transitionMachine(thinking, { type: 'error', message: 'net' })).toEqual({
      status: 'Error',
      errorMessage: 'net',
    })
  })
})
