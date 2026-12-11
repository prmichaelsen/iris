import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  FlashcardMatchingAnswer,
  FlashcardMatchingCard,
  FlashcardMatchingWidget,
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  GeneratedQuizWidget,
  GenderPickAnswer,
  GenderPickWidget,
} from '../shared/types/widgets'
import {
  buildClientResults,
  computeQuizScore,
  QuizFullScreen,
  QuizResultsScreen,
} from './widgets/GeneratedQuiz'
import { FlashcardActive, FlashcardResult } from './FlashcardWidget'
import { GenderPickActive, GenderPickResult } from './widgets/GenderPick'
import { FullScreenTopBar } from './FullScreenTopBar'
import { WordStudyView } from './WordStudyView'
import type { WordDefinition } from './WordHoverText'

// ---- Types ----

interface VocabWord {
  lemma: string
  gloss: string
  pct: number
}

interface VocabData {
  weakest: VocabWord[]
  strongest: VocabWord[]
  due: VocabWord[]
  study: VocabWord[]
}

// ---- Words tab V2 types ----

interface LearningWord {
  lemma: string
  gloss: string
  pct: number
  is_due: boolean
  seen_count: number
  used_count: number
}

interface StudyWord {
  lemma: string
  gloss: string
  pct: number
}

interface SeenWord {
  lemma: string
  gloss: string
  pct: number
  seen_count: number
  used_count: number
}

interface ChapterData {
  id: number
  name: string
  gloss: string
  total: number
  seen: number
  practicing: number
  known: number
}

interface ChapterWord {
  lemma: string
  gloss: string
  pct: number
  is_due: boolean
  seen_count: number
  used_count: number
}

interface LevelData {
  total: number
  chapters: ChapterData[]
}

interface WordsTabData {
  due_count: number
  seen_total: number
  learning: LearningWord[]
  study_list: StudyWord[]
  seen: SeenWord[]
  levels: Record<string, LevelData>
}

type WordsPill = 'practice' | 'learning' | 'study' | 'seen' | 'level'
type PracticeFormat = 'quiz' | 'flashcard' | 'gender' | 'typed' | 'blank'

/** Backend returns cards with correct_index + correct_answer for grading. */
interface PracticeFlashcardCard extends FlashcardMatchingCard {
  correct_index: number
  correct_answer: string
}
interface PracticeFlashcardWidget extends FlashcardMatchingWidget {
  cards: PracticeFlashcardCard[]
}

/** Backend returns cards with correct_article for grading. */
interface PracticeGenderCard {
  card_id: string
  noun: string
  correct_article: 'der' | 'die' | 'das'
}
interface PracticeGenderWidget extends Omit<GenderPickWidget, 'cards'> {
  cards: PracticeGenderCard[]
}

type PracticeState =
  | { format: 'quiz'; phase: 'active'; widget: GeneratedQuizWidget }
  | { format: 'quiz'; phase: 'results'; widget: GeneratedQuizWidget; items: GeneratedQuizItemResult[]; score: number }
  | { format: 'flashcard'; phase: 'active'; widget: PracticeFlashcardWidget }
  | { format: 'flashcard'; phase: 'results'; widget: PracticeFlashcardWidget; cards: { card_id: string; word: string; correct_answer: string; correct_index: number; selected_index: number; correct: boolean }[]; score: number; total: number }
  | { format: 'gender'; phase: 'active'; widget: PracticeGenderWidget }
  | { format: 'gender'; phase: 'results'; widget: PracticeGenderWidget; cards: { card_id: string; noun: string; correct_article: 'der' | 'die' | 'das'; selected_article: 'der' | 'die' | 'das'; correct: boolean }[]; score: number; total: number }

interface CefrRow {
  cefr_level: string
  done: number
  total: number
  avg_accuracy: number | null
}

interface GrammarTopicRow {
  id: string
  slug: string
  title_en: string
  sort_order: number
  status: 'not_started' | 'in_progress' | 'completed'
  last_drill_score: number | null
}

export interface QuizRow {
  id: string
  topic: string | null
  title: string | null
  score_correct: number
  score_total: number
  completed_at: number
}

interface RegionRow {
  id: string
  name: string
  state: 'active' | 'completed' | 'unlocked' | 'locked'
}

interface ActiveQuestDetail {
  name: string
  char_name: string
  region_name: string
  rel_level: number
  conv_count: number
}

interface ProgressData {
  level: number
  xp_current: number
  xp_to_next: number
  words_due: number
  points_balance: number
  current_lesson: { cefr_level: string; theme: string | null; accuracy: number | null } | null
  active_quest: { name: string; char_name: string } | null
  badges: Array<{ skill: string; tier_num: number }>
  vocab: VocabData
  lessons?: {
    cefr_progress: CefrRow[]
    recent_quizzes: QuizRow[]
    grammar_topics?: GrammarTopicRow[]
  }
  world?: {
    regions: RegionRow[]
    active_quest: ActiveQuestDetail | null
    collectibles_count: number
    fotos_count: number
  }
}

interface ProgressPageProps {
  lang: string
  langName: string
  onClose: () => void
}

// ---- Helpers ----

function wordColor(pct: number): string {
  if (pct < 50) return '#c9734f'
  if (pct < 80) return '#d9b26a'
  return '#7fb08a'
}

const TIER_LABELS: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' }

function relativeTime(unixSec: number): string {
  const diff = Math.floor((Date.now() / 1000 - unixSec) / 86400)
  if (diff === 0) return 'today'
  if (diff === 1) return 'yesterday'
  if (diff < 7) return `${diff} days ago`
  if (diff < 14) return 'last week'
  return `${Math.floor(diff / 7)} weeks ago`
}

// ---- Component ----

export default function ProgressPage({ lang, langName, onClose }: ProgressPageProps) {
  const [data, setData] = useState<ProgressData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'overview' | 'words' | 'lessons' | 'world'>('overview')

  const isGerman = lang === 'deu'

  useEffect(() => {
    setLoading(true)
    setError(null)
    fetch(`/api/progress?language=${encodeURIComponent(lang)}`)
      .then((r) => r.json())
      .then((d: unknown) => { setData(d as ProgressData); setLoading(false) })
      .catch(() => { setError('Could not load progress.'); setLoading(false) })
  }, [lang])

  type TabId = 'overview' | 'words' | 'lessons' | 'world'
  const tabs: TabId[] = [
    'overview',
    'words',
    ...(isGerman ? (['lessons', 'world'] as TabId[]) : []),
  ]

  const tabLabels: Record<string, string> = {
    overview: 'Overview',
    words: 'Words',
    lessons: 'Lessons',
    world: 'World',
  }

  return (
    <div className="progress-page">
      <header className="progress-header">
        <div className="progress-header-inner">
          <button className="progress-back" aria-label="Back to chat" onClick={onClose}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span className="progress-title">Progress</span>
          {langName && <span className="progress-lang-pill">{langName}</span>}
        </div>
      </header>

      <nav className="progress-tabs" role="tablist">
        <div className="progress-tabs-inner">
          {tabs.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={`progress-tab${tab === t ? ' progress-tab-active' : ''}`}
              onClick={() => setTab(t)}
            >
              {tabLabels[t]}
            </button>
          ))}
        </div>
      </nav>

      <main className="progress-main">
        <div className="progress-main-inner">
          {loading && (
            <div className="progress-loading">Loading…</div>
          )}
          {!loading && error && (
            <div className="progress-empty">{error}</div>
          )}
          {!loading && !error && data && (
            <>
              {tab === 'overview' && <OverviewTab data={data} />}
              {tab === 'words' && (
                <WordsTabV2 lang={lang} />
              )}
              {tab === 'lessons' && data.lessons && (
                <LessonsTab lessons={data.lessons} />
              )}
              {tab === 'world' && data.world && (
                <WorldTab world={data.world} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

// ---- Overview Tab ----

function OverviewTab({ data }: { data: ProgressData }) {
  const xpPct = data.xp_to_next > 0
    ? Math.round((data.xp_current / data.xp_to_next) * 100)
    : 0

  return (
    <div className="progress-section-list">
      {/* Level + XP */}
      <div className="progress-card">
        <div className="progress-card-row">
          <span className="progress-card-label">LEVEL</span>
          <span className="progress-card-num">{data.level}</span>
          <span className="progress-card-spacer" />
          <span className="progress-card-sub">{data.xp_current} / {data.xp_to_next} XP</span>
        </div>
        <div className="progress-bar-track">
          <div className="progress-bar-fill" style={{ width: `${xpPct}%` }} />
        </div>
      </div>

      {/* Stats grid */}
      <div className="progress-grid">
        <div className="progress-stat">
          <div className="progress-stat-label">WORDS DUE</div>
          <div className="progress-stat-num">{data.words_due}</div>
          <div className="progress-stat-sub">review today</div>
        </div>
        {/* POINTS tile intentionally hidden — XP system replaces points */}
        {data.current_lesson && (
          <div className="progress-stat">
            <div className="progress-stat-label">CURRENT LESSON</div>
            <div className="progress-stat-num progress-stat-md">
              {data.current_lesson.cefr_level}
              {data.current_lesson.theme && ` · ${data.current_lesson.theme}`}
            </div>
            <div className="progress-stat-sub">
              {data.current_lesson.accuracy != null
                ? `${Math.round(data.current_lesson.accuracy * 100)}% accuracy`
                : 'in progress'}
            </div>
          </div>
        )}
        {data.active_quest && (
          <div className="progress-stat">
            <div className="progress-stat-label">ACTIVE QUEST</div>
            <div className="progress-stat-num progress-stat-md">{data.active_quest.name}</div>
            <div className="progress-stat-sub">with {data.active_quest.char_name}</div>
          </div>
        )}
      </div>

      {/* Badges */}
      {data.badges.length > 0 && (
        <div className="progress-section">
          <span className="progress-section-label">BADGES</span>
          <div className="progress-badges">
            {data.badges.map((b) => (
              <span key={b.skill} className="progress-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#e08a66"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="9" r="6" />
                  <path d="M8.5 14L7 22l5-3 5 3-1.5-8" />
                </svg>
                {b.skill} <span className="progress-badge-tier">{TIER_LABELS[b.tier_num] ?? b.tier_num}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Empty state: new user */}
      {data.level === 1 && data.xp_current === 0 && data.words_due === 0 && (
        <p className="progress-empty-hint">
          Start a conversation with Iris to begin tracking your progress.
        </p>
      )}
    </div>
  )
}

// ---- Words Tab V2 ----

const WORDS_PILLS: { id: WordsPill; label: string }[] = [
  { id: 'practice', label: 'Practice' },
  { id: 'learning', label: 'Learning' },
  { id: 'study',    label: 'Study list' },
  { id: 'seen',     label: 'Seen' },
  { id: 'level',    label: 'By level' },
]

export function WordsTabV2({ lang }: { lang: string }) {
  const [data, setData] = useState<WordsTabData | null>(null)
  const [loadingData, setLoadingData] = useState(true)
  const [pill, setPill] = useState<WordsPill>('practice')
  const pillRowRef = useRef<HTMLDivElement>(null)
  const [showLeft, setShowLeft] = useState(false)
  const [showRight, setShowRight] = useState(false)

  // Practice state
  const [practiceState, setPracticeState] = useState<PracticeState | null>(null)
  const [practiceLoading, setPracticeLoading] = useState(false)
  const [practiceError, setPracticeError] = useState<string | null>(null)
  // Which round we're on within a due-word session (each round = 12 words)
  const [practiceOffset, setPracticeOffset] = useState(0)

  // Sort / search for learning + seen tabs
  const [learnSort, setLearnSort] = useState<'revisit' | 'weakest' | 'strongest'>('revisit')
  const [seenSort, setSeenSort] = useState<'recent' | 'az'>('recent')
  const [seenQuery, setSeenQuery] = useState('')

  // By-level nav
  const [levelView, setLevelView] = useState<null | { cefr: string } | { cefr: string; chapter: ChapterData }>(null)
  const [chapterWords, setChapterWords] = useState<ChapterWord[] | 'loading' | null>(null)
  const prevChapterIdRef = useRef<number | null>(null)

  // Load chapter words when chapter detail is opened
  useEffect(() => {
    if (levelView && 'chapter' in levelView) {
      const chapterId = levelView.chapter.id
      if (prevChapterIdRef.current === chapterId) return
      prevChapterIdRef.current = chapterId
      setChapterWords('loading')
      fetch(`/api/progress/words/chapter?lesson_id=${chapterId}`, { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: unknown) => {
          const data = d as { words: ChapterWord[] } | null
          setChapterWords(data?.words ?? null)
        })
        .catch(() => setChapterWords(null))
    } else {
      prevChapterIdRef.current = null
    }
  }, [levelView])

  // Word detail overlay — opened by tapping any word row
  const [wordDetailDef, setWordDetailDef] = useState<WordDefinition | null>(null)
  const [wordLookupBusy, setWordLookupBusy] = useState(false)

  const openWord = useCallback(async (lemma: string, gloss: string) => {
    if (wordLookupBusy) return
    setWordLookupBusy(true)
    try {
      const r = await fetch(`/api/word?q=${encodeURIComponent(lemma)}&lang=de`, {
        credentials: 'same-origin',
      })
      if (r.ok) {
        const def = await r.json() as WordDefinition
        if (!def.error) { setWordDetailDef(def); return }
      }
    } catch { /* fall through */ }
    // Fallback: use minimal definition from row data
    setWordDetailDef({ lemma, article: null, gloss, cefr_level: null, example_de: null, example_en: null })
    setWordLookupBusy(false)
  }, [wordLookupBusy])

  // Clear lookupBusy when detail view opens
  useEffect(() => { if (wordDetailDef) setWordLookupBusy(false) }, [wordDetailDef])

  const updateCarets = useCallback(() => {
    const el = pillRowRef.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    setShowLeft(el.scrollLeft > 2)
    setShowRight(max > 2 && el.scrollLeft < max - 2)
  }, [])

  useEffect(() => {
    const el = pillRowRef.current
    if (!el) return
    updateCarets()
    el.addEventListener('scroll', updateCarets, { passive: true })
    return () => el.removeEventListener('scroll', updateCarets)
  }, [updateCarets])

  // Re-check carets when pill changes (row content width may shift)
  useEffect(() => { updateCarets() }, [pill, updateCarets])

  // Load words data when tab activates
  useEffect(() => {
    setLoadingData(true)
    fetch(`/api/progress/words?language=${encodeURIComponent(lang)}`)
      .then((r) => r.json())
      .then((d: unknown) => { setData(d as WordsTabData); setLoadingData(false) })
      .catch(() => setLoadingData(false))
  }, [lang])

  const scrollPills = (dir: -1 | 1) => {
    pillRowRef.current?.scrollBy({ left: dir * 140, behavior: 'smooth' })
  }

  // ---- Practice launch ----
  const startPractice = async (lemmas: string[], format: PracticeFormat) => {
    if (lemmas.length === 0) return
    setPracticeLoading(true)
    setPracticeError(null)
    try {
      const r = await fetch('/api/practice/words', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lemmas, format, language: lang, count: 12 }),
      })
      if (!r.ok) {
        if (r.status === 404) {
          setPracticeError("These words aren't in the vocabulary database yet. Try practicing from a chapter instead.")
        } else {
          setPracticeError('Could not load practice. Try again.')
        }
        return
      }
      const widget = await r.json()
      if (format === 'quiz' || format === 'typed' || format === 'blank') {
        const q = widget as GeneratedQuizWidget
        if (!Array.isArray(q.items) || q.items.length === 0) {
          setPracticeError("No practice items found for these words. Try a chapter instead.")
          return
        }
        setPracticeState({ format: 'quiz', phase: 'active', widget: q })
      } else if (format === 'flashcard') {
        const f = widget as PracticeFlashcardWidget
        if (!Array.isArray(f.cards) || f.cards.length === 0) {
          setPracticeError("No flashcard items found for these words. Try a chapter instead.")
          return
        }
        setPracticeState({ format: 'flashcard', phase: 'active', widget: f })
      } else {
        const g = widget as PracticeGenderWidget
        if (!Array.isArray(g.cards) || g.cards.length === 0) {
          setPracticeError("No gender items found for these words. Try a chapter instead.")
          return
        }
        setPracticeState({ format: 'gender', phase: 'active', widget: g })
      }
    } catch {
      setPracticeError('Could not load practice. Try again.')
    } finally {
      setPracticeLoading(false)
    }
  }

  // ---- Escape key / body lock for practice overlay ----
  useEffect(() => {
    if (!practiceState) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPracticeState(null) }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [practiceState])

  // ---- Render practice overlay ----
  if (practiceState) {
    if (practiceState.format === 'quiz') {
      if (practiceState.phase === 'results') {
        // "Keep going" appears when there are more due words beyond this round
        const dueTotal = data?.due_count ?? 0
        const nextOffset = practiceOffset + 12
        const remaining = dueTotal - nextOffset
        const keepGoingProps = remaining > 0 ? {
          onKeepGoing: () => {
            setPracticeOffset(nextOffset)
            startPractice(dueLemmas.slice(nextOffset, nextOffset + 12), 'quiz')
          },
          keepGoingLabel: `Keep going · ${remaining} more to revisit`,
        } : {}
        return createPortal(
          <QuizResultsScreen
            widget={practiceState.widget}
            items={practiceState.items}
            score={practiceState.score}
            total={practiceState.widget.items?.length ?? 0}
            onRetake={() => setPracticeState({ format: 'quiz', phase: 'active', widget: practiceState.widget })}
            onClose={() => { setPracticeState(null); setPracticeOffset(0) }}
            exitLabel="Back to words"
            {...keepGoingProps}
          />,
          document.body,
        )
      }
      return createPortal(
        <QuizFullScreen
          widget={practiceState.widget}
          initialIndex={0}
          onComplete={(answers: GeneratedQuizItemAnswer[]) => {
            const items = buildClientResults(practiceState.widget, answers)
            setPracticeState({ format: 'quiz', phase: 'results', widget: practiceState.widget, items, score: computeQuizScore(items) })
          }}
          onClose={() => setPracticeState(null)}
        />,
        document.body,
      )
    }

    if (practiceState.format === 'flashcard') {
      if (practiceState.phase === 'results') {
        return createPortal(
          <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Flashcard results">
            <FullScreenTopBar title="Flashcard results" onClose={() => setPracticeState(null)} closeLabel="Close" />
            <div className="quiz-body quiz-body-results">
              <div className="quiz-score-wrap">
                <div className="quiz-score-big">{practiceState.score}&thinsp;/&thinsp;{practiceState.total}</div>
              </div>
              <div className="quiz-result-actions">
                <button className="btn btn-md btn-primary" onClick={() => setPracticeState({ format: 'flashcard', phase: 'active', widget: practiceState.widget })}>Try again</button>
                <button className="btn btn-md btn-ghost" onClick={() => setPracticeState(null)}>Done</button>
              </div>
            </div>
          </div>,
          document.body,
        )
      }
      return createPortal(
        <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Flashcard practice">
          <FullScreenTopBar title="Flashcards" onClose={() => setPracticeState(null)} closeLabel="Close" />
          <div className="quiz-body">
            <FlashcardActive
              widget={practiceState.widget}
              onSubmit={(answers: FlashcardMatchingAnswer[]) => {
                const answerMap = new Map(answers.map((a) => [a.card_id, a.selected_index]))
                const cards = practiceState.widget.cards.map((c) => {
                  const sel = answerMap.get(c.card_id) ?? -1
                  return { card_id: c.card_id, word: c.word, correct_answer: c.correct_answer, correct_index: c.correct_index, selected_index: sel, correct: sel === c.correct_index }
                })
                const score = cards.filter((c) => c.correct).length
                setPracticeState({ format: 'flashcard', phase: 'results', widget: practiceState.widget, cards, score, total: cards.length })
              }}
              initialIndex={0}
            />
          </div>
        </div>,
        document.body,
      )
    }

    if (practiceState.format === 'gender') {
      if (practiceState.phase === 'results') {
        return createPortal(
          <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Gender practice results">
            <FullScreenTopBar title="Der / Die / Das results" onClose={() => setPracticeState(null)} closeLabel="Close" />
            <div className="quiz-body quiz-body-results">
              <div className="quiz-score-wrap">
                <div className="quiz-score-big">{practiceState.score}&thinsp;/&thinsp;{practiceState.total}</div>
              </div>
              <div className="quiz-result-actions">
                <button className="btn btn-md btn-primary" onClick={() => setPracticeState({ format: 'gender', phase: 'active', widget: practiceState.widget })}>Try again</button>
                <button className="btn btn-md btn-ghost" onClick={() => setPracticeState(null)}>Done</button>
              </div>
            </div>
          </div>,
          document.body,
        )
      }
      return createPortal(
        <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Der / Die / Das practice">
          <FullScreenTopBar title="Der / Die / Das" onClose={() => setPracticeState(null)} closeLabel="Close" />
          <div className="quiz-body">
            <GenderPickActive
              widget={practiceState.widget as unknown as GenderPickWidget}
              onSubmit={(answers: GenderPickAnswer[]) => {
                const answerMap = new Map(answers.map((a) => [a.card_id, a.selected_article]))
                const cards = practiceState.widget.cards.map((n) => {
                  const sel = answerMap.get(n.card_id) ?? 'der' as 'der' | 'die' | 'das'
                  return { card_id: n.card_id, noun: n.noun, correct_article: n.correct_article, selected_article: sel, correct: sel === n.correct_article }
                })
                const score = cards.filter((c) => c.correct).length
                setPracticeState({ format: 'gender', phase: 'results', widget: practiceState.widget, cards, score, total: cards.length })
              }}
            />
          </div>
        </div>,
        document.body,
      )
    }
  }

  // ---- Learning list (sorted) ----
  const learningWords: LearningWord[] = data?.learning ?? []
  const sortedLearning = [...learningWords].sort((a, b) => {
    if (learnSort === 'revisit') return (b.is_due ? 1 : 0) - (a.is_due ? 1 : 0) || a.pct - b.pct
    if (learnSort === 'weakest') return a.pct - b.pct
    return b.pct - a.pct
  })

  // ---- Seen list (filtered + sorted) ----
  const seenWords: SeenWord[] = data?.seen ?? []
  const filteredSeen = seenWords.filter((w) =>
    seenQuery === '' || w.lemma.toLowerCase().includes(seenQuery.toLowerCase()) || w.gloss.toLowerCase().includes(seenQuery.toLowerCase()),
  )
  const sortedSeen = [...filteredSeen].sort((a, b) =>
    seenSort === 'az' ? a.lemma.localeCompare(b.lemma) : b.seen_count - a.seen_count,
  )

  const dueCount = data?.due_count ?? 0
  const dueLemmas = learningWords.filter((w) => w.is_due).map((w) => w.lemma)

  return (
    <div className="progress-section-list">
      {/* ---- Word detail overlay ---- */}
      {wordDetailDef && (
        <WordStudyView
          def={wordDetailDef}
          language={lang}
          onClose={() => setWordDetailDef(null)}
        />
      )}

      {/* ---- Pill row ---- */}
      <div className="wtab-pill-wrap">
        {showLeft && (
          <button className="wtab-caret wtab-caret-l" aria-label="Scroll pills left" onClick={() => scrollPills(-1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
        )}
        <div className="wtab-pills" ref={pillRowRef} role="group" aria-label="Words sub-tabs">
          {WORDS_PILLS.map((p) => (
            <button
              key={p.id}
              aria-pressed={pill === p.id}
              className={`wtab-pill${pill === p.id ? ' wtab-pill-active' : ''}`}
              onClick={() => { setPill(p.id); setLevelView(null) }}
            >
              {p.id === 'practice' && dueCount > 0 ? `Practice · ${dueCount}` : p.label}
            </button>
          ))}
        </div>
        {showRight && (
          <button className="wtab-caret wtab-caret-r" aria-label="Scroll pills right" onClick={() => scrollPills(1)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
      </div>

      {/* ---- Loading ---- */}
      {loadingData && <div className="progress-loading">Loading…</div>}

      {/* ---- Practice pill ---- */}
      {!loadingData && pill === 'practice' && (() => {
        const weakestLemmas = [...learningWords].sort((a, b) => a.pct - b.pct).map((w) => w.lemma)
        const studyLemmas = (data?.study_list ?? []).map((w) => w.lemma)
        const recentLemmas = [...(data?.seen ?? [])].sort((a, b) => b.seen_count - a.seen_count).map((w) => w.lemma)
        const moreSections = [
          { label: 'Weakest words', desc: 'Your lowest mastery, whether or not it\'s time to revisit', lemmas: weakestLemmas },
          { label: 'Study list', desc: 'Every word you chose to learn', lemmas: studyLemmas },
          { label: 'Recently seen', desc: 'Words from your recent conversations', lemmas: recentLemmas },
        ]
        return (
          <div className="wtab-practice">
            {dueCount > 0 ? (
              <div className="wtab-due-card">
                <div className="wtab-due-count">{dueCount}</div>
                <div className="wtab-due-label">words to revisit</div>
                <button
                  className="btn btn-md btn-primary"
                  disabled={practiceLoading}
                  onClick={() => { setPracticeOffset(0); startPractice(dueLemmas.slice(0, 12), 'quiz') }}
                >
                  {practiceLoading ? 'Loading…' : 'Start quiz'}
                </button>
              </div>
            ) : (
              <p className="progress-empty-hint">
                You're all caught up — no words to revisit right now.
              </p>
            )}
            {dueLemmas.length > 0 && (
              <div className="wtab-alt-formats">
                <span className="wtab-alt-label">Also practice as:</span>
                <div className="wtab-alt-row">
                  <button
                    className="btn btn-md btn-ghost"
                    disabled={practiceLoading}
                    onClick={() => startPractice(dueLemmas.slice(0, 12), 'flashcard')}
                  >Flashcards</button>
                  <button
                    className="btn btn-md btn-ghost"
                    disabled={practiceLoading}
                    onClick={() => startPractice(dueLemmas.slice(0, 12), 'typed')}
                  >Type the meaning</button>
                  <button
                    className="btn btn-md btn-ghost"
                    disabled={practiceLoading}
                    onClick={() => startPractice(dueLemmas.slice(0, 12), 'blank')}
                  >Fill in the blank</button>
                  <button
                    className="btn btn-md btn-ghost"
                    disabled={practiceLoading}
                    onClick={() => startPractice(dueLemmas.slice(0, 12), 'gender')}
                  >Der / Die / Das</button>
                </div>
              </div>
            )}
            <div className="wtab-more-practice">
              <span className="wtab-alt-label">Practice more:</span>
              {moreSections.map((s) => (
                <button
                  key={s.label}
                  className="wtab-more-row"
                  disabled={practiceLoading || s.lemmas.length === 0}
                  onClick={() => startPractice(s.lemmas.slice(0, 12), 'quiz')}
                >
                  <div className="wtab-more-info">
                    <div className="wtab-more-name">{s.label}</div>
                    <div className="wtab-more-desc">{s.desc}</div>
                  </div>
                  <span className="wtab-more-count">{Math.min(s.lemmas.length, 12)} words</span>
                </button>
              ))}
              <button
                className="wtab-more-row"
                onClick={() => { setPill('level'); setLevelView(null) }}
              >
                <div className="wtab-more-info">
                  <div className="wtab-more-name">A chapter or level</div>
                  <div className="wtab-more-desc">Pick one in By level</div>
                </div>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a39b8e" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </button>
            </div>
            {practiceError && (
              <p className="progress-empty-hint" style={{ marginTop: 8 }}>{practiceError}</p>
            )}
          </div>
        )
      })()}

      {/* ---- Learning pill ---- */}
      {!loadingData && pill === 'learning' && (
        <div className="wtab-list-section">
          <div className="wtab-sort-row" role="group" aria-label="Sort learning words">
            {(['revisit', 'weakest', 'strongest'] as const).map((s) => (
              <button key={s} className={`wtab-sort-btn${learnSort === s ? ' wtab-sort-btn-active' : ''}`} onClick={() => setLearnSort(s)}>
                {s === 'revisit' ? 'Revisit first' : s === 'weakest' ? 'Weakest' : 'Strongest'}
              </button>
            ))}
          </div>
          {sortedLearning.length === 0 ? (
            <p className="progress-empty-hint">No words in learning yet — start a conversation with Iris.</p>
          ) : sortedLearning.map((w) => (
            <button
              key={w.lemma}
              className="progress-word-row progress-word-row-btn"
              aria-label={`View details: ${w.lemma}`}
              onClick={() => openWord(w.lemma, w.gloss)}
            >
              <div className="progress-word-info">
                <div className="progress-word-lemma">{w.lemma}</div>
                {w.gloss && <div className="progress-word-gloss">{w.gloss}</div>}
                <div className="wtab-word-counts">seen {w.seen_count}× · used {w.used_count}×</div>
              </div>
              <div className="progress-word-bar-wrap">
                <span className="progress-word-pct">{w.pct}%</span>
                <div className="progress-word-bar-track">
                  <div className="progress-word-bar-fill" style={{ width: `${w.pct}%`, background: wordColor(w.pct) }} />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* ---- Study list pill ---- */}
      {!loadingData && pill === 'study' && (
        <div className="wtab-list-section">
          {(data?.study_list ?? []).length === 0 ? (
            <p className="progress-empty-hint">Ask Iris to add words to your study list.</p>
          ) : (data?.study_list ?? []).map((w) => (
            <button
              key={w.lemma}
              className="progress-word-row progress-word-row-btn"
              aria-label={`View details: ${w.lemma}`}
              onClick={() => openWord(w.lemma, w.gloss)}
            >
              <div className="progress-word-info">
                <div className="progress-word-lemma">{w.lemma}</div>
                {w.gloss && <div className="progress-word-gloss">{w.gloss}</div>}
              </div>
              <div className="progress-word-bar-wrap">
                <span className="progress-word-pct">{w.pct}%</span>
                <div className="progress-word-bar-track">
                  <div className="progress-word-bar-fill" style={{ width: `${w.pct}%`, background: wordColor(w.pct) }} />
                </div>
              </div>
            </button>
          ))}
          {(data?.study_list ?? []).length > 0 && (
            <div style={{ padding: '12px 0 4px' }}>
              <button
                className="btn btn-md btn-ghost"
                disabled={practiceLoading}
                onClick={() => startPractice((data?.study_list ?? []).map((w) => w.lemma).slice(0, 12), 'quiz')}
              >Practice study list</button>
              {practiceError && (
                <p className="progress-empty-hint" style={{ marginTop: 8 }}>{practiceError}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---- Seen pill ---- */}
      {!loadingData && pill === 'seen' && (
        <div className="wtab-list-section">
          <div className="wtab-seen-header">
            <div className="wtab-seen-count-card">
              <span className="wtab-seen-num">{data?.seen_total ?? seenWords.length}</span>
              <span className="wtab-seen-label">Words seen</span>
            </div>
            <div className="wtab-seen-controls">
              <input
                className="wtab-search"
                type="search"
                placeholder="Search…"
                value={seenQuery}
                onChange={(e) => setSeenQuery(e.target.value)}
                aria-label="Search words"
                style={{ fontSize: '16px' }}
              />
              <div className="wtab-sort-row" role="group" aria-label="Sort seen words">
                {(['recent', 'az'] as const).map((s) => (
                  <button key={s} className={`wtab-sort-btn${seenSort === s ? ' wtab-sort-btn-active' : ''}`} onClick={() => setSeenSort(s)}>
                    {s === 'recent' ? 'Most heard' : 'A–Z'}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {sortedSeen.length === 0 ? (
            <p className="progress-empty-hint">No words seen yet — start a conversation with Iris.</p>
          ) : sortedSeen.map((w) => (
            <button
              key={w.lemma}
              className="progress-word-row progress-word-row-btn"
              aria-label={`View details: ${w.lemma}`}
              onClick={() => openWord(w.lemma, w.gloss)}
            >
              <div className="progress-word-info">
                <div className="progress-word-lemma">{w.lemma}</div>
                {w.gloss && <div className="progress-word-gloss">{w.gloss}</div>}
                <div className="wtab-word-counts">seen {w.seen_count}× · used {w.used_count}×</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* ---- By level pill ---- */}
      {!loadingData && pill === 'level' && (() => {
        const levels = data?.levels ?? {}
        const cefrOrder = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
        const orderedKeys = cefrOrder.filter((k) => k in levels)

        // Chapter detail view
        if (levelView && 'chapter' in levelView) {
          const { chapter } = levelView
          const cwList = Array.isArray(chapterWords) ? chapterWords : []
          const chapterLemmas = cwList.map((w) => w.lemma)
          return (
            <div className="wtab-level-section">
              <button className="wtab-back-btn" onClick={() => setLevelView({ cefr: levelView.cefr })}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                {levelView.cefr} chapters
              </button>
              <div className="wtab-chapter-header">
                <div className="wtab-chapter-name">{chapter.name}</div>
                {chapter.gloss && <div className="progress-word-gloss">{chapter.gloss}</div>}
              </div>
              <div className="wtab-chapter-stats">
                <span className="wtab-cstat"><span className="wtab-cstat-num">{chapter.total}</span><span className="wtab-cstat-label">total</span></span>
                <span className="wtab-cstat"><span className="wtab-cstat-num">{chapter.seen}</span><span className="wtab-cstat-label">seen</span></span>
                <span className="wtab-cstat"><span className="wtab-cstat-num">{chapter.practicing}</span><span className="wtab-cstat-label">practicing</span></span>
                <span className="wtab-cstat"><span className="wtab-cstat-num">{chapter.known}</span><span className="wtab-cstat-label">known</span></span>
              </div>
              {chapterLemmas.length > 0 && (
                <div style={{ padding: '8px 0 4px' }}>
                  <button
                    className="btn btn-md btn-primary"
                    disabled={practiceLoading}
                    onClick={() => startPractice(chapterLemmas.slice(0, 12), 'quiz')}
                  >Practice this chapter</button>
                </div>
              )}
              {chapterWords === 'loading' && (
                <div className="progress-loading" style={{ padding: '8px 0' }}>Loading words…</div>
              )}
              {Array.isArray(chapterWords) && cwList.map((w) => (
                <button
                  key={w.lemma}
                  className={`progress-word-row progress-word-row-btn${w.is_due ? ' wtab-word-due' : ''}`}
                  aria-label={`View details: ${w.lemma}`}
                  onClick={() => openWord(w.lemma, w.gloss)}
                >
                  <div className="progress-word-info">
                    <div className="progress-word-lemma">{w.lemma}</div>
                    {w.gloss && <div className="progress-word-gloss">{w.gloss}</div>}
                    {(w.seen_count > 0 || w.used_count > 0) && (
                      <div className="wtab-word-counts">seen {w.seen_count}× · used {w.used_count}×</div>
                    )}
                  </div>
                  <div className="progress-word-bar-wrap">
                    {w.is_due && <span className="wtab-revisit-badge">revisit</span>}
                    {w.pct > 0 && <span className="progress-word-pct">{w.pct}%</span>}
                    {w.pct > 0 && (
                      <div className="progress-word-bar-track">
                        <div className="progress-word-bar-fill" style={{ width: `${w.pct}%`, background: wordColor(w.pct) }} />
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )
        }

        // Level chapter list
        if (levelView && 'cefr' in levelView) {
          const levelData = levels[levelView.cefr]
          const chapters = levelData?.chapters ?? []
          return (
            <div className="wtab-level-section">
              <button className="wtab-back-btn" onClick={() => setLevelView(null)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                All levels
              </button>
              <div className="wtab-level-badge">{levelView.cefr}</div>
              {chapters.length === 0 ? (
                <p className="progress-empty-hint">No chapters yet at this level.</p>
              ) : chapters.map((ch) => {
                const masteredPct = ch.total > 0 ? Math.min(100, Math.round((ch.known / ch.total) * 100)) : 0
                const seenNotMasteredPct = ch.total > 0 ? Math.min(100 - masteredPct, Math.round((Math.max(0, ch.seen - ch.known) / ch.total) * 100)) : 0
                return (
                  <button key={ch.id} className="wtab-chapter-row" onClick={() => setLevelView({ cefr: levelView.cefr, chapter: ch })}>
                    <div className="wtab-chapter-info">
                      <div className="progress-word-lemma">{ch.name}</div>
                      {ch.gloss && <div className="progress-word-gloss">{ch.gloss}</div>}
                      <div className="wtab-chapter-progress-row">
                        <div className="progress-word-bar-track" style={{ display: 'flex' }}>
                          <div style={{ width: `${masteredPct}%`, height: '100%', background: '#7fb08a', flexShrink: 0 }} />
                          <div style={{ width: `${seenNotMasteredPct}%`, height: '100%', background: '#c9b898', flexShrink: 0 }} />
                        </div>
                        <span className="progress-word-pct" style={{ minWidth: 80 }}>{ch.seen} of {ch.total} seen</span>
                      </div>
                      {ch.known > 0 && <div className="wtab-word-counts">{ch.known} mastered</div>}
                    </div>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a39b8e" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                )
              })}
            </div>
          )
        }

        // Top-level CEFR list
        return (
          <div className="wtab-level-section">
            {orderedKeys.length === 0 ? (
              <p className="progress-empty-hint">No vocabulary levels loaded yet.</p>
            ) : orderedKeys.map((cefr) => {
              const lv = levels[cefr]
              const lvSeen   = lv.chapters.reduce((s, c) => s + c.seen, 0)
              const lvKnown  = lv.chapters.reduce((s, c) => s + c.known, 0)
              const masteredPct        = lv.total > 0 ? Math.min(100, Math.round((lvKnown / lv.total) * 100)) : 0
              const seenNotMasteredPct = lv.total > 0 ? Math.min(100 - masteredPct, Math.round((Math.max(0, lvSeen - lvKnown) / lv.total) * 100)) : 0
              return (
                <button key={cefr} className="wtab-level-row" onClick={() => setLevelView({ cefr })}>
                  <div className="wtab-level-cefr">{cefr}</div>
                  <div className="wtab-level-info">
                    <div className="wtab-chapter-progress-row">
                      <div className="progress-word-bar-track" style={{ display: 'flex' }}>
                        <div style={{ width: `${masteredPct}%`, height: '100%', background: '#7fb08a', flexShrink: 0 }} />
                        <div style={{ width: `${seenNotMasteredPct}%`, height: '100%', background: '#c9b898', flexShrink: 0 }} />
                      </div>
                      <span className="progress-word-pct" style={{ minWidth: 80 }}>{lvSeen} of {lv.total} seen</span>
                    </div>
                    <span className="wtab-level-chapters">{lvKnown > 0 ? `${lvKnown} mastered · ` : ''}{lv.chapters.length} chapters</span>
                  </div>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a39b8e" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              )
            })}
          </div>
        )
      })()}
    </div>
  )
}

// ---- Past Quiz Results View ----

interface PastQuizData {
  attempt: {
    id: string
    language: string
    topic: string | null
    title: string | null
    cefr_level: string | null
    score_correct: number
    score_total: number
    completed_at: number
  }
  items: GeneratedQuizItemResult[] | null
}

/** Strip user answers from past results to produce fresh retake items. */
function resultsToItems(results: GeneratedQuizItemResult[]): GeneratedQuizItem[] {
  return results.map((r): GeneratedQuizItem => {
    if (r.kind === 'multiple-choice') {
      return { item_id: r.item_id, kind: 'multiple-choice', prompt: r.prompt, options: r.options, correct_index: r.correct_index }
    }
    if (r.kind === 'fill-blank') {
      return { item_id: r.item_id, kind: 'fill-blank', sentence: r.sentence, expected: r.expected }
    }
    if (r.kind === 'gender-pick') {
      return { item_id: r.item_id, kind: 'gender-pick', noun: r.noun, correct_article: r.correct_article }
    }
    if (r.kind === 'translate') {
      return { item_id: r.item_id, kind: 'translate', direction: r.direction, source: r.source, reference: r.reference }
    }
    return { item_id: r.item_id, kind: 'freeform', prompt: r.prompt, expected: r.expected }
  })
}

export function PastQuizResultsView({
  quizId,
  displayTitle,
  score,
  total,
  onClose,
}: {
  quizId: string
  displayTitle: string
  score: number
  total: number
  onClose: () => void
}) {
  const [data, setData] = useState<PastQuizData | null>(null)
  const [loading, setLoading] = useState(true)
  // Retake state: null = not retaking; array = retake items loaded
  const [retakeItems, setRetakeItems] = useState<GeneratedQuizItem[] | null>(null)
  const [retakeResults, setRetakeResults] = useState<{ items: GeneratedQuizItemResult[]; score: number } | null>(null)
  const overlayRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/quizzes/${encodeURIComponent(quizId)}`)
      .then((r) => r.json())
      .then((d: unknown) => { setData(d as PastQuizData); setLoading(false) })
      .catch(() => setLoading(false))
  }, [quizId])

  // Escape key — always close back to Lessons
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // Lock body scroll
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // --- Retake in progress ---
  if (retakeItems) {
    const retakeTitle = data?.attempt.title ?? data?.attempt.topic ?? displayTitle
    const retakeCefr = data?.attempt.cefr_level ?? 'A2'
    const retakeWidget: GeneratedQuizWidget = {
      type: 'generated-quiz',
      widget_id: `${quizId}-retake`,
      title: retakeTitle,
      cefr_level: retakeCefr,
      items: retakeItems,
    }

    // Retake finished — show results screen
    if (retakeResults) {
      const startAnotherRetake = () => setRetakeResults(null)
      return (
        <QuizResultsScreen
          widget={retakeWidget}
          items={retakeResults.items}
          score={retakeResults.score}
          total={retakeItems.length}
          onRetake={startAnotherRetake}
          onClose={onClose}
        />
      )
    }

    // Retake quiz active
    const handleRetakeComplete = (answers: GeneratedQuizItemAnswer[]) => {
      const results = buildClientResults(retakeWidget, answers)
      setRetakeResults({ items: results, score: computeQuizScore(results) })
    }
    return (
      <QuizFullScreen
        widget={retakeWidget}
        initialIndex={0}
        onComplete={handleRetakeComplete}
        onClose={() => onClose()}
      />
    )
  }

  // --- Past results view ---

  // If we have items, delegate to the full QuizResultsScreen.
  if (!loading && data?.items && data.items.length > 0) {
    const widget: GeneratedQuizWidget = {
      type: 'generated-quiz',
      widget_id: quizId,
      title: data.attempt.title ?? data.attempt.topic ?? displayTitle,
      cefr_level: data.attempt.cefr_level ?? 'A2',
      items: [],  // not needed for results display
    }
    const startRetake = () => setRetakeItems(resultsToItems(data.items!))
    return (
      <QuizResultsScreen
        widget={widget}
        items={data.items}
        score={data.attempt.score_correct}
        total={data.attempt.score_total}
        onRetake={startRetake}
        onClose={onClose}
      />
    )
  }

  // Fallback: score-only overlay for old quizzes (no items_json).
  const overlay = (
    <div
      ref={overlayRef}
      className="quiz-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Past quiz: ${displayTitle}`}
      tabIndex={-1}
    >
      <FullScreenTopBar title={displayTitle} onClose={onClose} closeLabel="Close quiz" />
      <div className="quiz-body quiz-body-results">
        {loading ? (
          <div className="quiz-score-wrap">
            <div className="quiz-score-big" aria-label="Loading">&nbsp;</div>
          </div>
        ) : (
          <div className="quiz-score-wrap">
            <div
              className="quiz-score-big"
              tabIndex={-1}
              aria-label={`Score: ${score} out of ${total}`}
            >
              {score}&thinsp;/&thinsp;{total}
            </div>
            <div className="quiz-score-sub">No detailed breakdown available</div>
          </div>
        )}
        <div className="quiz-result-actions">
          <button className="btn btn-md btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
  return createPortal(overlay, document.body)
}

// ---- Grammar Section (within Lessons Tab) ----

function GrammarStatusIcon({ status }: { status: GrammarTopicRow['status'] }) {
  if (status === 'completed') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
        stroke="var(--accent, #7fb08a)" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-label="Completed">
        <circle cx="12" cy="12" r="10" />
        <path d="M8 12l3 3 5-5" />
      </svg>
    )
  }
  if (status === 'in_progress') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
        stroke="var(--iris-orange, #c9734f)" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-label="In progress">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 8v4l2 2" />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="var(--muted)" strokeWidth="1.5"
      strokeLinecap="round" aria-label="Not started">
      <circle cx="12" cy="12" r="10" />
    </svg>
  )
}

function GrammarSection({ topics }: { topics: GrammarTopicRow[] }) {
  if (topics.length === 0) return null
  return (
    <>
      <span className="progress-section-label" style={{ paddingTop: '4px' }}>
        GRAMMAR
      </span>
      {topics.map((topic) => (
        <div key={topic.id} className="progress-grammar-row">
          <span className="progress-grammar-num">{topic.sort_order}.</span>
          <span className="progress-grammar-title">{topic.title_en}</span>
          <span className="progress-grammar-spacer" />
          {topic.status === 'completed' && topic.last_drill_score != null && (
            <span className="progress-grammar-score">
              {Math.round(topic.last_drill_score * 100)}%
            </span>
          )}
          <GrammarStatusIcon status={topic.status} />
        </div>
      ))}
    </>
  )
}

// ---- Lessons Tab ----

export function LessonsTab({
  lessons,
}: {
  lessons: { cefr_progress: CefrRow[]; recent_quizzes: QuizRow[]; grammar_topics?: GrammarTopicRow[] }
}) {
  const [openQuizId, setOpenQuizId] = useState<string | null>(null)
  const openQuiz = openQuizId ? lessons.recent_quizzes.find((q) => q.id === openQuizId) : null

  return (
    <div className="progress-section-list">
      {openQuiz && (
        <PastQuizResultsView
          quizId={openQuiz.id}
          displayTitle={openQuiz.title ?? openQuiz.topic ?? 'Quiz'}
          score={openQuiz.score_correct}
          total={openQuiz.score_total}
          onClose={() => setOpenQuizId(null)}
        />
      )}

      {lessons.cefr_progress.length === 0 ? (
        <p className="progress-empty-hint">
          Complete lessons with Iris to track your CEFR progress.
        </p>
      ) : (
        lessons.cefr_progress.map((row) => {
          const pct = row.total > 0 ? Math.round((row.done / row.total) * 100) : 0
          return (
            <div key={row.cefr_level} className="progress-card">
              <div className="progress-card-row">
                <span className="progress-card-num progress-card-cefr">{row.cefr_level}</span>
                <span className="progress-card-sub">
                  {row.done} of {row.total} lessons
                </span>
                <span className="progress-card-spacer" />
                {row.avg_accuracy != null && (
                  <span className="progress-card-acc">
                    {Math.round(row.avg_accuracy * 100)}%
                  </span>
                )}
              </div>
              <div className="progress-bar-track">
                <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )
        })
      )}

      {lessons.recent_quizzes.length > 0 && (
        <>
          <span className="progress-section-label" style={{ paddingTop: '4px' }}>
            RECENT QUIZZES
          </span>
          {lessons.recent_quizzes.map((q) => (
            <button
              key={q.id}
              className="progress-quiz-row"
              onClick={() => setOpenQuizId(q.id)}
              aria-label={`View results: ${q.title ?? q.topic ?? 'Quiz'}`}
            >
              <div className="progress-quiz-info">
                <div className="progress-quiz-title">{q.title ?? q.topic ?? 'Quiz'}</div>
                <div className="progress-quiz-when">{relativeTime(q.completed_at)}</div>
              </div>
              <span className="progress-quiz-score">
                {q.score_correct}/{q.score_total}
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a39b8e"
                strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ))}
        </>
      )}

      {lessons.grammar_topics && lessons.grammar_topics.length > 0 && (
        <GrammarSection topics={lessons.grammar_topics} />
      )}

      {lessons.cefr_progress.length === 0 && lessons.recent_quizzes.length === 0
        && (!lessons.grammar_topics || lessons.grammar_topics.length === 0) && (
        <p className="progress-empty-hint">Ask Iris to run a quiz to start tracking lessons.</p>
      )}
    </div>
  )
}

// ---- World Tab ----

const REGION_STATE_LABEL: Record<string, string> = {
  active: 'Active',
  completed: 'Completed',
  unlocked: 'Unlocked',
  locked: 'Locked',
}

function WorldTab({
  world,
}: {
  world: {
    regions: RegionRow[]
    active_quest: ActiveQuestDetail | null
    collectibles_count: number
    fotos_count: number
  }
}) {
  return (
    <div className="progress-section-list">
      {/* Regions grid */}
      {world.regions.length === 0 ? (
        <p className="progress-empty-hint">
          Complete quests to unlock German regions.
        </p>
      ) : (
        <div className="progress-regions" aria-label="Region map">
          {world.regions.map((r) => (
            <div
              key={r.id}
              className={`progress-region progress-region-${r.state}`}
            >
              <span className="progress-region-name">{r.name}</span>
              <span className="progress-region-state">{REGION_STATE_LABEL[r.state]}</span>
            </div>
          ))}
        </div>
      )}

      {/* Active quest */}
      {world.active_quest && (
        <div className="progress-active-quest">
          <span className="progress-section-label">
            {world.active_quest.region_name.toUpperCase()} · ACTIVE QUEST
          </span>
          <span className="progress-aq-name">
            {world.active_quest.name} with {world.active_quest.char_name}
          </span>
          <span className="progress-aq-rel">
            Relationship with {world.active_quest.char_name}: level{' '}
            {world.active_quest.rel_level} ·{' '}
            {world.active_quest.conv_count} conversations
          </span>
        </div>
      )}

      {/* Collection */}
      {(world.collectibles_count > 0 || world.fotos_count > 0) && (
        <>
          <span className="progress-section-label">COLLECTION</span>
          <div className="progress-collect-grid">
            {Array.from({ length: Math.min(world.collectibles_count + world.fotos_count, 8) }).map((_, i) => (
              <span key={i} className="progress-collect-item" />
            ))}
          </div>
        </>
      )}

      {world.regions.length === 0 && !world.active_quest && (
        <p className="progress-empty-hint">
          Start a Berlin quest to explore the world map.
        </p>
      )}
    </div>
  )
}
