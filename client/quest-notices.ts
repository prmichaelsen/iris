// Quest notices ("Quest complete: Karl der Bäcker") are anchored to the
// turn that was last in the transcript when the notice fired, so a later
// turn (Iris's wrap-up) lands below the notice instead of above it.
//
// Anchors use turn ids. The quest-end turn carries its D1 message id by the
// time quest_completion arrives (the DO sends bubble_message_id for the
// outgoing speaker before it sends quest_completion), and history uses the
// same id on reload, so live and reload resolve to the same position.
// Notices are kept in localStorage per user so they survive a reload.

export type QuestNotice = {
  key: string
  /**
   * 'call-ended': iris-live-webrtc "Call ended" notice (Q5), same style
   * and anchoring as a quest notice; its numbers are fetched by callId.
   */
  noticeType: 'completed' | 'failed' | 'call-ended'
  text: string
  /** live_calls id, for noticeType 'call-ended'. */
  callId?: string
  /**
   * Fallback anchor: a D1 message id that history uses on reload, for
   * notices whose afterTurnId was a client-only id (a live user turn).
   */
  afterMessageId?: string | null
  /** Id of the last turn in the transcript when the notice fired; null = none. */
  afterTurnId: string | null
  /** True when read back from storage rather than fired in this page session. */
  restored?: boolean
}

const STORAGE_PREFIX = 'iris-quest-notices-v2:'
const MAX_STORED = 50

export function questNoticeStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`
}

export function loadQuestNotices(userId: string): QuestNotice[] {
  try {
    const raw = localStorage.getItem(questNoticeStorageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as QuestNotice[]
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((n) => n && typeof n.key === 'string' && typeof n.text === 'string')
      .map((n) => ({ ...n, restored: true }))
  } catch {
    return []
  }
}

export function saveQuestNotices(userId: string, notices: QuestNotice[]): void {
  try {
    const trimmed = notices.slice(-MAX_STORED).map(({ restored: _r, ...n }) => n)
    localStorage.setItem(questNoticeStorageKey(userId), JSON.stringify(trimmed))
  } catch {
    // Storage full or blocked (private mode): the notice still shows live.
  }
}

/**
 * Interleave quest notices with turns. Each notice goes directly after the
 * turn it is anchored to. A notice whose anchor is not in `turns`:
 * - fired in this page session: goes at the end (never lose a live badge);
 * - restored from storage: hidden (it belongs to a cleared or other chat).
 * A null anchor (fired before any turn) goes first, live only.
 *
 * `isVisible` decides whether a turn renders; a hidden anchor turn still
 * places its notices.
 */
export function interleaveQuestNotices<T extends { id: string }>(
  turns: T[],
  notices: QuestNotice[],
  isVisible: (turn: T) => boolean = () => true,
): Array<{ kind: 'turn'; turn: T } | { kind: 'notice'; notice: QuestNotice }> {
  const ids = new Set(turns.map((t) => t.id))
  const byAnchor = new Map<string, QuestNotice[]>()
  const leading: QuestNotice[] = []
  const trailing: QuestNotice[] = []
  for (const n of notices) {
    const anchor = n.afterTurnId !== null && ids.has(n.afterTurnId)
      ? n.afterTurnId
      : n.afterMessageId && ids.has(n.afterMessageId) ? n.afterMessageId : null
    if (anchor !== null) {
      const list = byAnchor.get(anchor) ?? []
      list.push(n)
      byAnchor.set(anchor, list)
    } else if (n.afterTurnId === null && !n.afterMessageId) {
      if (!n.restored) leading.push(n)
    } else if (!n.restored) {
      trailing.push(n)
    }
  }

  const out: Array<{ kind: 'turn'; turn: T } | { kind: 'notice'; notice: QuestNotice }> = []
  for (const n of leading) out.push({ kind: 'notice', notice: n })
  for (const t of turns) {
    if (isVisible(t)) out.push({ kind: 'turn', turn: t })
    const anchored = byAnchor.get(t.id)
    if (anchored) {
      for (const n of anchored) out.push({ kind: 'notice', notice: n })
      byAnchor.delete(t.id) // duplicate turn ids: place notices once
    }
  }
  for (const n of trailing) out.push({ kind: 'notice', notice: n })
  return out
}
