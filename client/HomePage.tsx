import { useState, useRef, useLayoutEffect, useEffect } from 'react'
import { PlayButton } from './PlayButton'
import type { FeatureBundle } from './barge-in'
import { isPronunciationCheckEnabled } from './barge-in'

// ---- Public billing stats + features ----

/** Live Iris voice minutes per 1,000 credits from getRollingStats.
 *  Falls back to 20 (compile-time constant from billing.ts) while loading
 *  or if the fetch fails. */
const MINUTES_PER_1000_FALLBACK = 20
// Ratio used to estimate real conversation time from Iris voice time.
// Falls back to 3 until the billing-conv-ratio directive lands a live value.
const REAL_CONV_RATIO = 3

function usePublicData(): { irisMins: number; realMins: number; features: FeatureBundle | null } {
  const [mins, setMins] = useState(MINUTES_PER_1000_FALLBACK)
  const [features, setFeatures] = useState<FeatureBundle | null>(null)
  useEffect(() => {
    fetch('/api/features/public')
      .then((r) => r.json() as Promise<{ features?: FeatureBundle; billing?: { minutes_per_1000_credits?: number } }>)
      .then((d) => {
        const v = d.billing?.minutes_per_1000_credits
        if (typeof v === 'number' && v > 0) setMins(v)
        setFeatures(d.features ?? {})
      })
      .catch(() => { /* keep fallback */ })
  }, [])
  return {
    irisMins: mins,
    realMins: Math.round(mins * REAL_CONV_RATIO),
    features,
  }
}

// ---- Demo word definitions (no auth required) ----
// Keyed by lowercase form of the word as it appears in the Iris message.
// Shape mirrors WordDefinition from word-lookup.ts (pre-generated, no network request).

interface DemoWordDef {
  lemma: string
  article: string | null
  cefr_level: string | null
  gloss: string
  example_de: string | null
  example_en: string | null
}

const DEMO_DEFS: Record<string, DemoWordDef> = {
  gehen: {
    lemma: 'gehen',
    article: null,
    cefr_level: 'A1',
    gloss: 'to go',
    example_de: 'Wir gehen heute ins Kino.',
    example_en: 'We are going to the cinema today.',
  },
  kino: {
    lemma: 'Kino',
    article: 'das',
    cefr_level: 'A1',
    gloss: 'cinema, movie theater',
    example_de: 'Das Kino ist um die Ecke.',
    example_en: 'The cinema is around the corner.',
  },
  gegangen: {
    lemma: 'gehen',
    article: null,
    cefr_level: 'A1',
    gloss: 'gone (past participle of gehen)',
    example_de: 'Ich bin gestern ins Kino gegangen.',
    example_en: 'I went to the cinema yesterday.',
  },
  großartig: {
    lemma: 'großartig',
    article: null,
    cefr_level: 'B1',
    gloss: 'great, wonderful',
    example_de: 'Das Konzert war großartig!',
    example_en: 'The concert was great!',
  },
  bin: {
    lemma: 'sein',
    article: null,
    cefr_level: 'A1',
    gloss: 'am (I-form of sein; also Perfekt auxiliary)',
    example_de: 'Ich bin zu Hause.',
    example_en: 'I am at home.',
  },
  gestern: {
    lemma: 'gestern',
    article: null,
    cefr_level: 'A1',
    gloss: 'yesterday',
    example_de: 'Gestern war ich müde.',
    example_en: 'Yesterday I was tired.',
  },
  ins: {
    lemma: 'in das',
    article: null,
    cefr_level: 'A1',
    gloss: 'into the (contraction of in + das)',
    example_de: 'Sie geht ins Bett.',
    example_en: 'She is going to bed.',
  },
  war: {
    lemma: 'sein',
    article: null,
    cefr_level: 'A1',
    gloss: 'was (past tense of sein)',
    example_de: 'Das Essen war lecker.',
    example_en: 'The food was delicious.',
  },
  ich: {
    lemma: 'ich',
    article: null,
    cefr_level: 'A1',
    gloss: 'I (first-person singular)',
    example_de: 'Ich lerne Deutsch.',
    example_en: 'I am learning German.',
  },
  es: {
    lemma: 'es',
    article: null,
    cefr_level: 'A1',
    gloss: 'it; es (neuter pronoun / dummy subject)',
    example_de: 'Es ist kalt heute.',
    example_en: 'It is cold today.',
  },
  'groß': {
    lemma: 'groß',
    article: null,
    cefr_level: 'A1',
    gloss: 'big, large, tall',
    example_de: 'Der Baum ist sehr groß.',
    example_en: 'The tree is very big.',
  },
  habe: {
    lemma: 'haben',
    article: null,
    cefr_level: 'A1',
    gloss: 'to have (ich habe = I have)',
    example_de: 'Ich habe ein Buch.',
    example_en: 'I have a book.',
  },
}

// ---- Demo word token component ----

// DemoWord renders only German words that have a pre-generated definition.
// English words are rendered as plain text in IrisMessageText instead.
// tokenIdx uniquely identifies each token by position, so two tokens with the
// same word text (e.g. "bin" appearing twice) can be opened independently.
function DemoWord({
  word,
  tokenIdx,
  activeDef,
  onToggle,
}: {
  word: string
  tokenIdx: number
  activeDef: number | null
  onToggle: (idx: number | null) => void
}) {
  const def = DEMO_DEFS[word.toLowerCase()]
  const isActive = activeDef === tokenIdx
  const popoverRef = useRef<HTMLSpanElement>(null)

  // Keep the popover within the viewport horizontally after it appears.
  useLayoutEffect(() => {
    if (!isActive || !popoverRef.current) return
    const el = popoverRef.current
    el.style.marginLeft = '0'
    const rect = el.getBoundingClientRect()
    const margin = 8
    if (rect.left < margin) {
      el.style.marginLeft = `${margin - rect.left}px`
    } else if (rect.right > window.innerWidth - margin) {
      el.style.marginLeft = `${window.innerWidth - margin - rect.right}px`
    }
  }, [isActive])

  return (
    <span
      className={`word-token demo-word-token${isActive ? ' demo-word-active' : ''}`}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(isActive ? null : tokenIdx)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onToggle(isActive ? null : tokenIdx)
        }
      }}
    >
      {word}
      {isActive && def && (
        <span ref={popoverRef} className="word-popover word-popover-above demo-word-popover-inline">
          <div className="word-popover-header">
            <span className="word-popover-lemma">
              {def.article && <>{def.article} </>}
              <strong>{def.lemma}</strong>
            </span>
            {def.cefr_level && (
              <span className={`word-popover-cefr cefr-${def.cefr_level.toLowerCase()}`}>
                {def.cefr_level}
              </span>
            )}
          </div>
          <div className="word-popover-gloss">{def.gloss}</div>
          {def.example_de && (
            <div className="word-popover-example">
              <div className="example-de">{def.example_de}</div>
              {def.example_en && <div className="example-en">{def.example_en}</div>}
            </div>
          )}
        </span>
      )}
    </span>
  )
}

// ---- Iris message text: German words tappable, English words plain ----

function IrisMessageText({
  activeDef,
  onToggle,
}: {
  activeDef: number | null
  onToggle: (idx: number | null) => void
}) {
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
          // Only German words (those with a pre-generated definition) are tappable.
          // English words render as plain text.
          if (DEMO_DEFS[seg.text.toLowerCase()]) {
            return (
              <DemoWord
                key={i}
                word={seg.text}
                tokenIdx={i}
                activeDef={activeDef}
                onToggle={onToggle}
              />
            )
          }
          return <span key={i}>{seg.text}</span>
        }
        return <span key={i}>{seg.text}</span>
      })}
    </>
  )
}

// ---- YOU message text: German words tappable, English words plain ----
// Token indices are offset by 500 so they never collide with IrisMessageText
// indices (both share the same activeDef number).

function YouMessageText({
  activeDef,
  onToggle,
}: {
  activeDef: number | null
  onToggle: (idx: number | null) => void
}) {
  const raw = 'Ich habe gestern ins Kino gegangen. How do I say "it was great"?'
  const re = /(\s+)|([A-Za-zÄÖÜäöüßÀ-ÿ]+(?:-[A-Za-zÄÖÜäöüßÀ-ÿ]+)*)|([^A-Za-zÄÖÜäöüßÀ-ÿ\s]+)/g
  const segments: Array<{ kind: 'word' | 'punct' | 'space'; text: string }> = []
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    if (match[1]) segments.push({ kind: 'space', text: match[1] })
    else if (match[2]) segments.push({ kind: 'word', text: match[2] })
    else if (match[3]) segments.push({ kind: 'punct', text: match[3] })
  }

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === 'word' && DEMO_DEFS[seg.text.toLowerCase()]) {
          return (
            <DemoWord
              key={i}
              word={seg.text}
              tokenIdx={i + 500}
              activeDef={activeDef}
              onToggle={onToggle}
            />
          )
        }
        return <span key={i}>{seg.text}</span>
      })}
    </>
  )
}

// ---- Chat preview ----

function HomeChatPreview() {
  const [playing, setPlaying] = useState(false)
  const [activeDef, setActiveDef] = useState<number | null>(null)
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
        <div className="home-preview-text" onClick={(e) => e.stopPropagation()}>
          <YouMessageText activeDef={activeDef} onToggle={setActiveDef} />
        </div>
      </div>

      {/* Iris turn */}
      <div className="home-preview-turn home-preview-iris">
        <div className="home-preview-turn-header">
          <span className="home-preview-label">IRIS</span>
          <PlayButton
            playing={playing}
            label={playing ? 'Pause audio' : 'Replay audio'}
            onClick={(e) => { e.stopPropagation(); togglePlay() }}
          />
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
  const { irisMins, realMins, features } = usePublicData()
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
      <section className="homepage-hero homepage-hero--ad">
        <div className="homepage-hero-copy">
          <h1 className="homepage-h1">Learn German by talking with Iris.</h1>
          <p className="homepage-tagline">
            Speak to Iris in German or in English. She understands both, answers
            out loud, corrects you gently, and helps with your pronunciation.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <a href="/sign-up" className="btn btn-primary btn-lg btn--full">Start talking</a>
            <a href="/demo" className="btn btn-ghost btn-lg btn--full">See how it works</a>
          </div>
        </div>
        <div className="homepage-hero-ad">
          <iframe
            src="/home-ad.html"
            title="Iris: a first lesson"
            loading="lazy"
            tabIndex={-1}
          />
        </div>
      </section>

      {/* Feature sections */}
      <section className="homepage-feature">
        <h2 className="homepage-feature-title">{CHAT_ICON}German or English</h2>
        <p className="homepage-feature-body">
          Talk to Iris in German when you can and in English when you are stuck.
          She understands both, answers in German at your level, and explains in
          English when it helps. Tap any word in her replies to see what it means.
        </p>
        <HomeChatPreview />
      </section>

      {isPronunciationCheckEnabled(features ?? undefined) && (
        <section className="homepage-feature">
          <h2 className="homepage-feature-title">{MIC_ICON}Pronunciation help</h2>
          <p className="homepage-feature-body">
            Say it out loud and Iris tells you which sounds to work on, like the
            German ü, the ch in ich, or a long o. Then she has you try again.
          </p>
        </section>
      )}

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
          {BOOK_ICON}Lessons
        </h2>
        <p className="homepage-feature-body">
          Structured lessons from A1 to B1, built on the official
          Goethe-Institut word lists. Short quizzes check what stuck, and your
          scores are saved so you can look back.
        </p>
      </section>

      <section className="homepage-feature">
        <h2 className="homepage-feature-title">
          {MAP_ICON}Quests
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
          {LETTER_ICON}Pen pals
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
          No subscription. Buy credits when you need them.
          A $10 top-up is about {irisMins} Iris voice minutes, an estimated {realMins} min of real conversation time.
        </p>
        <a href="/sign-up" className="btn btn-ghost btn-lg btn--full">Create your account</a>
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
