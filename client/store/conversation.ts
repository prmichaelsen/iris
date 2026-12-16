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
import type { Widget, LessonCardContentBlock } from '../../shared/types/widgets'
import { applyCut, cutPieces } from '../../shared/live-cutoff'

/**
 * Keep only the spoken part of a turn's text segments (iris-live-webrtc
 * unit 1). Badges and other segments stay. When the spoken text does not
 * line up with the segments, it replaces them as one text segment.
 */
export function cutSegments(segments: TurnSegment[], spoken: string): TurnSegment[] {
  const pieces = segments
    .filter((seg): seg is { type: 'text'; text: string } => seg.type === 'text')
    .map((seg) => seg.text)
  const cut = cutPieces(pieces, spoken)
  if (!cut) {
    const rest = segments.filter((seg) => seg.type !== 'text')
    return spoken.trim() ? [{ type: 'text', text: spoken.trim() }, ...rest] : rest
  }
  const kept = applyCut(pieces, cut)
  let p = 0
  const out: TurnSegment[] = []
  for (const seg of segments) {
    if (seg.type !== 'text') { out.push(seg); continue }
    const text = kept[p++]
    if (text.trim()) out.push({ type: 'text', text })
  }
  return out
}

// ---- Store type ----

export interface ConversationStore {
  // Render state
  turns: TurnRecord[]
  liveTurn: TurnRecord | null

  // Widgets deferred while Iris is streaming text. These are appended as
  // separate widget-only turns in commitLiveTurn, matching C's pattern
  // where a widget that arrives during text streaming is deferred and
  // committed after the text turn rather than nested inside it.
  pendingWidgets: WidgetRecord[]

  // Increments each time injectWidgetIntoTurn modifies the turns array.
  // IrisAppV2 watches this to scroll-to-bottom after widget_sessions injection.
  widgetInjectedCount: number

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

  /** Push a lesson-card segment onto the live turn.
   *  Called when the server broadcasts a lesson-card message during a turn.
   *  Auto-creates liveTurn if not yet started.
   */
  appendLessonCard: (card: LessonCardContentBlock) => void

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
   * iris-live-webrtc unit 1: the learner cut Iris off. Keep only the
   * spoken part of the turn with this D1 id (called on 'live_reply_cut').
   * `empty` = nothing was spoken: drop the text, and the turn if nothing
   * else (badge, widget) is left.
   */
  cutTurnText: (id: string, corrected: string, empty: boolean) => void

  /**
   * iris-live-webrtc unit 1: ElevenLabs threw this reply away unheard.
   * Remove its bubble (D1 id) and, when given, the last user bubble with
   * this text (a fragment ElevenLabs merged into the next utterance).
   */
  dropLiveTurn: (id: string, userText: string | null) => void

  /**
   * Add a widget to the conversation.
   *
   * Mirrors C's widget message handler (IrisAppV1.tsx ~line 879):
   * - If Iris is streaming text (liveTurn has text segments) → defer the
   *   widget in pendingWidgets. commitLiveTurn will append it as a separate
   *   widget-only turn AFTER the text turn. This prevents card-within-card
   *   nesting when a turn has both text and a widget.
   * - If liveTurn exists but has no text yet → attach to liveTurn (widget
   *   arrived before text; at done the text may be merged into this stub,
   *   same as C's merge logic for the pre-text case).
   * - If no liveTurn → create a completed widget-only stub turn immediately.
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
   * Inject a widget into the conversation for the resume path.
   *
   * Server sends widget_sessions with message_id of the assistant turn that
   * owns the exercise. This function inserts the widget WITHOUT merging it
   * into a text-bearing turn (which would create card-within-card nesting):
   * - If the turn with messageId has text segments → upsert a widget-only
   *   stub turn immediately after it (the C pattern).
   * - If the turn has no text → it is already a widget-only stub; inject
   *   the widget directly (original pre-cfd46e3 path, skip if already has widgets).
   *
   * Increments widgetInjectedCount when the turns array is modified so
   * IrisAppV2 can scroll-to-bottom after injection settles.
   */
  injectWidgetIntoTurn: (messageId: string, widget: Widget) => void
}

// ---- Store ----

export const useConversationStore = create<ConversationStore>((set, get) => ({
  turns: [],
  liveTurn: null,
  pendingWidgets: [],
  widgetInjectedCount: 0,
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

  appendLessonCard: (card: LessonCardContentBlock) =>
    set((s) => {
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
      const newSegs: TurnSegment[] = [
        ...live.segments,
        {
          type: 'lesson-card' as const,
          topic_slug: card.topic_slug,
          title_en: card.title_en,
          explanation_en: card.explanation_en,
          examples: card.examples,
        },
      ]
      return { liveTurn: { ...live, segments: newSegs } }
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
    set((s) => {
      // Dedup: skip if the last turn already has the same role and identical
      // non-trivial text.  This handles two scenarios:
      //   1. `transcript` fires AFTER `loadHistory` already placed the user
      //      turn into turns[] via a reconnect (causing a double user bubble).
      //   2. The user briefly sends the same phrase twice during a reconnect
      //      window (UI shows connecting… but button is not disabled).
      const last = s.turns[s.turns.length - 1]
      if (last && last.role === turn.role) {
        const getText = (t: TurnRecord): string =>
          t.segments
            .filter(
              (seg): seg is { type: 'text'; text: string } =>
                seg.type === 'text',
            )
            .map((seg) => seg.text)
            .join('')
        const lastText = getText(last).trim()
        const newText = getText(turn).trim()
        if (newText.length > 2 && lastText === newText) {
          // Same non-trivial text from same role — discard to prevent bubble dupe.
          return { liveTurn: null }
        }
      }
      return { turns: [...s.turns, turn], liveTurn: null }
    }),

  // loadHistory replaces the entire turns array on WS reconnect.
  // It MUST also clear liveTurn: without this, any partial text streaming
  // before the reconnect persists in liveTurn and new streaming content
  // appends to it, merging two separate replies into one bubble (reply-shatter).
  loadHistory: (turns: TurnRecord[]) => set({ turns, liveTurn: null }),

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
        // Also rescue pendingWidgets: a character-scene widget arrives while
        // text is streaming and goes to pendingWidgets (not liveTurn.widgets)
        // so we must check both sources here.
        if (s.liveTurn.widgets.length > 0 || s.pendingWidgets.length > 0) {
          const existing = new Set(
            lastTurn.widgets.map((w) => w.widget?.widget_id),
          )
          const novelLive = s.liveTurn.widgets.filter(
            (w) => !existing.has(w.widget?.widget_id),
          )
          const novelPending = s.pendingWidgets.filter(
            (w) => !existing.has(w.widget?.widget_id),
          )
          const novel = [...novelLive, ...novelPending]
          if (novel.length > 0) {
            const turns = [...s.turns]
            const lastIdx = turns.length - 1
            turns[lastIdx] = {
              ...turns[lastIdx],
              widgets: [...turns[lastIdx].widgets, ...novel],
            }
            return { turns, liveTurn: null, pendingWidgets: [] }
          }
        }
        return { liveTurn: null, pendingWidgets: [] }
      }
      // Commit the text turn, then append any deferred widget-only turns.
      // This mirrors C's done handler: deferred widgets are appended as
      // separate widget-only turns AFTER the text turn so the exercise
      // is never nested inside a text bubble (the CSS guard
      // :not(:has(.text)) flattens widget-only turns to full width).
      let newTurns: TurnRecord[] = [
        ...s.turns,
        { ...s.liveTurn, status: 'complete' as const },
      ]
      for (const dw of s.pendingWidgets) {
        newTurns = [
          ...newTurns,
          {
            id: `widget-stub-${dw.widget.widget_id}`,
            role: 'assistant' as const,
            speakerName: s.speakerName,
            characterId: s.speakerId || 'iris',
            segments: [],
            widgets: [dw],
            status: 'complete' as const,
            createdAt: new Date().toISOString(),
          },
        ]
      }
      return { turns: newTurns, liveTurn: null, pendingWidgets: [] }
    }),

  cutTurnText: (id: string, corrected: string, empty: boolean) =>
    set((s) => {
      const cutTurn = (t: TurnRecord): TurnRecord | null => {
        const segments = cutSegments(t.segments, empty ? '' : corrected)
        const hasText = segments.some((seg) => seg.type === 'text' && seg.text.trim())
        const hasOther = segments.some((seg) => seg.type !== 'text') || t.widgets.length > 0
        if (!hasText && !hasOther) return null
        return { ...t, segments, cutOff: true }
      }
      if (s.liveTurn && s.liveTurn.id === id) {
        return { liveTurn: cutTurn(s.liveTurn) }
      }
      const idx = s.turns.findIndex((t) => t.id === id)
      if (idx < 0) return {}
      const turns = [...s.turns]
      const next = cutTurn(turns[idx])
      if (next) turns[idx] = next
      else turns.splice(idx, 1)
      return { turns }
    }),

  dropLiveTurn: (id: string, userText: string | null) =>
    set((s) => {
      const liveTurn = s.liveTurn && s.liveTurn.id === id ? null : s.liveTurn
      const turns = s.turns.filter((t) => t.id !== id)
      if (userText) {
        for (let i = turns.length - 1; i >= 0; i--) {
          const t = turns[i]
          if (t.role !== 'user') continue
          const text = t.segments.map((seg) => (seg.type === 'text' ? seg.text : '')).join('')
          if (text.trim() === userText.trim()) { turns.splice(i, 1); break }
        }
      }
      return { turns, liveTurn }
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
        const hasText = s.liveTurn.segments.some(
          (seg): seg is { type: 'text'; text: string } =>
            seg.type === 'text' && seg.text.trim() !== '',
        )
        if (hasText) {
          // Widget arrived while Iris is streaming text — defer it.
          // commitLiveTurn will append it as a separate widget-only turn
          // after the text, matching C's pendingWidgets pattern. This
          // prevents card-within-card: the text turn gets a bubble, the
          // widget turn is flattened by the :not(:has(.text)) CSS guard.
          return { pendingWidgets: [...s.pendingWidgets, record] }
        }
        // liveTurn exists but has no text yet — attach to liveTurn.
        // Widget arrived before text started streaming; at done, C would
        // merge text into this stub (the existing merge path in commitLiveTurn).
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
      const textTurnIdx = s.turns.findIndex((t) => t.id === messageId)
      if (textTurnIdx === -1) return {}

      const textTurn = s.turns[textTurnIdx]
      const hasText = textTurn.segments.some(
        (seg): seg is { type: 'text'; text: string } =>
          seg.type === 'text' && seg.text.trim() !== '',
      )

      if (hasText) {
        // The turn carries text — do NOT inject the widget into it.
        // Instead, upsert a widget-only stub immediately after the text turn.
        // This matches the C pattern: exercise turns are never nested inside
        // text bubbles (the :not(:has(.text)) CSS guard flattens widget-only turns).
        const stubId = `widget-stub-${widget.widget_id}`
        const existingStubIdx = s.turns.findIndex((t) => t.id === stubId)
        if (existingStubIdx !== -1) {
          // Stub already exists — no changes needed.
          return {}
        }
        const record: WidgetRecord = {
          session_id: widget.widget_id,
          widget,
          status: 'in_progress',
        }
        const stub: TurnRecord = {
          id: stubId,
          role: 'assistant',
          speakerName: textTurn.speakerName,
          characterId: textTurn.characterId,
          segments: [],
          widgets: [record],
          status: 'complete',
          createdAt: textTurn.createdAt,
        }
        // Insert stub right after the text turn.
        const turns = [
          ...s.turns.slice(0, textTurnIdx + 1),
          stub,
          ...s.turns.slice(textTurnIdx + 1),
        ]
        return { turns, widgetInjectedCount: s.widgetInjectedCount + 1 }
      }

      // Turn has no text (already a widget-only stub) — inject as before.
      // Skip turns that already carry widget data (old path, pre-cfd46e3).
      if (textTurn.widgets.length > 0) return {}

      const record: WidgetRecord = {
        session_id: widget.widget_id,
        widget,
        status: 'in_progress',
      }
      const turns = s.turns.map((turn) =>
        turn.id === messageId ? { ...turn, widgets: [record] } : turn,
      )
      return { turns, widgetInjectedCount: s.widgetInjectedCount + 1 }
    }),
}))
