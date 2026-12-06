import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  GeneratedQuizWidget,
} from '../shared/types/widgets'
import {
  buildClientResults,
  computeQuizScore,
  QuizFullScreen,
  QuizResultsScreen,
} from './widgets/GeneratedQuiz'
import { FullScreenTopBar } from './FullScreenTopBar'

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

interface CefrRow {
  cefr_level: string
  done: number
  total: number
  avg_accuracy: number | null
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
  const [wordTab, setWordTab] = useState<'weakest' | 'strongest' | 'due' | 'study'>('weakest')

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
                <WordsTab
                  vocab={data.vocab}
                  wordTab={wordTab}
                  onWordTab={setWordTab}
                />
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
        <div className="progress-stat">
          <div className="progress-stat-label">POINTS</div>
          <div className="progress-stat-num">
            {data.points_balance > 0
              ? data.points_balance.toLocaleString()
              : '—'}
          </div>
          <div className="progress-stat-sub">balance</div>
        </div>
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

// ---- Words Tab ----

const WORD_TABS = [
  { id: 'weakest', label: 'Weakest' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'due', label: 'Due' },
  { id: 'study', label: 'Study list' },
] as const

function WordsTab({
  vocab,
  wordTab,
  onWordTab,
}: {
  vocab: VocabData
  wordTab: 'weakest' | 'strongest' | 'due' | 'study'
  onWordTab: (t: 'weakest' | 'strongest' | 'due' | 'study') => void
}) {
  const words = vocab[wordTab]

  return (
    <div className="progress-section-list">
      <div className="progress-word-tabs" role="group" aria-label="Word list">
        {WORD_TABS.map((t) => (
          <button
            key={t.id}
            aria-pressed={wordTab === t.id}
            className={`progress-word-tab${wordTab === t.id ? ' progress-word-tab-active' : ''}`}
            onClick={() => onWordTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {words.length === 0 ? (
        <p className="progress-empty-hint">
          {wordTab === 'study'
            ? 'Ask Iris to add words to your study list.'
            : 'No words yet — start a conversation to build your vocabulary.'}
        </p>
      ) : (
        words.map((w) => (
          <div key={w.lemma} className="progress-word-row">
            <div className="progress-word-info">
              <div className="progress-word-lemma">{w.lemma}</div>
              {w.gloss && <div className="progress-word-gloss">{w.gloss}</div>}
            </div>
            <div className="progress-word-bar-wrap">
              <span className="progress-word-pct">{w.pct}%</span>
              <div className="progress-word-bar-track">
                <div
                  className="progress-word-bar-fill"
                  style={{ width: `${w.pct}%`, background: wordColor(w.pct) }}
                />
              </div>
            </div>
          </div>
        ))
      )}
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
          <button className="quiz-action-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
  return createPortal(overlay, document.body)
}

// ---- Lessons Tab ----

export function LessonsTab({
  lessons,
}: {
  lessons: { cefr_progress: CefrRow[]; recent_quizzes: QuizRow[] }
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

      {lessons.cefr_progress.length === 0 && lessons.recent_quizzes.length === 0 && (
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
