/**
 * useWebSocket — WS lifecycle + message dispatch for IrisAppV2.
 *
 * Opens a WebSocket to the given URL, manages reconnects, and dispatches
 * incoming messages to the provided handlers. Fires store.send(connected)
 * on open and store.send(disconnect) on close (stream-after-close: does
 * NOT abort in-flight server work on disconnect).
 *
 * Returns a ref-stable send function and binary sendBinary function.
 */

import { useCallback, useEffect, useRef } from 'react'
import { useConversationStore } from '../store/conversation'
import type { AudioQueueHandle } from './useAudioQueue'

interface ServerMsg {
  type: string
  [key: string]: unknown
}

interface UseWebSocketOpts {
  url: string
  queue: AudioQueueHandle
  /** Current active speaker name (from character_state / character_switch). */
  activeSpeakerRef: React.MutableRefObject<string>
}

export function useWebSocket({ url, queue, activeSpeakerRef }: UseWebSocketOpts) {
  const wsRef = useRef<WebSocket | null>(null)
  const store = useConversationStore()
  const storeRef = useRef(store)
  storeRef.current = store

  const connect = useCallback(() => {
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      storeRef.current.send({ type: 'connected' })
    }

    ws.onclose = () => {
      storeRef.current.send({ type: 'disconnect' })
      // Reconnect after a short back-off.
      setTimeout(connect, 2000)
    }

    ws.onerror = (e) => {
      console.error('[iris v2 ws] error', e)
      storeRef.current.send({ type: 'error', message: 'Connection error' })
    }

    ws.onmessage = async (event: MessageEvent) => {
      // Binary frames: TTS audio chunks.
      if (event.data instanceof ArrayBuffer) {
        const speakerName = activeSpeakerRef.current
        queue.push(event.data, speakerName)
        return
      }

      // String frames: JSON protocol messages.
      let msg: ServerMsg
      try {
        msg = JSON.parse(event.data as string) as ServerMsg
      } catch {
        return
      }

      const s = storeRef.current
      switch (msg.type) {
        case 'tts_chunk': {
          // Also accept base64-encoded audio if the server sends it this way.
          const b64 = msg.audio as string | undefined
          if (b64) {
            const binary = atob(b64)
            const buf = new Uint8Array(binary.length)
            for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i)
            queue.push(buf.buffer, activeSpeakerRef.current)
          }
          break
        }

        case 'tts_end':
          // Server finished sending TTS — mark end of stream so onPlayEnd fires
          // when the audio queue drains.
          queue.markEOS()
          break

        case 'done':
          // Turn finished. If no audio was sent, fire turn_done so the machine
          // leaves Thinking. If audio was streamed, markEOS (tts_end should have
          // already fired, but be defensive).
          if (!queue.hasStreamedAudio) {
            s.send({ type: 'turn_done' })
          } else {
            queue.markEOS()
          }
          break

        case 'generation_in_progress':
          // Reconnected while a stream is active — machine should stay in
          // Thinking/Speaking (do not reset to Idle).
          break

        case 'character_state':
        case 'character_switch': {
          const name = (msg.character_name ?? msg.speakerName ?? 'Iris') as string
          const id = (msg.character_id ?? msg.characterId ?? 'iris') as string
          activeSpeakerRef.current = name
          s.setSpeaker(name, id)
          if (s.machineState.status === 'Speaking') {
            s.send({ type: 'character_switch', speakerName: name })
          }
          break
        }

        case 'tool_start': {
          const activity = (msg.label as string | undefined) ?? 'Activity'
          s.send({ type: 'tool_start', activity })
          break
        }

        case 'history': {
          // Server sent historical turns on connect. Map to TurnRecord[].
          // Phase 2 uses a simplified shape.
          const turns = (msg.turns as Array<{
            role: string
            text?: string
            messageId?: string
            speakerName?: string
            characterId?: string
          }> | undefined) ?? []
          const mapped = turns.map((t) => ({
            id: t.messageId ?? Math.random().toString(36).slice(2),
            role: (t.role as 'user' | 'assistant'),
            speakerName: t.speakerName ?? (t.role === 'assistant' ? 'Iris' : 'You'),
            characterId: t.characterId ?? 'iris',
            segments: [{ type: 'text' as const, text: t.text ?? '' }],
            widgets: [],
            status: 'complete' as const,
            createdAt: new Date().toISOString(),
          }))
          s.loadHistory(mapped)
          break
        }

        case 'response_text': {
          const delta = (msg.delta as string | undefined) ?? ''
          s.appendDelta(delta)
          break
        }

        case 'widget': {
          // Server sent a widget to present to the user.
          const w = msg.widget as { type?: string; widget_id?: string } | undefined
          if (w && w.widget_id) {
            s.setActiveExercise({
              session_id: w.widget_id,
              widget_type: w.type ?? 'unknown',
              widget: msg.widget as import('../../shared/types/widgets').Widget,
            })
          }
          break
        }

        case 'widget_in_progress': {
          // Server is still building the widget — machine enters ActivityPreparing.
          s.send({ type: 'tool_start', activity: 'Activity' })
          break
        }

        case 'widget_result': {
          // Widget finished — store result on active exercise then clear it.
          const result = msg as Record<string, unknown>
          s.setActiveExercise(
            s.activeExercise
              ? { ...s.activeExercise, result }
              : null
          )
          // Brief delay so result display can render before unmounting widget.
          setTimeout(() => s.setActiveExercise(null), 3000)
          break
        }

        case 'widget_item_graded':
          // Per-item grading result — handled by widget component directly.
          break

        case 'transcript':
          // User's transcript — could be used to show user turn.
          break

        default:
          // Unknown message types are silently ignored.
          break
      }
    }
  }, [url, queue, activeSpeakerRef])

  useEffect(() => {
    connect()
    return () => {
      const ws = wsRef.current
      wsRef.current = null
      if (ws) {
        ws.onclose = null  // prevent reconnect on intentional close
        ws.close()
      }
    }
  }, [connect])

  const send = useCallback((payload: Record<string, unknown>) => {
    wsRef.current?.send(JSON.stringify(payload))
  }, [])

  const sendBinary = useCallback((data: ArrayBuffer) => {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(data)
  }, [])

  return { send, sendBinary, wsRef }
}
