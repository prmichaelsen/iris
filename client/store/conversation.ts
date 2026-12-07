/**
 * Iris v2 Zustand conversation store.
 *
 * Phase 1: wired but not yet mounted by any tree.
 * Phase 2: IrisAppV2.tsx mounts this store.
 *
 * Key design (§2.7): store.getState() returns current state at call time —
 * not a closure snapshot. Async WebSocket and AudioQueue callbacks use
 * store.getState() for reads and store.getState().send(event) for writes.
 * This eliminates the useState+useRef duplication patterns (D1, D2, D4).
 */

import { create } from 'zustand'
import { transitionMachine } from './machine'
import type { MachineState, MachineEvent } from './machine'
import type { TurnRecord, ExerciseState } from '../../shared/iris-types'

// ---- Store type ----

export interface ConversationStore {
  // Render state
  turns: TurnRecord[]
  liveTurn: TurnRecord | null

  // Status machine
  machineState: MachineState

  // Current speaker (from character_state messages)
  speakerName: string
  speakerId: string

  // Active exercise / widget
  activeExercise: ExerciseState | null

  // Scroll position (replaces atBottom+atBottomRef duplication)
  atBottom: boolean

  // ---- Actions ----

  /** Route an event through transitionMachine. The only path that may
   *  change machineState.status. */
  send: (event: MachineEvent) => void

  /** Start a new live assistant turn (called at turn start). */
  startLiveTurn: () => void

  /** Append a text delta to the current live turn. */
  appendDelta: (delta: string) => void

  /** Move liveTurn to the turns array and clear liveTurn. */
  commitTurn: (turn: TurnRecord) => void

  /** Replace the full turns array (called on history_load). */
  loadHistory: (turns: TurnRecord[]) => void

  /** Update current speaker name and ID. */
  setSpeaker: (name: string, id: string) => void

  /** Set the active exercise / widget session. */
  setActiveExercise: (ex: ExerciseState | null) => void

  /** Update the scroll-to-bottom flag. */
  setAtBottom: (v: boolean) => void

  /** Attach romanization to the current live turn (called on 'romanization' server message). */
  setLiveTurnRomanization: (text: string) => void

  /** Promote liveTurn → turns[] and clear liveTurn (called on 'done' server message). */
  commitLiveTurn: () => void

  /** Update the D1 message ID on the current live turn (called on 'bubble_message_id'). */
  setLiveTurnId: (id: string) => void
}

// ---- Store ----

export const useConversationStore = create<ConversationStore>((set, get) => ({
  turns: [],
  liveTurn: null,
  machineState: { status: 'Connecting' },
  speakerName: 'Iris',
  speakerId: '',
  activeExercise: null,
  atBottom: true,

  send: (event: MachineEvent) =>
    set((s) => ({
      machineState: transitionMachine(s.machineState, event),
    })),

  startLiveTurn: () =>
    set((s) => ({
      liveTurn: {
        id: Math.random().toString(36).slice(2),
        role: 'assistant' as const,
        speakerName: s.speakerName,
        characterId: s.speakerId || 'iris',
        segments: [],
        widgets: [],
        status: 'streaming' as const,
        createdAt: new Date().toISOString(),
      },
    })),

  appendDelta: (delta: string) =>
    set((s) => {
      // Auto-create liveTurn if not yet started (defensive).
      const live = s.liveTurn ?? {
        id: Math.random().toString(36).slice(2),
        role: 'assistant' as const,
        speakerName: s.speakerName,
        characterId: s.speakerId || 'iris',
        segments: [],
        widgets: [],
        status: 'streaming' as const,
        createdAt: new Date().toISOString(),
      }
      const existing = live.segments[0]
      const updatedText =
        existing?.type === 'text' ? existing.text + delta : delta
      const segments =
        existing?.type === 'text'
          ? [{ ...existing, text: updatedText }, ...live.segments.slice(1)]
          : [{ type: 'text' as const, text: delta }, ...live.segments]
      return { liveTurn: { ...live, segments } }
    }),

  commitTurn: (turn: TurnRecord) =>
    set((s) => ({
      turns: [...s.turns, turn],
      liveTurn: null,
    })),

  loadHistory: (turns: TurnRecord[]) => set({ turns }),

  setSpeaker: (name: string, id: string) => set({ speakerName: name, speakerId: id }),

  setActiveExercise: (ex: ExerciseState | null) => set({ activeExercise: ex }),

  setAtBottom: (v: boolean) => set({ atBottom: v }),

  setLiveTurnRomanization: (text: string) =>
    set((s) => ({
      liveTurn: s.liveTurn ? { ...s.liveTurn, romanization: text } : s.liveTurn,
    })),

  commitLiveTurn: () =>
    set((s) => ({
      turns: s.liveTurn
        ? [...s.turns, { ...s.liveTurn, status: 'complete' as const }]
        : s.turns,
      liveTurn: null,
    })),

  setLiveTurnId: (id: string) =>
    set((s) => {
      // bubble_message_id may arrive after 'done' has already moved liveTurn
      // to the turns array. Update liveTurn if present; otherwise patch the
      // last assistant turn in turns[] so the TTS replay fetch uses the real ID.
      if (s.liveTurn) {
        return { liveTurn: { ...s.liveTurn, id } }
      }
      const turns = [...s.turns]
      for (let i = turns.length - 1; i >= 0; i--) {
        if (turns[i].role === 'assistant') {
          turns[i] = { ...turns[i], id }
          return { turns }
        }
      }
      return {}
    }),
}))
