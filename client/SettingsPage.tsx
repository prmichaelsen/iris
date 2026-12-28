/**
 * SettingsPage — full-screen settings overlay for iris T1.
 *
 * Today: one tab ("Iris") with the TEXT-ONLY MODE switch (every user) and
 * the SPEAKING SPEED section with its Play sample voice preview
 * (iris-speaking-speed weblab T1 only). Each section or control can be gated
 * by its own weblab key with <SettingsGate feature="...">.
 * The pill-tab strip is built but hidden when only one tab is active;
 * future tabs: Account, Language.
 *
 * Speed persists per user in D1 via POST /api/settings and is forwarded
 * to the live Durable Object via the onSpeedChange callback (WS message).
 * Text-only mode is owned by IrisAppV2 (it drives the footer and the mic
 * gate); this page only renders the switch and reports changes.
 */

import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { FullScreenTopBar } from './FullScreenTopBar'
import { PlayButton } from './PlayButton'
import { SettingsGate } from './SettingsGate'
import { SPEAKING_SPEED_FEATURE, type FeatureBundle } from './barge-in'
import { DeleteAccountSheet } from './DeleteAccountSheet'

// ---- Speed options ----

const SPEED_OPTIONS = [
  { value: 0.7, label: '0.7×' },
  { value: 0.8, label: '0.8×' },
  { value: 0.9, label: '0.9×' },
  { value: 1.0, label: '1×' },
  { value: 1.1, label: '1.1×' },
  { value: 1.2, label: '1.2×' },
]

// ---- Tabs (Account and Language are future candidates) ----

const TABS = [{ id: 'iris', label: 'Iris' }]

// ---- Sample text ----

const SAMPLE_TEXT = 'Hallo! Wie war dein Tag?'

// ---- Component ----

export interface SettingsPageProps {
  onClose: () => void
  /**
   * Called with the new speed after the user changes it.
   * Caller (IrisAppV2) should forward to the live DO via WS.
   */
  onSpeedChange?: (speed: number) => void
  /** Weblab bundle from /api/auth/me; gates sections that name a feature. */
  features?: FeatureBundle
  /** Current text-only mode; null while it is still loading. */
  textOnlyMode?: boolean | null
  /** Called when the learner flips the text-only switch. */
  onTextOnlyChange?: (on: boolean) => void
}

export default function SettingsPage({
  onClose, onSpeedChange, features, textOnlyMode = null, onTextOnlyChange,
}: SettingsPageProps) {
  const [speed, setSpeed] = useState(1.0)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [sampleLoading, setSampleLoading] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // Load persisted speed on mount.
  useEffect(() => {
    fetch('/api/settings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tts_speed?: number } | null) => {
        if (d && typeof d.tts_speed === 'number') setSpeed(d.tts_speed)
      })
      .catch(() => { /* silent */ })
  }, [])

  // Stop audio when overlay unmounts.
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
    }
  }, [])

  const handleSpeedSelect = async (value: number) => {
    // Stop any in-progress sample.
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current = null
      setPlaying(false)
    }
    setSpeed(value)
    // Persist to D1.
    try {
      await fetch('/api/settings', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tts_speed: value }),
      })
    } catch { /* silent */ }
    // Forward to live DO via WS.
    onSpeedChange?.(value)
  }

  const handlePlayClick = async () => {
    // Cancel if already playing or loading.
    if (playing || sampleLoading) {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
      setPlaying(false)
      setSampleLoading(false)
      return
    }
    setSampleLoading(true)
    try {
      // POST /api/tts (moved from GET — CSRF protection via Origin check on POST).
      // no-store: bypass browser cache so every preview fetch hits ElevenLabs
      // fresh — different speeds must never return a previously cached audio blob.
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ word: SAMPLE_TEXT, speed }),
      })
      if (!res.ok) { setSampleLoading(false); return }
      const blob = await res.blob()
      const blobUrl = URL.createObjectURL(blob)
      const audio = new Audio(blobUrl)
      audioRef.current = audio
      setSampleLoading(false)
      setPlaying(true)
      audio.onended = () => {
        setPlaying(false)
        audioRef.current = null
        URL.revokeObjectURL(blobUrl)
      }
      audio.onerror = () => {
        setPlaying(false)
        setSampleLoading(false)
        audioRef.current = null
        URL.revokeObjectURL(blobUrl)
      }
      await audio.play()
    } catch {
      setSampleLoading(false)
      setPlaying(false)
    }
  }

  const content = (
    <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <FullScreenTopBar title="Settings" onClose={onClose} closeLabel="Close Settings" />

      <div className="settings-body">
        {/* Pill-tab strip — rendered but invisible when only one tab.
            Future tabs: Account, Language. */}
        {TABS.length > 1 && (
          <div className="settings-tabs" role="tablist" aria-label="Settings sections">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={true}
                className="settings-tab settings-tab--active"
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Text-only mode (text input mock option C) — every user. */}
        {onTextOnlyChange && (
          <div className="settings-section">
            <div className="settings-section-label">INPUT</div>
            <div className="settings-row">
              <div className="settings-row-text">
                <p className="settings-row-label" id="settings-text-only-label">Text-only mode</p>
                <p className="settings-row-sub" id="settings-text-only-sub">Type messages instead of speaking</p>
              </div>
              <button
                type="button"
                role="switch"
                className="settings-switch"
                aria-checked={textOnlyMode === true}
                aria-labelledby="settings-text-only-label"
                aria-describedby="settings-text-only-sub"
                disabled={textOnlyMode === null}
                onClick={() => onTextOnlyChange(!(textOnlyMode === true))}
                data-testid="settings-text-only-switch"
              />
            </div>
          </div>
        )}

        {/* Iris tab content */}
        <SettingsGate feature={SPEAKING_SPEED_FEATURE} features={features}>
          <div className="settings-section">
            <div className="settings-section-label">SPEAKING SPEED</div>

            <div className="settings-speed-wrap">
              <div className="settings-speed-meta">
                <span className="settings-speed-side">slower</span>
                <span className="settings-speed-side">faster</span>
              </div>
              <div
                className="settings-speed-segments"
                role="group"
                aria-label="Speaking speed"
              >
                {SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    className={
                      'settings-speed-seg' +
                      (speed === opt.value ? ' settings-speed-seg--active' : '')
                    }
                    onClick={() => handleSpeedSelect(opt.value)}
                    aria-pressed={speed === opt.value}
                    aria-label={`${opt.label} speed`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-sample-row" data-testid="settings-voice-preview">
              <PlayButton
                playing={playing}
                loading={sampleLoading}
                onClick={handlePlayClick}
                label="Play sample"
              />
              <span className="settings-sample-text">{SAMPLE_TEXT}</span>
            </div>
          </div>
        </SettingsGate>

        <div className="settings-section">
          <div className="settings-section-label">ACCOUNT</div>
          <div className="settings-row">
            <div className="settings-row-text">
              <p className="settings-row-label">Your account</p>
              <p className="settings-row-sub">Permanently delete it and your data</p>
            </div>
            <button type="button" className="btn btn-sm btn-ghost settings-delete-account" onClick={() => setDeleteOpen(true)}>
              Delete account
            </button>
          </div>
        </div>
      </div>
      {deleteOpen && <DeleteAccountSheet onClose={() => setDeleteOpen(false)} />}
    </div>
  )

  return createPortal(content, document.body)
}
