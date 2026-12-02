import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso'
import { Recorder, LiveRecorder, StreamingPlayer, playBlob, unlockAudioPlayback, stopActivePlayback, type PlaybackHandle } from './audio'
import { FlashcardActive, FlashcardResult } from './FlashcardWidget'
import { FlashcardFreeformActive, FlashcardFreeformResult } from './widgets/FlashcardFreeform'
import { GenderPickActive, GenderPickResult } from './widgets/GenderPick'
import { DefinitionActive, DefinitionResult } from './widgets/Definition'
import { FillBlankActive, FillBlankResult } from './widgets/FillBlank'
import { GeneratedQuizActive, GeneratedQuizResult } from './widgets/GeneratedQuiz'
import TimerCountdown from './TimerCountdown'
import { WordHoverText } from './WordHoverText'
import type { AuthUser } from './AuthGate'
import LanguagePicker from './LanguagePicker'
import { findLanguage } from './languages'
import type {
  FlashcardMatchingWidget,
  FlashcardMatchingAnswer,
  FlashcardMatchingCardResult,
  FlashcardFreeformWidget,
  FlashcardFreeformResult as FlashcardFreeformResultType,
  GenderPickWidget,
  GenderPickAnswer,
  GenderPickCardResult,
  DefinitionWidget,
  DefinitionAnswer,
  DefinitionCardResult,
  FillBlankWidget,
  FillBlankAnswer,
  FillBlankCardResult,
  GeneratedQuizWidget,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  WidgetContentBlock,
  ContentBlock,
  Widget,
} from '../shared/types/widgets'
import { isJson } from '../shared/utils'

type Status = 'connecting' | 'reconnecting' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'

interface WidgetTurn {
  widget: Widget
  result?: any
}

type Turn = {
  role: 'user' | 'assistant'
  text: string
  audio?: Blob
  widgets?: WidgetTurn[]
}

interface AppProps {
  user: AuthUser
  signOut: () => Promise<void>
}

export default function App({ user, signOut }: AppProps) {
  const [status, setStatus] = useState<Status>('connecting')
  const [history, setHistory] = useState<Turn[]>([])
  const [partial, setPartial] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [lang, setLang] = useState<string>(user.targetLang?.code ?? 'auto')
  const [activeWidget, setActiveWidget] = useState<Widget | null>(null)
  const [playingTurnIndex, setPlayingTurnIndex] = useState<number | null>(null)
  const playbackRef = useRef<PlaybackHandle | null>(null)

  // Timer state for Karl's time pressure
  const [timerEnabled, setTimerEnabled] = useState(false)
  const [timerDuration, setTimerDuration] = useState(5000)
  const [timerActive, setTimerActive] = useState(false)
  const [strikes, setStrikes] = useState(0)
  const [maxStrikes, setMaxStrikes] = useState(3)

  const wsRef = useRef<WebSocket | null>(null)
  const recorderRef = useRef(new Recorder())
  const liveRecorderRef = useRef(new LiveRecorder())
  const playerRef = useRef(new StreamingPlayer())
  const partialRef = useRef('')

  // Live mode ("voice call"): mic stays open, server-side VAD endpoints
  // utterances. Independent of `status` — status still tracks the
  // thinking/speaking turn lifecycle.
  const [liveActive, setLiveActive] = useState(false)
  const [liveStarting, setLiveStarting] = useState(false)
  const [liveCaption, setLiveCaption] = useState('')
  // PCM chunks that arrive before the worker confirms its upstream STT
  // session is open. We buffer here rather than sending early — early
  // chunks would fall through the worker's PTT path and Scribe v1 rejects
  // raw PCM as "audio file corrupted". Drained on `live_started`. Capped
  // so a stuck handshake can't grow this unboundedly.
  const liveReadyRef = useRef(false)
  const pendingChunksRef = useRef<ArrayBuffer[]>([])
  const PENDING_CHUNK_CAP = 50 // ~5s of 100ms PCM

  // Virtualized chat list. `atBottom` gates whether streaming/new messages
  // pull the viewport down — if the user scrolled up to read older turns
  // they don't get yanked back.
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const [atBottom, setAtBottom] = useState(true)
  const atBottomRef = useRef(true)

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
    })
  }, [])

  // Drive scroll on every streamed token, not just on layout settle.
  // `totalListHeightChanged` fires AFTER the new line paints, leaving the
  // tail of the message under the fold for one frame and producing visible
  // jank during fast streams.
  //
  // The RAF defers the scroll to the next frame so Virtuoso has a chance
  // to re-measure the partial item's new height. Without it, scrollToIndex
  // computes against the previous height and lands short of the new
  // bottom — visible as the chat appearing to "drift up" each token even
  // though we're nominally pinned to the bottom.
  useEffect(() => {
    if (!partial) return
    if (!atBottomRef.current) return
    const id = requestAnimationFrame(() => {
      virtuosoRef.current?.scrollToIndex({
        index: 'LAST',
        align: 'end',
        behavior: 'auto',
      })
    })
    return () => cancelAnimationFrame(id)
  }, [partial])

  useEffect(() => {
    let active = true
    let attempts = 0
    let reconnectTimer: number | null = null

    const onMessage = async (e: MessageEvent) => {
      if (!active) return
      if (typeof e.data === 'string') {
        const msg = JSON.parse(e.data)
        if (msg.type === 'history') {
          setHistory(
            (msg.turns as { role: 'user' | 'assistant'; text: string; content_blocks?: ContentBlock[] | null }[]).map((t) => {
              const turn: Turn = { role: t.role, text: t.text }
              if (t.content_blocks) {
                const widgetBlocks = t.content_blocks.filter(
                  (b): b is WidgetContentBlock => b.type === 'widget',
                )
                if (widgetBlocks.length > 0) {
                  turn.widgets = widgetBlocks.map((wb) => ({
                    widget: wb.payload,
                    result: wb.result || undefined,
                  }))
                }
              }
              return turn
            }),
          )
          scrollToBottom()
        } else if (msg.type === 'transcript') {
          setHistory((h) => [...h, { role: 'user', text: msg.text }])
          setLiveCaption('')
          setStatus('thinking')
        } else if (msg.type === 'response_text') {
          partialRef.current += msg.delta
          setPartial(partialRef.current)
          if (status !== 'speaking') setStatus('speaking')
        } else if (msg.type === 'done') {
          const finalText = partialRef.current
          partialRef.current = ''
          setPartial('')
          const audio = playerRef.current.takeBlob()
          if (finalText) {
            setHistory((h) => [...h, { role: 'assistant', text: finalText, audio: audio ?? undefined }])
          }
          if (audio) {
            // Tell the worker to gate the live mic for the duration of
            // playback — laptop speakers feed back into the mic and Scribe
            // happily transcribes Iris's own voice as a user turn otherwise.
            const ws = wsRef.current
            try {
              ws?.send(JSON.stringify({ type: 'playback_state', playing: true }))
              setStatus('speaking')
              const handle = await playBlob(audio)
              await handle.done
            } catch {
              // iOS may reject autoplay; ▶ button still works
            } finally {
              ws?.send(JSON.stringify({ type: 'playback_state', playing: false }))
            }
          }
          setStatus('idle')
        } else if (msg.type === 'widget') {
          const w = msg.widget as Widget
          setActiveWidget(w)
          // Attach to current or create new assistant turn with the widget
          setHistory((h) => {
            const last = h[h.length - 1]
            if (last?.role === 'assistant') {
              return [...h.slice(0, -1), { ...last, widgets: [...(last.widgets || []), { widget: w }] }]
            }
            return [...h, { role: 'assistant', text: '', widgets: [{ widget: w }] }]
          })
        } else if (msg.type === 'widget_result') {
          const result = msg as any
          setActiveWidget(null)
          // Attach widget result to the most recent assistant turn
          setHistory((h) => {
            const last = h[h.length - 1]
            if (last?.role === 'assistant') {
              const widgets = last.widgets || []
              // Find the widget turn matching this result
              const updated = widgets.map((w) =>
                w.widget.widget_id === result.widget_id
                  ? { ...w, result }
                  : w,
              )
              return [...h.slice(0, -1), { ...last, widgets: updated }]
            }
            return h
          })
        } else if (msg.type === 'widget_cancel') {
          setActiveWidget(null)
        } else if (msg.type === 'timer_config') {
          setTimerEnabled(msg.enabled)
          setTimerDuration(msg.duration_ms)
        } else if (msg.type === 'timer_start') {
          setTimerActive(true)
        } else if (msg.type === 'timer_stop') {
          setTimerActive(false)
        } else if (msg.type === 'strike') {
          setStrikes(msg.strikes)
          setMaxStrikes(msg.max_strikes)
        } else if (msg.type === 'quest_failed') {
          setTimerActive(false)
          // Quest failed — show message to user
          console.log('[client] Quest failed:', msg.reason)
        } else if (msg.type === 'transcript_partial') {
          // Live-mode interim transcript. stopActivePlayback() is a no-op
          // when nothing is playing, so unconditional call doubles as
          // barge-in for the speaking case.
          setLiveCaption(msg.text)
          stopActivePlayback()
        } else if (msg.type === 'live_started') {
          // Upstream STT is ready. Drain any PCM chunks that piled up
          // during the handshake gap, then start sending directly.
          const ws = wsRef.current
          if (ws && ws.readyState === WebSocket.OPEN) {
            for (const chunk of pendingChunksRef.current) ws.send(chunk)
          }
          pendingChunksRef.current = []
          liveReadyRef.current = true
          setLiveStarting(false)
          setLiveActive(true)
        } else if (msg.type === 'live_closed') {
          liveReadyRef.current = false
          pendingChunksRef.current = []
          setLiveStarting(false)
          setLiveActive(false)
          setLiveCaption('')
        } else if (msg.type === 'error') {
          setError(msg.message)
          setStatus('idle')
        }
      } else {
        playerRef.current.push(e.data as ArrayBuffer)
      }
    }

    const connect = () => {
      if (!active) return
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${proto}//${location.host}/api/voice`)
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws
      setStatus(attempts === 0 ? 'connecting' : 'reconnecting')

      ws.onopen = () => {
        if (!active) return
        attempts = 0
        setError(null)
        setStatus('idle')
        // Mid-turn state from before the drop is gone — reset partial buffer.
        // Server will replay history via the 'history' message.
        partialRef.current = ''
        setPartial('')
      }

      ws.onmessage = onMessage

      // onerror is always followed by onclose; do reconnect logic in onclose.
      ws.onerror = () => {}

      ws.onclose = () => {
        if (!active) return
        wsRef.current = null
        // Cap exponential backoff at 30s, jitter up to 250ms
        const backoff = Math.min(1000 * 2 ** Math.min(attempts, 5), 30000)
        const delay = backoff + Math.floor(Math.random() * 250)
        attempts++
        setStatus('reconnecting')
        reconnectTimer = window.setTimeout(connect, delay)
      }
    }

    connect()

    return () => {
      active = false
      if (reconnectTimer != null) clearTimeout(reconnectTimer)
      const ws = wsRef.current
      wsRef.current = null
      // Mark closed before invoking close() so onclose handler short-circuits
      if (ws) {
        ws.onclose = null
        ws.onerror = null
        ws.close()
      }
      // Release mic if user navigates away mid-call.
      liveRecorderRef.current.stop()
    }
  }, [])

  // Drop out of live mode when the WS reconnects — the worker side is per
  // connection, so the upstream STT session is gone and the client's
  // liveActive flag is now stale.
  useEffect(() => {
    if (status === 'reconnecting' || status === 'connecting') {
      if (liveActive || liveStarting) {
        liveRecorderRef.current.stop()
        setLiveActive(false)
        setLiveStarting(false)
        setLiveCaption('')
      }
    }
  }, [status, liveActive, liveStarting])

  const startTalk = async () => {
    setError(null)
    // Must be SYNC, before any await — iOS forgets the gesture otherwise
    unlockAudioPlayback()

    // Barge-in: if Iris is speaking, stop her audio but keep the text
    if (status === 'speaking') {
      stopActivePlayback()
    }

    try {
      await recorderRef.current.start()
      setStatus('listening')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mic access denied')
    }
  }

  const stopTalk = async () => {
    if (status !== 'listening') return
    // iOS 17+ doesn't always count touchstart as activation — re-unlock here
    // (touchend / mouseup) to be safe; idempotent.
    unlockAudioPlayback()
    setStatus('thinking')
    const blob = await recorderRef.current.stop()
    if (blob.size === 0) {
      setStatus('idle')
      return
    }
    wsRef.current?.send(await blob.arrayBuffer())
  }

  const enterLive = async () => {
    if (liveActive || liveStarting) return
    setError(null)
    // Must be SYNC, before any await — iOS forgets the gesture otherwise.
    unlockAudioPlayback()
    setLiveStarting(true)
    liveReadyRef.current = false
    pendingChunksRef.current = []
    try {
      // Mic acquisition must happen inside the user gesture (iOS). The
      // worklet starts emitting PCM immediately; until the worker confirms
      // `live_started`, we hold those chunks in pendingChunksRef.
      await liveRecorderRef.current.start((chunk) => {
        const ws = wsRef.current
        if (!ws || ws.readyState !== WebSocket.OPEN) return
        if (!liveReadyRef.current) {
          const queue = pendingChunksRef.current
          queue.push(chunk)
          if (queue.length > PENDING_CHUNK_CAP) queue.shift()
          return
        }
        ws.send(chunk)
      })
      // Tell the worker to open its upstream STT session. live_started or
      // an error will follow on the WS.
      wsRef.current?.send(JSON.stringify({ type: 'live_start' }))
    } catch (err) {
      setLiveStarting(false)
      liveRecorderRef.current.stop()
      pendingChunksRef.current = []
      setError(err instanceof Error ? err.message : 'Mic access denied')
    }
  }

  const exitLive = () => {
    if (!liveActive && !liveStarting) return
    liveRecorderRef.current.stop()
    wsRef.current?.send(JSON.stringify({ type: 'live_stop' }))
    setLiveCaption('')
    liveReadyRef.current = false
    pendingChunksRef.current = []
    // live_closed from worker will flip liveActive/liveStarting; flip them
    // optimistically too so the button updates immediately.
    setLiveActive(false)
    setLiveStarting(false)
  }

  // Display items: persisted turns plus the in-flight assistant partial as a
  // synthetic last item. When `partial` arrives, item count grows by 1 once;
  // followOutput handles that. Subsequent token deltas grow the same item's
  // content — the count is stable, so we manually scroll below.
  type DisplayItem =
    | { type: 'turn'; turn: Turn; key: string }
    | { type: 'partial'; text: string }

  const displayItems = useMemo<DisplayItem[]>(() => {
    const items: DisplayItem[] = history.map((turn, i) => ({
      type: 'turn',
      turn,
      key: `t:${i}`,
    }))
    if (partial) items.push({ type: 'partial', text: partial })
    return items
  }, [history, partial])

  const reset = () => {
    setHistory([])
    partialRef.current = ''
    setPartial('')
    setTimerActive(false)
    setStrikes(0)
    wsRef.current?.send(JSON.stringify({ type: 'reset' }))
  }

  const handleTimeout = () => {
    // User failed to respond in time
    setTimerActive(false)
    wsRef.current?.send(JSON.stringify({ type: 'timeout' }))
  }

  const setLanguage = (next: string) => {
    setLang(next)
    if (next === 'auto') {
      wsRef.current?.send(JSON.stringify({ type: 'language', code: 'auto' }))
    } else {
      const meta = findLanguage(next)
      if (meta) {
        wsRef.current?.send(
          JSON.stringify({ type: 'language', code: meta.code, name: meta.name, english: meta.english }),
        )
      }
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (liveActive) return
      if (e.code === 'Space' && !e.repeat && (status === 'idle' || status === 'speaking')) {
        e.preventDefault()
        startTalk()
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (liveActive) return
      if (e.code === 'Space' && status === 'listening') {
        e.preventDefault()
        stopTalk()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [status, liveActive])

  return (
    <main className="app">
      <header>
        <h1>Iris</h1>
        <p className="subtitle">Bilingual voice chat — German & English</p>
        <div className="user-bar">
          <span className="user-email">{user.email}</span>
          <button className="signout" onClick={signOut} title="Sign out">sign out</button>
        </div>
      </header>

      {displayItems.length === 0 && status === 'idle' ? (
        <section className="transcript transcript-empty">
          <p className="hint">Hold the button (or Space) and say something. Try mixing German and English.</p>
        </section>
      ) : (
        <Virtuoso
          ref={virtuosoRef}
          className="transcript"
          data={displayItems}
          initialTopMostItemIndex={Math.max(displayItems.length - 1, 0)}
          atBottomStateChange={(b) => { atBottomRef.current = b; setAtBottom(b) }}
          atBottomThreshold={200}
          followOutput={(isAtBottom) => (isAtBottom ? 'auto' : false)}
          totalListHeightChanged={() => {
            if (atBottomRef.current) {
              virtuosoRef.current?.scrollToIndex({
                index: 'LAST',
                align: 'end',
                behavior: 'auto',
              })
            }
          }}
          computeItemKey={(_index, item) => (item.type === 'turn' ? item.key : '__partial__')}
          itemContent={(_index, item) => {
            if (item.type === 'partial') {
              return (
                <div className="turn turn-assistant">
                  <div className="role">Iris</div>
                  <div className="text">
                    {lang && lang !== 'auto'
                      ? <WordHoverText text={item.text} lang={lang} />
                      : item.text}
                  </div>
                </div>
              )
            }
            const turn = item.turn
            return (
              <div className={`turn turn-${turn.role}`}>
                <div className="role">
                  {turn.role === 'user' ? 'You' : 'Iris'}
                  {turn.audio && (
                    <button
                      className="replay"
                      onClick={async () => {
                        const turnIdx = _index
                        if (playingTurnIndex === turnIdx && playbackRef.current) {
                          if (playbackRef.current.playing) {
                            playbackRef.current.pause()
                            setPlayingTurnIndex(null)
                          } else {
                            playbackRef.current.resume()
                            setPlayingTurnIndex(turnIdx)
                          }
                          return
                        }
                        try {
                          const handle = await playBlob(turn.audio!)
                          playbackRef.current = handle
                          setPlayingTurnIndex(turnIdx)
                          handle.done.then(() => {
                            if (playbackRef.current === handle) {
                              playbackRef.current = null
                              setPlayingTurnIndex(null)
                            }
                          })
                        } catch {}
                      }}
                      title={playingTurnIndex === _index ? 'Pause' : 'Play'}
                      aria-label={playingTurnIndex === _index ? 'Pause audio' : 'Replay audio'}
                    >
                      {playingTurnIndex === _index ? '⏸' : '▶'}
                    </button>
                  )}
                </div>
                {turn.text && !isJson(turn.text) && (
                  <div className="text">
                    {turn.role === 'assistant' && lang && lang !== 'auto'
                      ? <WordHoverText text={turn.text} lang={lang} />
                      : turn.text}
                  </div>
                )}
                {turn.widgets?.map((wt) => {
                  const isActive = activeWidget?.widget_id === wt.widget.widget_id

                  if (wt.widget.type === 'flashcard-matching') {
                    return wt.result ? (
                      <FlashcardResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as FlashcardMatchingWidget}
                        cards={wt.result.cards as FlashcardMatchingCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <FlashcardActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as FlashcardMatchingWidget}
                        onSubmit={(answers) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answers,
                          }))
                        }}
                      />
                    ) : null
                  } else if (wt.widget.type === 'flashcard-freeform') {
                    return wt.result ? (
                      <FlashcardFreeformResult
                        key={wt.widget.widget_id}
                        result={wt.result as FlashcardFreeformResultType}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <FlashcardFreeformActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as FlashcardFreeformWidget}
                        onSubmit={(answer) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answer,
                          }))
                        }}
                      />
                    ) : null
                  } else if (wt.widget.type === 'gender-pick') {
                    return wt.result ? (
                      <GenderPickResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as GenderPickWidget}
                        cards={wt.result.cards as GenderPickCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <GenderPickActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as GenderPickWidget}
                        onSubmit={(answers) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answers,
                          }))
                        }}
                      />
                    ) : null
                  } else if (wt.widget.type === 'definition') {
                    return wt.result ? (
                      <DefinitionResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as DefinitionWidget}
                        cards={wt.result.cards as DefinitionCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <DefinitionActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as DefinitionWidget}
                        onSubmit={(answers) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answers,
                          }))
                        }}
                      />
                    ) : null
                  } else if (wt.widget.type === 'fill-blank') {
                    return wt.result ? (
                      <FillBlankResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as FillBlankWidget}
                        cards={wt.result.cards as FillBlankCardResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <FillBlankActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as FillBlankWidget}
                        onSubmit={(answers) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answers,
                          }))
                        }}
                      />
                    ) : null
                  } else if (wt.widget.type === 'generated-quiz') {
                    return wt.result ? (
                      <GeneratedQuizResult
                        key={wt.widget.widget_id}
                        widget={wt.widget as GeneratedQuizWidget}
                        items={wt.result.items as GeneratedQuizItemResult[]}
                        score={wt.result.score}
                        total={wt.result.total}
                        onRetake={() => {
                          wsRef.current?.send(JSON.stringify({ type: 'widget_retake', widget_id: wt.widget.widget_id }))
                        }}
                      />
                    ) : isActive ? (
                      <GeneratedQuizActive
                        key={wt.widget.widget_id}
                        widget={wt.widget as GeneratedQuizWidget}
                        onSubmit={(answers: GeneratedQuizItemAnswer[]) => {
                          wsRef.current?.send(JSON.stringify({
                            type: 'widget_response',
                            widget_id: wt.widget.widget_id,
                            answers,
                          }))
                        }}
                      />
                    ) : null
                  }
                  return null
                })}
              </div>
            )
          }}
        />
      )}

      {error && (
        <div className="error">
          {error.includes('\n\n')
            ? error.split('\n\n').map((para, i) => (
                <p key={i} style={{ margin: i === 0 ? '0' : '0.5em 0 0' }}>{para}</p>
              ))
            : error}
        </div>
      )}

      {timerEnabled && (
        <div className="timer-container">
          <TimerCountdown
            duration={timerDuration}
            active={timerActive}
            onTimeout={handleTimeout}
          />
          {strikes > 0 && (
            <div className="strike-indicator">
              Strikes: {strikes}/{maxStrikes}
            </div>
          )}
        </div>
      )}

      <div className="lang-bar">
        <span className="lang-bar-label">learning</span>
        <LanguagePicker value={lang} onChange={setLanguage} />
      </div>

      <footer>
        {liveActive ? (
          <button
            className="mic mic-live"
            onClick={exitLive}
            title="End the live call (mic stays open while on)"
          >
            end call
          </button>
        ) : (
          <button
            className={`mic mic-${status}`}
            onMouseDown={startTalk}
            onMouseUp={stopTalk}
            onMouseLeave={() => status === 'listening' && stopTalk()}
            onTouchStart={startTalk}
            onTouchEnd={stopTalk}
            disabled={status !== 'idle' && status !== 'listening' && status !== 'speaking'}
          >
            {status === 'connecting' && 'connecting…'}
            {status === 'reconnecting' && 'reconnecting…'}
            {status === 'idle' && 'hold to talk'}
            {status === 'listening' && 'listening…'}
            {status === 'thinking' && 'thinking…'}
            {status === 'speaking' && 'speaking…'}
            {status === 'error' && 'disconnected'}
          </button>
        )}
        <button
          className={`live-toggle${liveActive ? ' live-toggle-on' : ''}`}
          onClick={liveActive ? exitLive : enterLive}
          disabled={
            liveStarting ||
            status === 'connecting' ||
            status === 'reconnecting' ||
            status === 'error' ||
            (!liveActive && status !== 'idle' && status !== 'speaking')
          }
          title={liveActive ? 'Stop live call' : 'Start live call (continuous mic, server VAD)'}
        >
          {liveStarting ? 'starting…' : liveActive ? 'live ●' : 'go live'}
        </button>
        <button className="reset" onClick={reset} disabled={history.length === 0}>
          new chat
        </button>
      </footer>
    </main>
  )
}
