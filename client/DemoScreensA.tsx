/**
 * DemoScreensA — phone screen content for demo steps 1–8.
 * Static only: no audio, no API calls.
 */
import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { claimPopover } from './WordHoverText'
import {
  DemoAppHeader, DemoFooterIdle, DemoFooterSpeaking,
  IrisTurn, IrisTurnNoPlay, UserTurn, Para, ToolBadge, PlayBtn,
} from './DemoScreenParts'

// ---- S6 static word data (pre-generated from /api/word?q=<lemma>&lang=de) ----

interface StaticDef {
  lemma: string
  article: string | null
  gloss: string
  cefr: string | null
  example_de: string
  example_en: string
}

/** Lowercase-keyed German words that appear in S6 messages. */
const S6_DEFS: Record<string, StaticDef> = {
  ich: { lemma: 'ich', article: null, gloss: 'I', cefr: 'A1',
    example_de: 'Ich bin Student.', example_en: 'I am a student.' },
  heiße: { lemma: 'heißen', article: null, gloss: 'to be called, to mean', cefr: 'A1',
    example_de: 'Ich heiße Maria.', example_en: 'My name is Maria.' },
  schön: { lemma: 'schön', article: null, gloss: 'beautiful, nice, lovely', cefr: 'A1',
    example_de: 'Das ist ein schöner Tag.', example_en: 'That is a beautiful day.' },
  dich: { lemma: 'dich', article: null, gloss: 'you (accusative)', cefr: 'A1',
    example_de: 'Ich sehe dich.', example_en: 'I see you.' },
  kennenzulernen: { lemma: 'kennenlernen', article: null, gloss: 'get to know, meet', cefr: 'A1',
    example_de: 'Ich möchte deine Eltern kennenlernen.', example_en: 'I would like to meet your parents.' },
  freut: { lemma: 'freuen', article: null, gloss: 'to be happy, to look forward to', cefr: 'A1',
    example_de: 'Ich freue mich auf den Urlaub.', example_en: "I'm looking forward to the vacation." },
  mich: { lemma: 'mich', article: null, gloss: 'me (accusative/dative)', cefr: 'A1',
    example_de: 'Du siehst mich.', example_en: 'You see me.' },
}

/**
 * DemoWordToken — tappable German word span for the S6 demo screen.
 * Pre-baked definitions: no network call, no account required.
 * Uses the app's same `word-token` class and `.word-popover` structure.
 */
function DemoWordToken({ display, defKey }: { display: string; defKey: string }) {
  const def = S6_DEFS[defKey]
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{
    top: number; left: number; arrowLeft: number; placement: 'above' | 'below'
  } | null>(null)
  const spanRef = useRef<HTMLSpanElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const releaseClaim = useRef<(() => void) | null>(null)

  const close = useCallback(() => {
    setOpen(false)
    setPos(null)
    releaseClaim.current?.()
    releaseClaim.current = null
  }, [])

  // Position the popover synchronously after portal mounts
  useLayoutEffect(() => {
    if (!open || !spanRef.current || !popRef.current) return
    const aRect = spanRef.current.getBoundingClientRect()
    const bRect = popRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const MARGIN = 8, GAP = 6, ARROW_PAD = 12, ARROW_HALF = 6
    const cx = aRect.left + aRect.width / 2
    const rawLeft = cx - bRect.width / 2
    const left = Math.max(MARGIN, Math.min(rawLeft, vw - bRect.width - MARGIN))
    const placement: 'above' | 'below' = aRect.top >= vh - aRect.bottom ? 'above' : 'below'
    const top = placement === 'above'
      ? aRect.top - bRect.height - GAP
      : aRect.bottom + GAP
    const arrowLeft = Math.max(ARROW_PAD, Math.min(cx - left, bRect.width - ARROW_PAD)) - ARROW_HALF
    setPos({ top, left, arrowLeft, placement })
  }, [open])

  // Outside click closes
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (spanRef.current?.contains(e.target as Node)) return
      if (popRef.current?.contains(e.target as Node)) return
      close()
    }
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [open, close])

  // Release claim on unmount
  useEffect(() => () => { releaseClaim.current?.() }, [])

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    if (open) { close(); return }
    releaseClaim.current?.()
    releaseClaim.current = claimPopover(close)
    setPos(null)
    setOpen(true)
  }

  if (!def) return <span>{display}</span>

  return (
    <span ref={spanRef} className="word-token" onClick={handleClick} role="button" tabIndex={0}>
      {display}
      {open && createPortal(
        <div
          ref={popRef}
          className={`word-popover word-popover-${pos?.placement ?? 'below'}`}
          style={{
            position: 'fixed',
            top: pos ? pos.top : -9999,
            left: pos ? pos.left : -9999,
            ['--arrow-left' as any]: `${pos?.arrowLeft ?? 0}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="word-popover-header">
            <span className="word-popover-lemma"><strong>{def.lemma}</strong></span>
            {def.cefr && (
              <span className={`word-popover-cefr cefr-${def.cefr.toLowerCase()}`}>{def.cefr}</span>
            )}
            <PlayBtn label={`Play ${def.lemma}`} />
          </div>
          <div className="word-popover-gloss">{def.gloss}</div>
          <div className="word-popover-example">
            <div className="example-de">{def.example_de}</div>
            <div className="example-en">{def.example_en}</div>
          </div>
          <div className="word-popover-footer">
            <button className="word-popover-learn-more" onClick={close}>Close</button>
          </div>
        </div>,
        document.body
      )}
    </span>
  )
}

/**
 * Tokenize text and replace known German words with DemoWordToken.
 * English words, punctuation, and names stay as plain strings.
 */
function demoGermanText(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  // Match German words including umlauts and compounds
  const wordRe = /([A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*)/g
  let last = 0
  let m: RegExpExecArray | null
  let keyIdx = 0
  while ((m = wordRe.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    const word = m[1]
    const lc = word.toLowerCase()
    if (S6_DEFS[lc]) {
      nodes.push(<DemoWordToken key={`${lc}-${keyIdx++}`} display={word} defKey={lc} />)
    } else {
      nodes.push(word)
    }
    last = wordRe.lastIndex
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/** s1: Iris says hello */
export function S1() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurn>
            <Para>Hi, I'm Iris! I'm ready to help you learn Deutsch. I can put together quizzes and flashcards for you right here, remember what words you need to work on, and help you learn conversational Deutsch like you would with a real conversation partner. Please tell me a little bit about what you know about Deutsch so far?</Para>
          </IrisTurn>
          <UserTurn>I'm completely new to it.</UserTurn>
          <IrisTurn>
            <Para>No problem at all — we'll start right from the beginning! Since you're just starting, I'll mix in plenty of English, and nudge you toward more Deutsch as you go. Let's learn a few friendly words first. Let's start with "hallo" — that just means "hello." Try saying it: hallo! And "tschüss" is a casual "bye" — it sounds like "chooss." Can you try those two out loud?</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterSpeaking />
    </div>
  )
}

/** s2: The first six words */
export function S2() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <UserTurn>Hallo and Tschüss.</UserTurn>
          <IrisTurn>
            <Para>Perfect, that sounded great! Now two polite ones: "danke" means "thank you," and "bitte" means "please" (and also "you're welcome"). Try saying: danke, bitte.</Para>
          </IrisTurn>
          <UserTurn>Danke, bitte.</UserTurn>
          <IrisTurn>
            <Para>Wunderbar! Last two easy ones: "ja" means "yes," and "nein" means "no." Give those a try!</Para>
          </IrisTurn>
          <UserTurn>Ja and nein.</UserTurn>
          <IrisTurn>
            <Para>Excellent! You've got your first six Deutsch words. Let me save those to your progress so we can practice them. Great! Let's do some flashcards to lock those in!</Para>
            <ToolBadge label="Flashcard" />
            <Para>Give those a try — just pick the English meaning for each word!</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s3: Flashcards in the chat */
export function S3() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurn>
            <Para>Give those a try — just pick the English meaning for each word!</Para>
          </IrisTurn>
          <IrisTurnNoPlay>
            <div className="fc-widget">
              <div className="fc-header">
                <span className="fc-header-title">Flashcards</span>
                <span className="fc-header-counter">3 / 6</span>
              </div>
              <div className="fc-word">hallo</div>
              <div className="fc-options">
                <button className="fc-option" onClick={() => {}}>thanks</button>
                <button className="fc-option" onClick={() => {}}>goodbye</button>
                <button className="fc-option fc-option-correct" onClick={() => {}}>hello</button>
                <button className="fc-option" onClick={() => {}}>please</button>
              </div>
            </div>
          </IrisTurnNoPlay>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s4: Six out of six */
export function S4() {
  const CheckIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5"/>
    </svg>
  )
  const fcWords = ['ja / yes', 'bitte / please', 'hallo / hello', 'tschüss / bye', 'nein / no', 'danke / thanks']
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <IrisTurnNoPlay>
            <div className="fc-widget fc-result">
              <div className="fc-score-wrap">
                <div className="fc-score-big">6 / 6</div>
                <div className="fc-score-sub">correct</div>
              </div>
              <div className="fc-result-rows">
                {fcWords.map((w, i) => {
                  const [de, en] = w.split(' / ')
                  return (
                    <div key={i} className="fc-result-row fc-result-row-ok">
                      <span className="fc-ic-wrap"><CheckIcon /></span>
                      <div className="fc-rt">
                        <div className="fc-row-line">
                          <span className="fc-result-word">{de}</span>
                          <span className="fc-result-meaning">{en}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="fc-actions">
                <button className="btn btn-md btn-ghost" onClick={() => {}}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                  Take again
                </button>
              </div>
            </div>
          </IrisTurnNoPlay>
          <IrisTurn>
            <Para>Perfect score — six out of six! You're off to a wonderful start. Super! Remember, you can start a quiz, do flashcards, or add words to your study list at any time just by asking me. Would you like to focus on learning the A1 words I have for you, or just chat?</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s5: Asking a question */
export function S5() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <UserTurn>How do I introduce myself?</UserTurn>
          <IrisTurn>
            <Para>Great question! The simplest way is: "Ich heiße..." followed by your name. "Ich" means "I," and "heiße" means "am called." So for example, "Ich heiße Iris." What's your name — try saying "Ich heiße..." with it!</Para>
          </IrisTurn>
          <UserTurn>Ich heiße Patrick.</UserTurn>
          <IrisTurn>
            <Para>Schön, dich kennenzulernen, Patrick! That means "nice to meet you." You can reply with "Freut mich!" — a short, friendly "pleased to meet you too." Want to try it?</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s6: Tap a word — every German word is tappable with a real definition */
export function S6() {
  const turn1 = 'Great question! The simplest way is: "Ich heiße..." followed by your name. "Ich" means "I," and "heiße" means "am called." So for example, "Ich heiße Iris." What\'s your name — try saying "Ich heiße..." with it!'
  const turn2 = 'Schön, dich kennenzulernen, Patrick! That means "nice to meet you." You can reply with "Freut mich!" — a short, friendly "pleased to meet you too." Want to try it?'
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <UserTurn>How do I introduce myself?</UserTurn>
          <IrisTurn>
            <Para>{demoGermanText(turn1)}</Para>
          </IrisTurn>
          <UserTurn>{demoGermanText('Ich heiße Patrick.')}</UserTurn>
          <IrisTurn>
            <Para>{demoGermanText(turn2)}</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}

/** s7: Word details overlay */
export function S7() {
  return (
    <div className="quiz-overlay word-study-overlay">
      <div className="quiz-topbar">
        <div className="quiz-topbar-inner">
          <span className="quiz-topbar-title">Word details</span>
          <button className="quiz-close-btn" aria-label="Close" onClick={() => {}}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
            </svg>
          </button>
        </div>
      </div>
      <div className="quiz-body word-study-body">
        {/* demo-scroll-wrap: single child target for CSS translateY animation.
            Replicates word-study-body flex layout so gap + margin-top:auto work. */}
        <div className="demo-scroll-wrap" style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
          <div className="word-study-title-row">
            <PlayBtn label="Play" />
            <h2 className="word-study-lemma">kennenlernen</h2>
            <span className="word-popover-cefr cefr-a1">A1</span>
          </div>
          <div className="word-study-gloss">to get to know, meet</div>
          <div className="word-study-tags">
            <span className="word-study-tag">separable verb</span>
            <span className="word-study-tag">regular weak verb</span>
            <span className="word-study-tag">Perfect with haben</span>
            <span className="word-study-tag">verb</span>
          </div>
          <div className="word-study-tabs">
            <button className="word-study-tab word-study-tab-active" onClick={() => {}}>Present</button>
            <button className="word-study-tab" onClick={() => {}}>Simple past</button>
            <button className="word-study-tab" onClick={() => {}}>Perfect</button>
          </div>
          <table className="word-study-table">
            <tbody>
              {[
                ['ich', 'lerne kennen'], ['du', 'lernst kennen'],
                ['er / sie / es', 'lernt kennen'], ['wir', 'lernen kennen'],
                ['ihr', 'lernt kennen'], ['sie / Sie', 'lernen kennen'],
              ].map(([lbl, form]) => (
                <tr key={lbl}>
                  <td className="word-study-label">{lbl}</td>
                  <td className="word-study-form">{form}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="word-study-tip">Separable verb: the prefix <em>kennen-</em> is separated in present tense and moves to the end of the clause.</div>
          <div className="word-study-examples">
            <div className="word-study-example-block">
              <em>Ich möchte deine Freunde kennenlernen.</em>
              <span className="word-study-example-en">I would like to get to know your friends.</span>
            </div>
            <div className="word-study-example-block">
              <em>Wir haben uns auf der Party kennengelernt.</em>
              <span className="word-study-example-en">We met each other at the party.</span>
            </div>
          </div>
          <div className="word-study-alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>
            </svg>
            Added "kennenlernen" to your study list. Iris will work it into your conversations.
          </div>
          <button className="word-study-add-btn word-study-add-btn-done" onClick={() => {}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5"/>
            </svg>
            {' '}On your study list
          </button>
        </div>
      </div>
    </div>
  )
}

/** s8: A sample dialogue */
export function S8() {
  return (
    <div className="app">
      <DemoAppHeader />
      <div className="scroll scroll-bottom">
        <div className="turns">
          <UserTurn>Can you give me an example of a back and forth between two people just meeting?</UserTurn>
          <IrisTurn>
            <Para>Sure! Here's a simple one:</Para>
            <Para translated>
              {`Anna: Hello! My name is Anna. What's your name?
Ben: Hello Anna! My name is Ben. Nice to meet you!
Anna: Nice to meet you too! Where are you from?
Ben: I'm from Berlin. And you?
Anna: I'm from Hamburg.`}
            </Para>
            <Para>So "wie heißt du" means "what's your name," and "woher kommst du" means "where are you from." Want to try one with me?</Para>
          </IrisTurn>
        </div>
      </div>
      <DemoFooterIdle />
    </div>
  )
}
