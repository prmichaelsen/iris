/**
 * HelpPage — in-app help centre.
 *
 * Loaded from the ⋯ main menu. Displays help entries fetched from
 * /api/help (server-filtered by weblab). Supports:
 *   - Text search (word-prefix matching, filters as you type)
 *   - Category filter pills (one at a time; tap active pill to clear)
 *   - Grouped view (no filter: cards under section headings)
 *   - Flat view (search or pill active: each card shows its category)
 *   - Open button: opens the named page (Progress, Letters, etc.)
 *   - Start button: closes Help and asks Iris to begin the activity
 *
 * Reuses .wtab-search, .wtab-pill, .wtab-pill-active from the
 * Words tab; adds .help-* classes for Help-specific layout.
 */

import { useEffect, useRef, useState } from 'react'
import type { HelpEntry } from '../worker/help'
import { InlineSpinner } from './InlineSpinner'

export type HelpOpenTarget =
  | 'progress'
  | 'letters'
  | 'memories'
  | 'billing'
  | 'report'
  | 'feedback'

interface HelpPageProps {
  onClose: () => void
  /** Called when the user taps Start on a gated or ungated activity. */
  onHelpStart: (slug: string, title: string) => void
  /** Called when the user taps Open <X>. HelpPage closes and the target opens. */
  onOpenTarget: (target: HelpOpenTarget) => void
}

const CATEGORIES = [
  'Talking with Iris',
  'Practice',
  'Your progress',
  'Your account',
] as const

/** Word-prefix search: every query word must prefix at least one haystack word. */
export function matchesQuery(entry: HelpEntry, query: string): boolean {
  if (!query) return true
  const hay =
    `${entry.title} ${entry.description} ${entry.body} ${entry.keywords ?? ''}`
      .toLowerCase()
  const hayWords = hay.split(/[^a-zÀ-ſ0-9]+/)
  const qWords = query.toLowerCase().split(/\s+/).filter(Boolean)
  return qWords.every((qw) => hayWords.some((hw) => hw.startsWith(qw)))
}

export default function HelpPage({
  onClose,
  onHelpStart,
  onOpenTarget,
}: HelpPageProps) {
  const [entries, setEntries] = useState<HelpEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    fetch('/api/help')
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load help entries')
        return r.json() as Promise<{ entries: HelpEntry[] }>
      })
      .then((d) => setEntries(d.entries))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  // Escape closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const isFiltered = !!query || activeCategory !== null

  const filtered = entries.filter(
    (e) =>
      (activeCategory === null || e.category === activeCategory) &&
      matchesQuery(e, query),
  )

  function handleStart(entry: HelpEntry) {
    onClose()
    onHelpStart(entry.slug, entry.title)
  }

  function handleOpen(target: string) {
    onClose()
    onOpenTarget(target as HelpOpenTarget)
  }

  function toggleCategory(cat: string) {
    setActiveCategory((prev) => (prev === cat ? null : cat))
  }

  return (
    <div className="quiz-overlay" role="dialog" aria-modal="true" aria-label="Help">
      {/* Top bar */}
      <div className="quiz-topbar">
        <div className="quiz-topbar-inner">
          <span className="quiz-topbar-title">Help</span>
          <button
            className="quiz-close-btn"
            aria-label="Close Help"
            onClick={onClose}
          >
            {/* x icon */}
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="help-scroll">

        {/* Search */}
        <div className="help-search-wrap">
          <input
            ref={searchRef}
            type="search"
            className="wtab-search"
            placeholder="Search help"
            aria-label="Search help"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="help-search"
          />
          {query && (
            <button
              className="help-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                searchRef.current?.focus()
              }}
            >
              {/* x icon */}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Category pills */}
        <div className="wtab-pill-wrap">
          <div className="wtab-pills" role="group" aria-label="Filter by category">
            {CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat
              return (
                <button
                  key={cat}
                  className={`wtab-pill${isActive ? ' wtab-pill-active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => toggleCategory(cat)}
                  data-testid={`help-pill-${cat.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  {cat.replace('Talking with Iris', 'Talking')}
                </button>
              )
            })}
          </div>
        </div>

        {/* Content */}
        {loading && (
          <div className="help-loading" aria-live="polite" aria-label="Loading help entries">
            <InlineSpinner />
          </div>
        )}
        {!loading && error && (
          <p className="help-empty" role="alert">{error}</p>
        )}
        {!loading && !error && filtered.length === 0 && (
          <p className="help-empty" data-testid="help-empty">
            No help matches{query ? ` “${query}”` : ''}.
          </p>
        )}
        {!loading && !error && filtered.length > 0 && (
          isFiltered
            ? (
              /* Flat list */
              <div className="help-cards" data-testid="help-flat-list">
                {filtered.map((entry) => (
                  <HelpCard
                    key={entry.slug}
                    entry={entry}
                    showCategory
                    highlight={query}
                    onStart={handleStart}
                    onOpen={handleOpen}
                  />
                ))}
              </div>
            )
            : (
              /* Grouped by category */
              <>
                {CATEGORIES.map((cat) => {
                  const group = filtered.filter((e) => e.category === cat)
                  if (group.length === 0) return null
                  return (
                    <div key={cat} data-testid={`help-section-${cat}`}>
                      <div className="help-section-label">{cat}</div>
                      <div className="help-cards">
                        {group.map((entry) => (
                          <HelpCard
                            key={entry.slug}
                            entry={entry}
                            showCategory={false}
                            highlight=""
                            onStart={handleStart}
                            onOpen={handleOpen}
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </>
            )
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// HelpCard
// ---------------------------------------------------------------------------

interface HelpCardProps {
  entry: HelpEntry
  showCategory: boolean
  highlight: string
  onStart: (entry: HelpEntry) => void
  onOpen: (target: string) => void
}

function highlightText(text: string, query: string): React.ReactNode {
  if (!query) return text
  const pattern = new RegExp(
    `(^|[^a-zÀ-ſ])(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
    'i',
  )
  const m = pattern.exec(text)
  if (!m) return text
  const idx = m.index + m[1].length
  return (
    <>
      {text.slice(0, idx)}
      <mark className="help-highlight">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  )
}

function HelpCard({
  entry, showCategory, highlight, onStart, onOpen,
}: HelpCardProps) {
  return (
    <div className="help-card" data-testid={`help-card-${entry.slug}`}>
      {showCategory && (
        <div className="help-card-cat">{entry.category}</div>
      )}
      <div className="help-card-title">
        {highlightText(entry.title, highlight)}
      </div>
      <div className="help-card-desc">
        {highlightText(entry.description, highlight)}
      </div>
      {entry.action_type === 'start' && (
        <div className="help-card-action">
          <button
            className="btn btn-sm btn-primary"
            onClick={() => onStart(entry)}
            data-testid={`help-start-${entry.slug}`}
          >
            {entry.action_label ?? 'Start'}
          </button>
        </div>
      )}
      {entry.action_type === 'open' && entry.action_target && (
        <div className="help-card-action">
          <button
            className="btn btn-sm btn-primary"
            onClick={() => onOpen(entry.action_target!)}
            data-testid={`help-open-${entry.slug}`}
          >
            {entry.action_label ?? `Open`}
          </button>
        </div>
      )}
    </div>
  )
}
