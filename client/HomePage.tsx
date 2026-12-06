import { useState, useRef } from 'react'

// ---- Demo word definitions (no auth required) ----

interface DemoWordDef {
  lemma: string
  cefr: string
  kind: string
  gloss: string
  example: string
}

const DEMO_DEFS: Record<string, DemoWordDef> = {
  gehen: {
    lemma: 'gehen',
    cefr: 'A1',
    kind: 'verb',
    gloss: 'to go (on foot). Perfect tense uses sein: ich bin gegangen.',
    example: 'Wir gehen heute ins Kino.',
  },
  Kino: {
    lemma: 'das Kino',
    cefr: 'A1',
    kind: 'noun',
    gloss: 'cinema, movie theater',
    example: 'Ins Kino gehen: to go to the movies.',
  },
  gegangen: {
    lemma: 'gehen',
    cefr: 'A1',
    kind: 'verb (Perfekt)',
    gloss: 'gone (past participle of gehen)',
    example: 'Ich bin gestern ins Kino gegangen.',
  },
  großartig: {
    lemma: 'großartig',
    cefr: 'B1',
    kind: 'adjective',
    gloss: 'great, wonderful, magnificent',
    example: 'Das Konzert war großartig!',
  },
  bin: {
    lemma: 'sein',
    cefr: 'A1',
    kind: 'verb',
    gloss: 'to be (am). Also the Perfekt auxiliary for movement/state verbs.',
    example: 'Ich bin zu Hause.',
  },
  gestern: {
    lemma: 'gestern',
    cefr: 'A1',
    kind: 'adverb',
    gloss: 'yesterday',
    example: 'Gestern war ich müde.',
  },
  ins: {
    lemma: 'in + das (contraction)',
    cefr: 'A1',
    kind: 'preposition',
    gloss: 'into the (contraction of "in das")',
    example: 'Ich gehe ins Bett.',
  },
  war: {
    lemma: 'sein',
    cefr: 'A1',
    kind: 'verb (Präteritum)',
    gloss: 'was (past tense of sein)',
    example: 'Das war super!',
  },
}

// ---- Demo word token component ----

function DemoWord({
  word,
  activeDef,
  onToggle,
}: {
  word: string
  activeDef: string | null
  onToggle: (w: string | null) => void
}) {
  const def = DEMO_DEFS[word]
  const isActive = activeDef === word

  return (
    <span
      className={`word-token demo-word-token${isActive ? ' demo-word-active' : ''}`}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(isActive ? null : word)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggle(isActive ? null : word)
        }
      }}
    >
      {word}
      {isActive && def && (
        <span className="demo-word-popover">
          <span className="demo-word-popover-header">
            <strong className="demo-word-popover-lemma">{def.lemma}</strong>
            <span className={`word-popover-cefr cefr-${def.cefr.toLowerCase()}`}>{def.cefr}</span>
            <span className="demo-word-popover-kind">{def.kind}</span>
          </span>
          <span className="demo-word-popover-gloss">{def.gloss}</span>
          <span className="demo-word-popover-example">{def.example}</span>
        </span>
      )}
      {isActive && !def && (
        <span className="demo-word-popover demo-word-signup-cta">
          <a href="/sign-up" className="demo-signup-hint">
            Create a free account to see word definitions
          </a>
        </span>
      )}
    </span>
  )
}

// ---- Plain words in the Iris message that should be tappable ----
// Every word becomes a DemoWord token.

function IrisMessageText({
  activeDef,
  onToggle,
}: {
  activeDef: string | null
  onToggle: (w: string | null) => void
}) {
  // Tokenize and render each word as a DemoWord
  const segments: Array<{ kind: 'word' | 'punct' | 'space'; text: string }> = []
  const raw =
    'Almost! With gehen we use bin: Ich bin gestern ins Kino gegangen. And "it was great" is "Es war großartig!" Try saying it, and keep the o in groß long.'
  const re = /(\s+)|([A-Za-zÄÖÜäöüßÀ-ÿ]+(?:-[A-Za-zÄÖÜäöüßÀ-ÿ]+)*)|([^A-Za-zÄÖÜäöüßÀ-ÿ\s]+)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    if (match[1]) segments.push({ kind: 'space', text: match[1] })
    else if (match[2]) segments.push({ kind: 'word', text: match[2] })
    else if (match[3]) segments.push({ kind: 'punct', text: match[3] })
  }

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === 'word') {
          return (
            <DemoWord
              key={i}
              word={seg.text}
              activeDef={activeDef}
              onToggle={onToggle}
            />
          )
        }
        // Highlight the correction keyword "bin"
        if (seg.kind === 'space') return <span key={i}>{seg.text}</span>
        return <span key={i}>{seg.text}</span>
      })}
    </>
  )
}

// ---- Chat preview ----

function HomeChatPreview() {
  const [playing, setPlaying] = useState(false)
  const [activeDef, setActiveDef] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const togglePlay = async () => {
    if (!audioRef.current) {
      audioRef.current = new Audio('/iris-demo.mp3')
      audioRef.current.onended = () => setPlaying(false)
    }
    if (playing) {
      audioRef.current.pause()
      setPlaying(false)
    } else {
      try {
        await audioRef.current.play()
        setPlaying(true)
      } catch {}
    }
  }

  const closeActiveDef = () => setActiveDef(null)

  return (
    <div className="home-preview" onClick={closeActiveDef}>
      {/* User turn */}
      <div className="home-preview-turn home-preview-user">
        <div className="home-preview-label">YOU</div>
        <div className="home-preview-text">
          Ich habe gestern ins Kino gegangen. How do I say "it was great"?
        </div>
      </div>

      {/* Iris turn */}
      <div className="home-preview-turn home-preview-iris">
        <div className="home-preview-turn-header">
          <span className="home-preview-label">IRIS</span>
          <button
            className="replay"
            onClick={(e) => { e.stopPropagation(); togglePlay() }}
            aria-label={playing ? 'Pause audio' : 'Replay audio'}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                <rect x="1.5" y="1.5" width="2.5" height="7" rx="0.5"/>
                <rect x="6" y="1.5" width="2.5" height="7" rx="0.5"/>
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
                <path d="M2 1.5 L8.5 5 L2 8.5 Z"/>
              </svg>
            )}
          </button>
        </div>
        <div className="home-preview-text" onClick={(e) => e.stopPropagation()}>
          <IrisMessageText activeDef={activeDef} onToggle={setActiveDef} />
        </div>
      </div>

      <span className="home-preview-hint">
        Tap any word to see what it means. Press play to hear Iris.
      </span>
    </div>
  )
}

// ---- Iris logo SVG ----

function IrisLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--brand-mark)"/>
      <path d="M27 15 H45 L44 19 H39 L32 45 H37 L36 49 H18 L19 45 H24 L31 19 H26 Z" fill="#f0ebe1"/>
    </svg>
  )
}

// ---- Feature section icons ----

const CHAT_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>
  </svg>
)
const MIC_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/>
  </svg>
)
const PROGRESS_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>
  </svg>
)
const BOOK_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5"/>
  </svg>
)
const MAP_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>
  </svg>
)
const LETTER_ICON = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#e08a66" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6h18v12H3zM3 7l9 6 9-6"/>
  </svg>
)

// ---- Main component ----

export default function HomePage() {
  return (
    <div className="homepage">
      {/* Header */}
      <header className="homepage-header">
        <IrisLogo size={28} />
        <span className="homepage-wordmark">Iris</span>
        <span className="homepage-header-spacer" />
        <a href="/sign-in" className="homepage-signin-link">Sign in</a>
      </header>

      {/* Hero */}
      <section className="homepage-hero">
        <h1 className="homepage-h1">Learn a language by talking with Iris.</h1>
        <p className="homepage-tagline">
          Speak to Iris in German or in English. She understands both, answers
          out loud, corrects you gently, and helps with your pronunciation. Iris
          is built for German, but you can also talk with her in 50+ other
          languages, with full features for them coming soon.
        </p>
        <a href="/sign-up" className="homepage-cta">Start talking</a>
      </section>

      {/* Chat preview */}
      <div className="homepage-preview-wrap">
        <HomeChatPreview />
      </div>

      {/* Feature sections */}
      <section className="homepage-feature">
        <h2 className="homepage-feature-title">{CHAT_ICON}German or English</h2>
        <p className="homepage-feature-body">
          Talk to Iris in German when you can and in English when you are stuck.
          She understands both, answers in German at your level, and explains in
          English when it helps. Tap any word in her replies to see what it means.
        </p>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">{MIC_ICON}Pronunciation help</h2>
        <p className="homepage-feature-body">
          Say it out loud and Iris tells you which sounds to work on, like the
          German ü, the ch in ich, or a long o. Then she has you try again.
        </p>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">{PROGRESS_ICON}Your progress</h2>
        <p className="homepage-feature-body">
          Every word you use is tracked. See which words you have mastered, which
          are slipping, and which are due for a quick review today. Level up as
          you go.
        </p>
        <div className="homepage-progress-demo" aria-hidden="true">
          <div className="homepage-progress-row">
            <span className="homepage-progress-word">das Wasser</span>
            <span className="homepage-progress-bar"><span style={{ width: '95%', background: '#7fb08a' }} /></span>
          </div>
          <div className="homepage-progress-row">
            <span className="homepage-progress-word">obwohl</span>
            <span className="homepage-progress-bar"><span style={{ width: '45%', background: '#d9b26a' }} /></span>
          </div>
          <div className="homepage-progress-row">
            <span className="homepage-progress-word">der Bahnhof</span>
            <span className="homepage-progress-bar"><span style={{ width: '22%', background: '#c9734f' }} /></span>
          </div>
        </div>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">
          {BOOK_ICON}Lessons{' '}
          <span className="homepage-feature-badge">German only</span>
        </h2>
        <p className="homepage-feature-body">
          Structured lessons from A1 to B1, built on the official
          Goethe-Institut word lists. Short quizzes check what stuck, and your
          scores are saved so you can look back.
        </p>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">
          {MAP_ICON}Quests{' '}
          <span className="homepage-feature-badge">German only</span>
        </h2>
        <p className="homepage-feature-body">
          Quests are short role-play missions with characters in real
          German-speaking places. Your first is in Berlin: order at the bakery
          from Karl, an impatient baker who gives you a few seconds to answer
          before he shouts "NÄCHSTER!". Every character has their own voice,
          and some their own accent (Karl talks fast in Berlin dialect), so you
          practice understanding real people, not just a tutor. Iris grades how
          you did. Quests earn XP, badges and photos, and unlock new characters,
          pen pals and regions.
        </p>
        <div className="homepage-quest-chips" aria-hidden="true">
          <span className="homepage-quest-chip homepage-quest-chip-active">Berlin</span>
          <span className="homepage-quest-chip">Bavaria</span>
          <span className="homepage-quest-chip">Hamburg</span>
          <span className="homepage-quest-chip homepage-quest-chip-muted">Austria</span>
          <span className="homepage-quest-chip homepage-quest-chip-muted">Switzerland</span>
          <span className="homepage-quest-chip homepage-quest-chip-muted">+3 more</span>
        </div>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">
          {LETTER_ICON}Pen pals{' '}
          <span className="homepage-feature-badge">German only</span>
        </h2>
        <p className="homepage-feature-body">
          Characters you meet on quests become pen pals, like Mila, a Berlin
          street artist. Their letters build your reading, and writing back
          builds your writing skills. Letters can come with collectibles, like
          Mila's street-art stickers, and your pen pal points out what to fix
          in your German.
        </p>
      </section>

      {/* Pricing */}
      <section className="homepage-pricing">
        <h2 className="homepage-pricing-h2">Pay only for what you use</h2>
        <p className="homepage-pricing-body">
          No subscription. Buy credits when you need them and they never expire.
          A $10 top-up is about 3 hours of conversation.
        </p>
        <a href="/sign-up" className="homepage-cta-outline">Create your account</a>
      </section>

      {/* Footer */}
      <footer className="homepage-footer">
        <span>support@askiris.site</span>
        <a href="/privacy" className="homepage-footer-link">Privacy</a>
        <a href="/terms" className="homepage-footer-link">Terms</a>
      </footer>
    </div>
  )
}
