/**
 * IrisMyMemories — view and manage iris's stored memories about the user.
 *
 * Design: design.iris-user-facts-memory~8e5ea07a §5
 * Mock: agent/design/mocks/iris-my-memories/index.html (commit 43e2884)
 *
 * Features:
 *   - Lists active facts, newest last_used_at first.
 *   - Search filters client-side, highlights match.
 *   - "Turn off memories" / "Turn on memories": no confirmation, never deletes.
 *   - Single delete: no confirmation.
 *   - Delete all: requires destructive modal confirmation.
 *   - T1 only (iris-architecture-v2). IrisAppShell gates the entry point.
 */

import { useEffect, useRef, useState } from 'react'
import './IrisMyMemories.css'

interface Fact {
  id: string
  content: string
  last_used_at: string | null
  created_at: string
}

interface Props {
  onClose: () => void
}

function relativeDate(iso: string | null): string {
  if (!iso) return 'Not used yet'
  const ms = Date.now() - new Date(iso).getTime()
  const days = Math.floor(ms / 86_400_000)
  if (days === 0) return 'Last used today'
  if (days === 1) return 'Last used yesterday'
  if (days < 7) return `Last used ${days} days ago`
  if (days < 14) return 'Last used last week'
  if (days < 30) return `Last used ${Math.floor(days / 7)} weeks ago`
  return `Last used ${Math.floor(days / 30)} months ago`
}

function highlight(text: string, query: string): React.ReactNode {
  if (!query) return text
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx < 0) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  )
}

export default function IrisMyMemories({ onClose }: Props) {
  const [facts, setFacts] = useState<Fact[]>([])
  const [loading, setLoading] = useState(true)
  const [memoriesOn, setMemoriesOn] = useState(true)
  const [query, setQuery] = useState('')
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false)
  const [deletingAll, setDeletingAll] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void Promise.all([
      fetch('/api/memories').then((r) => r.json() as Promise<{ facts: Fact[] }>),
      fetch('/api/memories/settings').then((r) => r.json() as Promise<{ memories_enabled: boolean }>),
    ]).then(([factsResp, settingsResp]) => {
      setFacts(factsResp.facts ?? [])
      setMemoriesOn(settingsResp.memories_enabled ?? true)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  function toggleMemories() {
    const next = !memoriesOn
    setMemoriesOn(next)
    void fetch('/api/memories/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memories_enabled: next }),
    })
  }

  function deleteFact(id: string) {
    setFacts((prev) => prev.filter((f) => f.id !== id))
    void fetch(`/api/memories/${id}`, { method: 'DELETE' })
  }

  async function deleteAll() {
    setDeletingAll(true)
    await fetch('/api/memories', { method: 'DELETE' })
    setFacts([])
    setQuery('')
    setDeletingAll(false)
    setShowDeleteAllModal(false)
  }

  const filtered = query
    ? facts.filter((f) => f.content.toLowerCase().includes(query.toLowerCase()))
    : facts

  return (
    <div className="memories-overlay" role="dialog" aria-label="Iris's memories">
      <div className="memories-panel">
        {/* Header */}
        <div className="memories-header">
          <button
            className="memories-back"
            aria-label="Close memories"
            onClick={onClose}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span className="memories-title">Iris's memories</span>
        </div>

        {/* Body */}
        <div className="memories-body">
          <p className="memories-sub">What Iris remembers about you.</p>

          {/* Controls */}
          <div className="memories-bar">
            <button
              className="memories-btn memories-btn-toggle"
              onClick={toggleMemories}
            >
              {memoriesOn ? (
                <>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                  </svg>
                  Turn off memories
                </>
              ) : (
                <>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polygon points="6 3 20 12 6 21 6 3" />
                  </svg>
                  Turn on memories
                </>
              )}
            </button>
            <button
              className="memories-btn memories-btn-del"
              onClick={() => setShowDeleteAllModal(true)}
              disabled={facts.length === 0}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
              Delete all
            </button>
          </div>

          {/* Off banner */}
          {!memoriesOn && (
            <div className="memories-off-banner">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="14" y="4" width="4" height="16" rx="1" />
                <rect x="6" y="4" width="4" height="16" rx="1" />
              </svg>
              <span>
                Memories are off. Iris won't learn anything new or bring
                these up. Your memories are kept until you delete them.
              </span>
            </div>
          )}

          {/* Search */}
          <label className="memories-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round"
              className="memories-search-icon" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              ref={searchRef}
              type="search"
              placeholder="Search memories"
              aria-label="Search memories"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="memories-search"
            />
          </label>

          {/* List */}
          {loading ? null : facts.length === 0 ? (
            <div className="memories-empty">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="1.5"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
                <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
                <path d="M12 5v13" />
              </svg>
              <p>Iris hasn't learned anything about you yet.</p>
              {memoriesOn && (
                <small>
                  As you talk, Iris remembers small things you share,
                  like your pets or where you live. They'll show up here.
                </small>
              )}
            </div>
          ) : (
            <>
              <div className="memories-count">
                {query ? `${filtered.length} of ${facts.length}` : facts.length}{' '}
                {facts.length === 1 ? 'MEMORY' : 'MEMORIES'}
              </div>
              {filtered.length === 0 ? (
                <div className="memories-no-match">
                  No memories match "{query}".
                </div>
              ) : (
                <ul className="memories-list" data-testid="memories-list">
                  {filtered.map((f) => (
                    <li key={f.id} className="memories-row" data-testid="memory-row">
                      <div className="memories-row-text">
                        <strong>{highlight(f.content, query)}</strong>
                        <span>{relativeDate(f.last_used_at)}</span>
                      </div>
                      <button
                        className="memories-row-del"
                        aria-label="Delete memory"
                        onClick={() => deleteFact(f.id)}
                        data-testid="delete-memory-btn"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                          stroke="currentColor" strokeWidth="2"
                          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M18 6 6 18" />
                          <path d="m6 6 12 12" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {/* Delete all confirmation modal */}
        {showDeleteAllModal && (
          <div
            className="memories-scrim"
            role="alertdialog"
            aria-modal="true"
            aria-label="Delete all memories confirmation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowDeleteAllModal(false)
            }}
          >
            <div className="memories-modal">
              <div className="memories-modal-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </div>
              <h2 className="memories-modal-title">Delete all memories?</h2>
              <p className="memories-modal-body">
                This permanently deletes all {facts.length}{' '}
                {facts.length === 1 ? 'memory' : 'memories'}. Iris will forget
                everything she knows about you. This can't be undone.
              </p>
              <div className="memories-modal-actions">
                <button
                  className="memories-btn memories-btn-danger"
                  onClick={() => void deleteAll()}
                  disabled={deletingAll}
                  data-testid="confirm-delete-all-btn"
                >
                  Delete all memories
                </button>
                <button
                  className="memories-btn"
                  onClick={() => setShowDeleteAllModal(false)}
                  data-testid="cancel-delete-all-btn"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
