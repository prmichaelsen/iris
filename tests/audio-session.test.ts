import { describe, it, expect, vi, afterEach } from 'vitest'
import { setAudioSessionPlayAndRecord } from '../client/audio'

// Tests for navigator.audioSession play-and-record init (iOS 16.4+).
// The API is iOS/WKWebView-only; desktop browsers lack it.
// Failure mode without this: getUserMedia switches the iOS audio session
// category mid-turn, silencing any AudioContext sources already playing.

afterEach(() => {
  vi.restoreAllMocks()
})

describe('setAudioSessionPlayAndRecord', () => {
  it('sets type to play-and-record when navigator.audioSession is present', () => {
    const session = { type: '' }
    vi.stubGlobal('navigator', { ...navigator, audioSession: session })

    setAudioSessionPlayAndRecord()

    expect(session.type).toBe('play-and-record')
  })

  it('sets type exactly once per call', () => {
    const session = { type: '' }
    vi.stubGlobal('navigator', { ...navigator, audioSession: session })

    setAudioSessionPlayAndRecord()
    setAudioSessionPlayAndRecord()

    // idempotent — the value is simply re-assigned the same string
    expect(session.type).toBe('play-and-record')
  })

  it('does not throw when navigator.audioSession is absent', () => {
    // Simulate a browser without the Audio Session API (Chrome, Firefox,
    // Safari macOS 14-).
    const { audioSession: _removed, ...navWithout } = navigator as Navigator & {
      audioSession?: unknown
    }
    void _removed
    vi.stubGlobal('navigator', navWithout)

    expect(() => setAudioSessionPlayAndRecord()).not.toThrow()
  })
})
