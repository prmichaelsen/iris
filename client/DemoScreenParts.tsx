/**
 * DemoScreenParts — shared primitives for the demo page phone screens.
 * All screens are static (no audio, no API calls).
 */
import { LiveCallControls } from './LiveCallControls'
import './PlayButton.css'

/** Three-dot more button matching app-header */
export function MoreBtn() {
  return (
    <button className="more-btn" aria-label="More" onClick={() => {}}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="10" r="1.8"/>
        <circle cx="10" cy="10" r="1.8"/>
        <circle cx="16" cy="10" r="1.8"/>
      </svg>
    </button>
  )
}

/** Static play button (no audio — demo only) */
export function PlayBtn({ label = 'Play' }: { label?: string }) {
  return (
    <button className="iris-play-btn" aria-label={label} onClick={() => {}}>
      <span className="iris-play-btn__circle">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <polygon points="5,3 19,12 5,21"/>
        </svg>
      </span>
    </button>
  )
}

/** Translate swap button (globe icon) */
export function SwapBtn({ active = false }: { active?: boolean }) {
  return (
    <button className={`translate-swap-btn${active ? ' active' : ''}`} aria-label="Translate" onClick={() => {}}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
        <path d="M21 3v5h-5"/>
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
        <path d="M8 16H3v5"/>
      </svg>
    </button>
  )
}

/** Standard app header inside a demo phone frame */
export function DemoAppHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="app-header">
      <span className="app-title">Iris</span>
      {children}
      <MoreBtn />
    </header>
  )
}

/** Standard footer with hold-to-talk mic */
export function DemoFooterIdle() {
  return (
    <footer>
      <button className="mic mic-idle" onClick={() => {}}>hold to talk</button>
      <button className="live-toggle" onClick={() => {}}>go live</button>
    </footer>
  )
}

/** Footer showing "speaking…" state */
export function DemoFooterSpeaking() {
  return (
    <footer>
      <button className="mic mic-speaking" onClick={() => {}}>speaking…</button>
      <button className="live-toggle" onClick={() => {}}>go live</button>
    </footer>
  )
}

/** Footer showing live mode active */
export function DemoFooterLive() {
  return (
    <footer>
      <LiveCallControls
        micMuted={false}
        soundMuted={false}
        onToggleMic={() => {}}
        onToggleSound={() => {}}
        onEnd={() => {}}
        tracker={null}
      />
    </footer>
  )
}

/** An Iris chat turn */
export function IrisTurn({ children }: { children: React.ReactNode }) {
  return (
    <div className="turn turn-assistant">
      <span className="turn-speaker">Iris<PlayBtn label="Play" /></span>
      <div className="text">{children}</div>
    </div>
  )
}

/** An Iris chat turn that has no play button (tool badge only) */
export function IrisTurnNoPlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="turn turn-assistant">
      <span className="turn-speaker">Iris</span>
      {children}
    </div>
  )
}

/** A user chat turn */
export function UserTurn({ children, muted = false }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <div className="turn turn-user">
      <span className="turn-speaker">You</span>
      <div className={muted ? 'turn-text' : 'text'} style={muted ? { color: '#a39b8e', fontStyle: 'italic' } : undefined}>
        {children}
      </div>
    </div>
  )
}

/** A single translate-swap paragraph */
export function Para({ children, translated = false }: { children: React.ReactNode; translated?: boolean }) {
  return (
    <div className="translate-swap-para">
      <span className="translate-swap-block">
        {children}
        <span className="translate-swap-btn-anchor">
          <SwapBtn active={translated} />
        </span>
      </span>
    </div>
  )
}

/** Tool badge ("Flashcard", "Quiz started", etc.) */
export function ToolBadge({ label }: { label: string }) {
  return (
    <div style={{ display: 'block', margin: '4px 0' }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: '2px 8px', borderRadius: 10,
        border: '1px solid #4a453e', fontSize: 11, lineHeight: 1.4,
        color: '#a39b8e', fontFamily: 'Georgia,serif', whiteSpace: 'nowrap',
      }}>
        {label}
      </span>
    </div>
  )
}

/** Quiz entry card in the chat */
export function QuizEntry({ title, meta, actionLabel = 'Start quiz' }: { title: string; meta: string; actionLabel?: string }) {
  return (
    <button className="quiz-entry" onClick={() => {}}>
      <div className="quiz-entry-top">
        <span className="quiz-entry-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/>
            <path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>
          </svg>
        </span>
        <div className="quiz-entry-body">
          <div className="quiz-entry-title">{title}</div>
          <div className="quiz-entry-meta">{meta}</div>
        </div>
      </div>
      <div className="quiz-entry-action">
        <span className="quiz-entry-start-btn">{actionLabel}</span>
      </div>
    </button>
  )
}

/** Quiz top bar */
export function QuizTopbar({ title, counter }: { title: string; counter: string }) {
  return (
    <div className="quiz-topbar">
      <div className="quiz-topbar-inner">
        <span className="quiz-topbar-title">{title}</span>
        <span className="quiz-topbar-counter">{counter}</span>
        <button className="quiz-close-btn" aria-label="Close" onClick={() => {}}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
          </svg>
        </button>
      </div>
    </div>
  )
}
