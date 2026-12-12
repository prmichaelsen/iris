/**
 * DemoPage — "Your first 15 minutes with Iris"
 * Public page at /demo, no sign-in required.
 * Static: no audio, no API calls.
 */
import './DemoPage.css'
import { S1, S2, S3, S4, S5, S6, S7, S8 } from './DemoScreensA'
import { S9, S10, S11, S12, S13, S14, S15 } from './DemoScreensB'
import { useScrollLinkedPhones } from './useScrollLinkedPhones'

// ---- Logo (matches HomePage) ----
function IrisLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="var(--brand-mark)"/>
      <path d="M27 15 H45 L44 19 H39 L32 45 H37 L36 49 H18 L19 45 H24 L31 19 H26 Z" fill="#f0ebe1"/>
    </svg>
  )
}

// ---- Step data ----
interface Step {
  id: string
  time: string
  title: string
  caption: string
  Screen: () => JSX.Element
}

const STEPS: Step[] = [
  {
    id: 's1',
    time: 'Start',
    title: 'Iris says hello',
    caption: 'The session opens with Iris asking what you already know. You answer out loud: hold the button and talk.',
    Screen: S1,
  },
  {
    id: 's2',
    time: '2 min in',
    title: 'The first six words',
    caption: 'Iris teaches two words at a time and asks you to say them back. After six, it saves them to your progress.',
    Screen: S2,
  },
  {
    id: 's3',
    time: '2 min in',
    title: 'Flashcards in the chat',
    caption: 'The flashcards appear inside the conversation. Each card shows one German word and four English meanings.',
    Screen: S3,
  },
  {
    id: 's4',
    time: '3 min in',
    title: 'Six out of six',
    caption: 'The result card lists every word. Iris then offers two paths: A1 words, or open conversation.',
    Screen: S4,
  },
  {
    id: 's5',
    time: '4 min in',
    title: 'Asking a question',
    caption: 'You can steer the lesson. Here the learner asks how to introduce themselves and tries it with their own name.',
    Screen: S5,
  },
  {
    id: 's6',
    time: '4 min in',
    title: 'Tap a word',
    caption: 'Tapping a German word opens a short definition with an example sentence.',
    Screen: S6,
  },
  {
    id: 's7',
    time: '4 min in',
    title: 'Word details',
    caption: 'Learn more opens the full entry: conjugation, a grammar tip and examples. Adding the word puts it on your study list, and Iris works it into later conversations.',
    Screen: S7,
  },
  {
    id: 's8',
    time: '5 min in',
    title: 'A sample dialogue',
    caption: 'Iris writes a short dialogue. The button at the end of a paragraph switches it between German and English; here it shows the English.',
    Screen: S8,
  },
  {
    id: 's9',
    time: '9 min in',
    title: 'Going live',
    caption: 'In live mode you talk back and forth without holding the button. Your words show as a caption while you speak.',
    Screen: S9,
  },
  {
    id: 's10',
    time: '10 min in',
    title: 'Asking for a quiz',
    caption: 'The learner asks for a quiz. Iris builds five questions on introductions and greetings.',
    Screen: S10,
  },
  {
    id: 's11',
    time: '11 min in',
    title: 'Taking the quiz',
    caption: 'The quiz opens full screen. Questions mix multiple choice, fill in the blank and translation.',
    Screen: S11,
  },
  {
    id: 's12',
    time: '12 min in',
    title: 'Results',
    caption: 'Results show each answer with its correction, one thing to work on, and the XP earned.',
    Screen: S12,
  },
  {
    id: 's13',
    time: '13 min in',
    title: 'Calling it a day',
    caption: 'The learner asks how to say "let\'s call it a day" in German, then says it.',
    Screen: S13,
  },
  {
    id: 's14',
    time: '14 min in',
    title: 'The menu',
    caption: 'The menu links to progress, letters from pen pals, credits and memories.',
    Screen: S14,
  },
  {
    id: 's15',
    time: '15 min in',
    title: 'What Iris remembers',
    caption: 'Iris keeps short notes about you between sessions. After this one it had two. You can search, disable or delete them.',
    Screen: S15,
  },
]

// ---- Page component ----

export default function DemoPage() {
  // Drives inner phone scroll from page scroll while the phone is sticky.
  const stepsRef = useScrollLinkedPhones()

  return (
    <div className="homepage">
      {/* Header — matches HomePage */}
      <header className="homepage-header">
        <IrisLogo size={28} />
        <span className="homepage-wordmark">Iris</span>
        <span className="homepage-header-spacer" />
        <a href="/sign-in" className="homepage-signin-link">Sign in</a>
      </header>

      <main className="demo-page">
        <div className="demo-eyebrow">Demo</div>
        <h1 className="demo-h1">Your first 15 minutes with Iris</h1>
        <p className="demo-lede">
          A real beginner session on askiris.site, rebuilt screen by screen.
          The words on each screen are what Iris and the learner said.
        </p>

        <div className="demo-steps" ref={stepsRef}>
          {STEPS.map(({ id, time, title, caption, Screen }) => (
            <section className="demo-step" id={id} key={id}>
              <div className="demo-copy">
                <div className="demo-time">{time}</div>
                <h2>{title}</h2>
                <p>{caption}</p>
              </div>
              <div className="demo-phone-track">
                <div className="demo-phone">
                  <div className="demo-screen">
                    <Screen />
                  </div>
                </div>
              </div>
            </section>
          ))}
        </div>

        <div className="demo-cta-wrap">
          <p className="demo-cta-heading">Ready to try it?</p>
          <a href="/sign-up" className="homepage-cta">Start talking</a>
        </div>
      </main>

      {/* Footer — matches HomePage */}
      <footer className="homepage-footer">
        <span>support@askiris.site</span>
        <a href="/privacy" className="homepage-footer-link">Privacy</a>
        <a href="/terms" className="homepage-footer-link">Terms</a>
      </footer>
    </div>
  )
}
