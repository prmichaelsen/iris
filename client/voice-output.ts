/**
 * voice-output — the one switch for "mute sound" on a live call: it silences
 * Iris on this device while her audio and transcript keep running.
 *
 * Web Audio playback goes through one gain node per context; voice clips in
 * audio elements are created with voiceElement() so they follow the switch.
 * (The WebRTC call's own elements are handled in live-webrtc.ts.)
 */
let muted = false
const gains = new WeakMap<BaseAudioContext, GainNode>()
const liveGains = new Set<GainNode>()
const elements = new Set<HTMLAudioElement>()

/** Where Web Audio sources playing Iris's voice connect. */
export function voiceOutput(c: AudioContext): AudioNode {
  let gain = gains.get(c)
  if (!gain) {
    if (typeof c.createGain !== 'function') return c.destination
    gain = c.createGain()
    gain.gain.value = muted ? 0 : 1
    gain.connect(c.destination)
    gains.set(c, gain)
    liveGains.add(gain)
  }
  return gain
}

/** `new Audio(src)` for a clip of Iris's voice. */
export function voiceElement(src: string): HTMLAudioElement {
  const el = new Audio(src)
  el.muted = muted
  elements.add(el)
  el.addEventListener('ended', () => elements.delete(el), { once: true })
  return el
}

export function isVoiceMuted(): boolean {
  return muted
}

export function setVoiceMuted(next: boolean): void {
  muted = next
  liveGains.forEach((g) => { g.gain.value = next ? 0 : 1 })
  elements.forEach((el) => { el.muted = next })
}
