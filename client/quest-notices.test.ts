// @vitest-environment jsdom
// Regression: the "Quest complete: Karl der Bäcker" badge moved below Iris's
// wrap-up when that message arrived, because notices were appended after the
// whole turn list (askiris.site, iPhone, 2026-12-16). Notices are now anchored
// to the turn that was last when they fired.
import { describe, it, expect, beforeEach } from 'vitest'
import { useConversationStore } from './store/conversation'
import {
  interleaveQuestNotices,
  loadQuestNotices,
  saveQuestNotices,
  type QuestNotice,
} from './quest-notices'

type T = { id: string; text: string }
const order = (turns: T[], notices: QuestNotice[]) =>
  interleaveQuestNotices(turns, notices).map((e) =>
    e.kind === 'turn' ? e.turn.id : `notice:${e.notice.text}`,
  )

const karlNotice: QuestNotice = {
  key: 'quest-completed-1',
  noticeType: 'completed',
  text: 'Karl der Bäcker',
  afterTurnId: 'karl-last',
}

describe('quest notice placement', () => {
  const beforeWrapUp: T[] = [
    { id: 'u1', text: 'Ein Brot, bitte' },
    { id: 'karl-last', text: "Jaja, hab ick schon. Mach's jut — tschüss!" },
  ]
  const afterWrapUp: T[] = [
    ...beforeWrapUp,
    { id: 'iris-wrap', text: 'Na, Karl war wie immer ein bisschen grummelig!' },
  ]

  it('stays after the quest-end turn when a later turn arrives', () => {
    expect(order(beforeWrapUp, [karlNotice])).toEqual(['u1', 'karl-last', 'notice:Karl der Bäcker'])
    expect(order(afterWrapUp, [karlNotice])).toEqual([
      'u1',
      'karl-last',
      'notice:Karl der Bäcker',
      'iris-wrap',
    ])
  })

  it('reload (restored from storage) shows the same order as live', () => {
    const restored = { ...karlNotice, restored: true }
    expect(order(afterWrapUp, [restored])).toEqual(order(afterWrapUp, [karlNotice]))
  })

  it('hides a restored notice whose turn is not in this chat', () => {
    expect(order([{ id: 'other', text: 'x' }], [{ ...karlNotice, restored: true }])).toEqual(['other'])
  })

  it('keeps a live notice with a missing anchor at the end rather than losing it', () => {
    expect(order([{ id: 'other', text: 'x' }], [karlNotice])).toEqual(['other', 'notice:Karl der Bäcker'])
  })

  it('places notices of a hidden (empty) anchor turn', () => {
    const turns: T[] = [{ id: 'a', text: 'hi' }, { id: 'karl-last', text: '' }, { id: 'b', text: 'yo' }]
    const out = interleaveQuestNotices(turns, [karlNotice], (t) => t.text !== '').map((e) =>
      e.kind === 'turn' ? e.turn.id : 'notice',
    )
    expect(out).toEqual(['a', 'notice', 'b'])
  })
})

describe('quest notice anchor follows the live event sequence', () => {
  beforeEach(() => {
    useConversationStore.getState().loadHistory([])
    localStorage.clear()
  })

  const turnText = (id: string) =>
    useConversationStore.getState().turns.find((t) => t.id === id)

  it('anchors to Karl’s D1 id, so live and reload agree', () => {
    const s = useConversationStore.getState()
    // Karl's bubble streams with a client-side id, then character_state
    // (Karl -> Iris) commits it and bubble_message_id gives it the D1 id.
    s.commitTurn({
      id: 'tmp-karl',
      role: 'assistant',
      speakerName: 'Karl',
      characterId: 'karl',
      segments: [{ type: 'text', text: "Jaja, hab ick schon. Mach's jut — tschüss!" }],
      widgets: [],
      status: 'complete',
      createdAt: new Date().toISOString(),
    })
    s.setLiveTurnId('d1-karl')
    expect(turnText('d1-karl')).toBeTruthy()

    // quest_completion arrives: anchor is the last turn's id at that moment.
    const turns = useConversationStore.getState().turns
    const notice: QuestNotice = {
      key: 'q1',
      noticeType: 'completed',
      text: 'Karl der Bäcker',
      afterTurnId: turns[turns.length - 1].id,
    }
    expect(notice.afterTurnId).toBe('d1-karl')
    saveQuestNotices('user-1', [notice])

    // Iris's wrap-up commits after it.
    useConversationStore.getState().commitTurn({
      id: 'd1-iris',
      role: 'assistant',
      speakerName: 'Iris',
      characterId: 'iris',
      segments: [{ type: 'text', text: 'Na, Karl war wie immer ein bisschen grummelig!' }],
      widgets: [],
      status: 'complete',
      createdAt: new Date().toISOString(),
    })
    const live = interleaveQuestNotices(useConversationStore.getState().turns, [notice]).map((e) =>
      e.kind === 'turn' ? e.turn.id : 'notice',
    )
    expect(live).toEqual(['d1-karl', 'notice', 'd1-iris'])

    // Reload: history carries the D1 ids; the stored notice lands in place.
    const restored = loadQuestNotices('user-1')
    expect(restored).toHaveLength(1)
    const reloaded = interleaveQuestNotices(
      [{ id: 'd1-karl' }, { id: 'd1-iris' }],
      restored,
    ).map((e) => (e.kind === 'turn' ? e.turn.id : 'notice'))
    expect(reloaded).toEqual(live)
  })
})
