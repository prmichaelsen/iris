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
import type { TurnRecord, TurnSegment, ExerciseState, WidgetRecord } from '../../shared/iris-types'
import type { Widget } from '../../shared/types/widgets'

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

  /** Append a text delta to the current live turn.
   *  Appends to the last text segment (or creates a new one after a badge),
   *  matching C's partialSegmentsRef behaviour.
   */
  appendDelta: (delta: string) => void

  /** Push a badge-loading segment onto the live turn's segments.
   *  Called when tool_start fires, before tool execution begins.
   *  Mirrors C's tool_start handler on partialSegmentsRef.
   */
  addBadgeLoading: (label: string, icon: string) => void

  /** Replace the last badge-loading segment with the final tool result badge.
   *  Called when tool_badge fires after tool execution completes.
   *  Mirrors C's tool_badge handler on partialSegmentsRef.
   */
  resolveBadge: (
    label: string,
    status: 'success' | 'error' | 'cancelled',
    icon: string,
    errorDetail?: string,
    errorHeading?: string,
    toolName?: string,
    toolInput?: Record<string, unknown>,
  ) => void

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

  /**
   * Add a widget to the current live turn's widgets list.
   * If liveTurn exists, the widget is appended to it so it commits with the
   * text when 'done' fires. If no liveTurn, a completed widget-only stub
   * turn is added immediately.
   * Mirrors C's setHistory widget-add logic (spec C, widget handling).
   */
  addLiveWidget: (record: WidgetRecord) => void

  /**
   * Update the result for a widget across all turns.
   * Finds the turn containing the matching widget_id and sets its result
   * and status to 'complete'. Called on widget_result.
   */
  setWidgetResult: (widgetId: string, result: Record<string, unknown>) => void

  /**
   * Mark widgets as abandoned by their session IDs.
   * Called on widget_abandoned. Finds each matching widget across turns
   * and sets its status to 'abandoned'.
   */
  abandonWidgets: (widgetIds: string[]) => void

  /**
   * Inject a widget into an existing turn by its message ID.
   * Used for the resume path: server sends widget_sessions with the
   * widget payload and the message_id of the turn that owns it.
   */
  injectWidgetIntoTurn: (messageId: string, widget: Widget) => void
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
      // Append to the last text segment, or push a new one after a badge.
      // Mirrors C's partialSegmentsRef logic: appends to last-if-text,
      // otherwise pushes a new text segment. This keeps pre-tool text and
      // post-tool text in separate segments (separated by a badge), which
      // prevents them from concatenating into one invisible block and
      // avoids the double-translate-icon issue from earlier implementations.
      const segs = live.segments
      const lastIdx = segs.length - 1
      const last = lastIdx >= 0 ? segs[lastIdx] : undefined
      let newSegs: TurnSegment[]
      if (last?.type === 'text') {
        newSegs = [
          ...segs.slice(0, lastIdx),
          { ...last, text: last.text + delta },
        ]
      } else {
        newSegs = [...segs, { type: 'text' as const, text: delta }]
      }
      return { liveTurn: { ...live, segments: newSegs } }
    }),

  addBadgeLoading: (label: string, icon: string) =>
    set((s) => {
      if (!s.liveTurn) return {}
      const segs = s.liveTurn.segments
      // Reuse existing badge-loading if present (batch tool calls).
      const existingIdx = segs.map((seg, i) => ({ seg, i }))
        .reverse()
        .find(({ seg }) => seg.type === 'badge-loading')?.i ?? -1
      let newSegs: TurnSegment[]
      if (existingIdx >= 0) {
        newSegs = segs.map((seg, i) =>
          i === existingIdx
            ? { type: 'badge-loading' as const, label, icon }
            : seg,
        )
      } else {
        newSegs = [...segs, { type: 'badge-loading' as const, label, icon }]
      }
      return { liveTurn: { ...s.liveTurn, segments: newSegs } }
    }),

  resolveBadge: (
    label: string,
    status: 'success' | 'error' | 'cancelled',
    icon: string,
    errorDetail?: string,
    errorHeading?: string,
    toolName?: string,
    toolInput?: Record<string, unknown>,
  ) =>
    set((s) => {
      if (!s.liveTurn) return {}
      const segs = s.liveTurn.segments
      // Find and replace the last badge-loading segment.
      const loadingIdx = segs.map((seg, i) => ({ seg, i }))
        .reverse()
        .find(({ seg }) => seg.type === 'badge-loading')?.i ?? -1
      let finalSeg: TurnSegment
      if (status === 'cancelled') {
        finalSeg = { type: 'badge-cancelled', label, icon }
      } else if (status === 'error') {
        finalSeg = {
          type: 'badge-error',
          label, icon,
          ...(errorDetail  !== undefined && { error_detail: errorDetail }),
          ...(errorHeading !== undefined && { error_heading: errorHeading }),
          ...(toolName     !== undefined && { tool_name: toolName }),
          ...(toolInput    !== undefined && { tool_input: toolInput }),
        }
      } else {
        finalSeg = { type: 'badge', label, status, icon }
      }
      const newSegs: TurnSegment[] = loadingIdx >= 0
        ? segs.map((seg, i) => (i === loadingIdx ? finalSeg : seg))
        : [...segs, finalSeg]
      return { liveTurn: { ...s.liveTurn, segments: newSegs } }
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
    set((s) => {
      if (!s.liveTurn) return { liveTurn: null }
      const liveText = s.liveTurn.segments
        .filter((seg): seg is { type: 'text'; text: string } => seg.type === 'text')
        .map((seg) => seg.text)
        .join('')
      // Defensive dedup (matches C's Bug 1 fix): if the most recent assistant
      // turn already has the same non-trivial plain text, discard this liveTurn
      // rather than committing a duplicate. This handles the reconnect-replay
      // scenario where loadHistory already committed the turn to turns[] while
      // liveTurn was still streaming.
      const lastTurn = s.turns[s.turns.length - 1]
      const lastText = lastTurn?.role === 'assistant'
        ? lastTurn.segments
            .filter((seg): seg is { type: 'text'; text: string } => seg.type === 'text')
            .map((seg) => seg.text)
            .join('')
        : ''
      if (
        liveText.trim().length > 2 &&
        lastTurn?.role === 'assistant' &&
        lastText.trim() === liveText.trim()
      ) {
        // Text is a reconnect-replay duplicate — discard.  But if liveTurn
        // carries widget(s) that the already-committed turn doesn't have yet,
        // rescue them by merging into that turn so the card isn't lost.
        if (s.liveTurn.widgets.length > 0) {
          const existing = new Set(
            lastTurn.widgets.map((w) => w.widget?.widget_id),
          )
          const novel = s.liveTurn.widgets.filter(
            (w) => !existing.has(w.widget?.widget_id),
          )
          if (novel.length > 0) {
            const turns = [...s.turns]
            const lastIdx = turns.length - 1
            turns[lastIdx] = {
              ...turns[lastIdx],
              widgets: [...turns[lastIdx].widgets, ...novel],
            }
            return { turns, liveTurn: null }
          }
        }
        return { liveTurn: null }
      }
      return {
        turns: [...s.turns, { ...s.liveTurn, status: 'complete' as const }],
        liveTurn: null,
      }
    }),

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

  addLiveWidget: (record: WidgetRecord) =>
    set((s) => {
      if (s.liveTurn) {
        // Widget arrived while Iris is streaming text — attach to live turn
        // so they commit together as one bubble (matches C's merge logic).
        return {
          liveTurn: { ...s.liveTurn, widgets: [...s.liveTurn.widgets, record] },
        }
      }
      // No live turn — create a widget-only completed stub turn.
      const stub: TurnRecord = {
        id: `widget-stub-${record.widget.widget_id}`,
        role: 'assistant',
        speakerName: s.speakerName,
        characterId: s.speakerId || 'iris',
        segments: [],
        widgets: [record],
        status: 'complete',
        createdAt: new Date().toISOString(),
      }
      return { turns: [...s.turns, stub] }
    }),

  setWidgetResult: (widgetId: string, result: Record<string, unknown>) =>
    set((s) => {
      // Search committed turns first.
      let found = false
      const turns = s.turns.map((turn) => {
        const idx = turn.widgets.findIndex(
          (w) => w.widget?.widget_id === widgetId,
        )
        if (idx === -1) return turn
        found = true
        const updated = turn.widgets.map((w, i) =>
          i === idx
            ? { ...w, status: 'complete' as const, result }
            : w,
        )
        return { ...turn, widgets: updated }
      })
      if (found) return { turns }
      // Fall back to liveTurn: widget_result may arrive while the turn is still
      // streaming (before 'done' fires and commitLiveTurn moves it to turns[]).
      if (s.liveTurn) {
        const idx = s.liveTurn.widgets.findIndex(
          (w) => w.widget?.widget_id === widgetId,
        )
        if (idx >= 0) {
          const updated = s.liveTurn.widgets.map((w, i) =>
            i === idx ? { ...w, status: 'complete' as const, result } : w,
          )
          return { turns, liveTurn: { ...s.liveTurn, widgets: updated } }
        }
      }
      return { turns }
    }),

  abandonWidgets: (widgetIds: string[]) =>
    set((s) => {
      const idSet = new Set(widgetIds)
      const turns = s.turns.map((turn) => {
        const anyMatch = turn.widgets.some((w) => idSet.has(w.widget?.widget_id ?? ''))
        if (!anyMatch) return turn
        const updated = turn.widgets.map((w) =>
          idSet.has(w.widget?.widget_id ?? '')
            ? { ...w, status: 'abandoned' as const }
            : w,
        )
        return { ...turn, widgets: updated }
      })
      return { turns }
    }),

  injectWidgetIntoTurn: (messageId: string, widget: Widget) =>
    set((s) => {
      const turns = s.turns.map((turn) => {
        if (turn.id !== messageId) return turn
        // Skip turns that already carry widget data (old path, pre-cfd46e3).
        if (turn.widgets.length > 0) return turn
        const record: WidgetRecord = {
          session_id: widget.widget_id,
          widget,
          status: 'in_progress',
        }
        return { ...turn, widgets: [record] }
      })
      return { turns }
    }),
}))
