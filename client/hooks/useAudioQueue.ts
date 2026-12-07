/**
 * useAudioQueue — wraps StreamingPlayer and fires state machine events.
 *
 * Wire (§4 Phase 2 of iris-chat-architecture):
 *   push(chunk, name) → schedules audio; on first chunk, fires onPlayStart(name)
 *   markEOS()         → signals end-of-stream; onPlayEnd fires when done
 *
 * Usage in IrisAppV2:
 *   const queue = useAudioQueue({
 *     onPlayStart: (name) => store.send({ type: 'tts_play_start', speakerName: name }),
 *     onPlayEnd:   ()     => store.send({ type: 'tts_drained' }),
 *   })
 *   // from ws 'tts_chunk' message: queue.push(arrayBuffer, activeSpeakerName)
 *   // from ws 'done' message:      queue.markEOS()
 */

import { useRef } from 'react'
import { StreamingPlayer } from '../audio'

export interface AudioQueueCallbacks {
  onPlayStart?: (speakerName: string) => void
  onPlayEnd?: () => void
}

export interface AudioQueueHandle {
  /** Push an audio chunk from a tts_chunk message. Fires onPlayStart on the first chunk. */
  push(chunk: ArrayBuffer, speakerName?: string): void
  /** Signal end-of-stream. Fires onPlayEnd once all audio is done. */
  markEOS(): void
  /** Take the accumulated blob for history display (clears rawChunks). */
  takeBlob(): Blob | null
  /** Reset for the next turn. Call after onPlayEnd fires. */
  resetForNextTurn(): void
  /** Whether audio was scheduled this turn. */
  hasStreamedAudio: boolean
}

export function useAudioQueue(callbacks: AudioQueueCallbacks): AudioQueueHandle {
  const playerRef = useRef<StreamingPlayer>(new StreamingPlayer())
  const callbacksRef = useRef(callbacks)
  callbacksRef.current = callbacks

  const handle = useRef<AudioQueueHandle>({
    push(chunk: ArrayBuffer, speakerName = 'Iris') {
      const player = playerRef.current
      player.pushAsync(chunk).then((isFirst) => {
        if (isFirst) {
          callbacksRef.current.onPlayStart?.(speakerName)
        }
      }).catch(() => {/* playback stopped or context suspended */})
    },

    markEOS() {
      const player = playerRef.current
      player.markEOS()
      player.waitForAllDone()
        .then(() => {
          callbacksRef.current.onPlayEnd?.()
        })
        .catch(() => {/* stopped by barge-in — still fire onPlayEnd */
          callbacksRef.current.onPlayEnd?.()
        })
    },

    takeBlob() {
      return playerRef.current.takeBlob()
    },

    resetForNextTurn() {
      playerRef.current.resetForNextTurn()
    },

    get hasStreamedAudio() {
      return playerRef.current.hasStreamedAudio
    },
  })

  return handle.current
}
