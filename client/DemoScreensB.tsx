/**
 * DemoScreensB — phone screen content for demo steps 9–15.
 * Static only: no audio, no API calls.
 */
import './IrisMyMemories.css'
import {
  DemoAppHeader, DemoFooterIdle, DemoFooterLive,
  IrisTurn, IrisTurnNoPlay, UserTurn, Para, ToolBadge,
  QuizEntry, QuizTopbar, PlayBtn,
} from './DemoScreenParts'

/** s9: Going live */
export function S9() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurn><Para>Hallo! Ich heiße Anna. Wie heißt du?</Para></IrisTurn>
          <UserTurn>Hallo, Anna. Ich heiße Ben. Freut mich.</UserTurn>
          <IrisTurn><Para>Freut mich auch, Ben! Woher kommst du?</Para></IrisTurn>
          <UserTurn>Ich komme aus Berlin. Und du?</UserTurn>
          <IrisTurn><Para>Ich komme aus Hamburg! Sehr schön, Patrick — das war super! Would you like to learn a bit more, like how to ask someone's age or say how you're doing?</Para></IrisTurn>
          <UserTurn muted>I think I need a break with learning. Could we try a quiz to reinforce my knowledge?</UserTurn>
        </div>
      </div>
      <DemoFooterLive />
    </div>
  )
}

/** s10: Asking for a quiz */
export function S10() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurn>
            <Para>No worries, a quiz is a great idea to lock it in! Let's do a quick one on introductions and greetings.</Para>
            <ToolBadge label="Quiz started" />
            <Para>Your quiz is ready — give it a shot!</Para>
          </IrisTurn>
          <IrisTurnNoPlay>
            <QuizEntry
              title="Quiz: Introductions and Greetings"
              meta="5 questions · A1 · introducing yourself"
            />
          </IrisTurnNoPlay>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s11: Taking the quiz */
export function S11() {
  return (
    <div className="quiz-overlay">
      <QuizTopbar title="Introductions and Greetings" counter="2 / 5" />
      <div className="quiz-progress-bar">
        <div className="quiz-progress-bar-inner">
          <div className="quiz-progress-fill" style={{ width: '20%' }} />
        </div>
      </div>
      <div className="quiz-body">
        <div className="quiz-mc">
          <p className="quiz-question">How would you respond if someone says 'Freut mich'?</p>
          <div className="quiz-options quiz-options-grid">
            <button className="quiz-opt quiz-opt-dim" onClick={() => {}}>Ich komme aus Berlin.</button>
            <button className="quiz-opt quiz-opt-correct" onClick={() => {}}>Freut mich auch!</button>
            <button className="quiz-opt quiz-opt-dim" onClick={() => {}}>Wie geht's?</button>
            <button className="quiz-opt quiz-opt-dim" onClick={() => {}}>Ich heiße Anna.</button>
          </div>
        </div>
        <div className="quiz-feedback-row">
          <p className="quiz-feedback">Richtig!</p>
          <button className="btn btn-md btn-primary quiz-weiter" onClick={() => {}}>Next</button>
        </div>
      </div>
    </div>
  )
}

/** s12: Results */
export function S12() {
  const CheckIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5"/>
    </svg>
  )
  const XIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
    </svg>
  )
  const ArrowIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6"/>
    </svg>
  )
  return (
    <div className="quiz-overlay">
      <QuizTopbar title="Introductions and Greetings" counter="Results" />
      <div className="quiz-body quiz-body-results">
        {/* demo-scroll-wrap: single child target for CSS translateY animation */}
        <div className="demo-scroll-wrap">
        <div className="quiz-score-wrap">
          <div className="quiz-score-big">2&thinsp;/&thinsp;5</div>
          <div className="quiz-score-sub">2 correct · 3 wrong</div>
          <div className="quiz-save-status">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
            Saved to your progress
          </div>
        </div>
        <div className="quiz-xp-block">
          <div className="quiz-xp-head">
            <span className="quiz-xp-gain">+10 XP</span>
            <span className="quiz-xp-badges" />
            <button className="quiz-xp-details-btn" onClick={() => {}}>
              Details
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
          </div>
          <div className="quiz-xp-lvl-row">
            <span className="quiz-xp-lvl-label">Level 1</span>
            <span className="quiz-xp-lvl-xp">45 / 50 XP</span>
          </div>
          <div className="quiz-xp-bar-track">
            <div className="quiz-xp-bar-fill" style={{ width: '90%' }} />
          </div>
        </div>
        <div className="quiz-result-rows">
          <div className="quiz-result-row quiz-result-correct">
            <span className="quiz-result-icon"><CheckIcon /></span>
            <div className="quiz-result-content">
              <div className="quiz-result-prompt">Hallo! Ich heiße Marco. ___ heißt du?</div>
              <div className="quiz-result-correction"><span className="quiz-result-answer-given">Wie</span></div>
            </div>
          </div>
          <div className="quiz-result-row quiz-result-correct">
            <span className="quiz-result-icon"><CheckIcon /></span>
            <div className="quiz-result-content">
              <div className="quiz-result-prompt">How would you respond if someone says 'Freut mich'?</div>
              <div className="quiz-result-correction"><span className="quiz-result-answer-given">Freut mich auch!</span></div>
            </div>
          </div>
          <div className="quiz-result-row quiz-result-incorrect">
            <span className="quiz-result-icon"><XIcon /></span>
            <div className="quiz-result-content">
              <div className="quiz-result-prompt">Name</div>
              <div className="quiz-result-correction">
                <div className="quiz-result-correction-row">
                  <span className="quiz-result-wrong">die</span>
                  <span className="quiz-result-arrow" aria-hidden="true"><ArrowIcon /></span>
                  <span className="quiz-result-right">der</span>
                </div>
              </div>
            </div>
          </div>
          <div className="quiz-result-row quiz-result-incorrect">
            <span className="quiz-result-icon"><XIcon /></span>
            <div className="quiz-result-content">
              <div className="quiz-result-prompt">Where do you come from?</div>
              <div className="quiz-result-correction">
                <div className="quiz-result-correction-row">
                  <span className="quiz-result-wrong">Ich kome auf Berlin</span>
                  <span className="quiz-result-arrow" aria-hidden="true"><ArrowIcon /></span>
                  <span className="quiz-result-right">Woher kommst du?</span>
                </div>
              </div>
            </div>
          </div>
          <div className="quiz-result-row quiz-result-incorrect">
            <span className="quiz-result-icon"><XIcon /></span>
            <div className="quiz-result-content">
              <div className="quiz-result-prompt">Wie geht's? Gut, danke! Und ___?</div>
              <div className="quiz-result-correction">
                <div className="quiz-result-correction-row">
                  <span className="quiz-result-wrong">du</span>
                  <span className="quiz-result-arrow" aria-hidden="true"><ArrowIcon /></span>
                  <span className="quiz-result-right">dir</span>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="quiz-work-on">
          <div className="quiz-work-on-label">To work on</div>
          <div className="quiz-work-on-body">Review dative pronouns after prepositions: use 'dir' (not 'du') in phrases like 'Wie geht's dir?'</div>
        </div>
        <div className="quiz-result-actions">
          <button className="btn btn-md btn-ghost" onClick={() => {}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            Take again
          </button>
          <button className="btn btn-md btn-primary" onClick={() => {}}>Back to chat</button>
        </div>
        </div>{/* /demo-scroll-wrap */}
      </div>
    </div>
  )
}

/** s13: Calling it a day */
export function S13() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurnNoPlay>
            <QuizEntry
              title="Quiz: Introductions and Greetings"
              meta="2/5 correct · A1"
              actionLabel="Review"
            />
          </IrisTurnNoPlay>
          <IrisTurn><Para>Zwei von fünf — not bad for a tired brain, Patrick! Would you like to review the ones you missed, or call it a day and pick up fresh tomorrow?</Para></IrisTurn>
          <UserTurn>Let's call it a day. But first, how do I say that in German?</UserTurn>
          <IrisTurn><Para>Nice ask! You can say: "Machen wir Schluss für heute." That means "let's call it a day." A shorter version is just "Schluss für heute!" Bis morgen, Patrick — schlaf gut!</Para></IrisTurn>
          <UserTurn>Schluss für heute.</UserTurn>
          <IrisTurn><Para>Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!</Para></IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s14: The menu */
export function S14() {
  const menuItems = [
    { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="2" width="4" height="19" rx="1"/></svg>, label: 'Progress', extra: null },
    { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 7 10-7"/></svg>, label: 'Letters', extra: null },
    { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>, label: 'Billing', extra: <span className="more-menu-balance">679 cr</span> },
    { icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 2v8l3-3 3 3V2"/><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/></svg>, label: 'Memories', extra: null },
  ]
  return (
    <div className="app">
      <header className="app-header">
        <span className="app-title">Iris</span>
        <div className="more-menu" role="menu">
          {menuItems.map(({ icon, label, extra }) => (
            <button key={label} className="more-menu-item" onClick={() => {}}>{icon}{label}{extra}</button>
          ))}
          <div className="more-menu-divider" />
          <button className="more-menu-item" onClick={() => {}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            Send feedback
          </button>
          <button className="more-menu-item" onClick={() => {}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
            Report a problem
          </button>
          <button className="more-menu-item more-menu-signout" onClick={() => {}}>Sign out</button>
          <div className="more-menu-legal">
            <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a>
          </div>
        </div>
      </header>
      <div className="scroll scroll-bottom">
        <div className="turns">
          <UserTurn>Schluss für heute.</UserTurn>
          <IrisTurn><Para>Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!</Para></IrisTurn>
        </div>
      </div>
      <footer>
        <button className="mic mic-speaking" onClick={() => {}}>speaking…</button>
        <button className="live-toggle" onClick={() => {}}>go live</button>
      </footer>
    </div>
  )
}

/** s15: What Iris remembers */
export function S15() {
  return (
    <div className="memories-overlay">
      <div className="memories-panel">
        <div className="memories-header">
          <button className="memories-back" aria-label="Back" onClick={() => {}}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6"/>
            </svg>
          </button>
          <span className="memories-title">Iris's memories</span>
        </div>
        <div className="memories-body">
          <p className="memories-sub">What Iris remembers about you.</p>
          <div className="memories-links">
            <button className="memories-link" onClick={() => {}}>Disable</button>
            <span>·</span>
            <button className="memories-link memories-link-del" onClick={() => {}}>Delete all</button>
          </div>
          <label className="memories-search">
            <svg className="memories-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
            </svg>
            <input type="search" placeholder="Search memories" style={{ fontSize: 16 }} />
          </label>
          <div className="memories-count">2 MEMORIES</div>
          <ul className="memories-list">
            {[
              'Learning German and practices German greetings.',
              'Name is Patrick.',
            ].map((text) => (
              <li key={text} className="memories-row">
                <div className="memories-row-text">
                  <strong>{text}</strong>
                  <span>Not used yet</span>
                </div>
                <button className="memories-row-del" aria-label="Delete" onClick={() => {}}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
