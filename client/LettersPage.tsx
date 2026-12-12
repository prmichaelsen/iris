import { useEffect, useRef, useState } from 'react'

// ---- Types ----

interface LetterSender {
  id: string
  name: string
  place: string
}

interface LetterRow {
  id: string
  sender: LetterSender
  sent_at: number
  preview: string
  unread: boolean
}

interface LetterDetail {
  id: string
  sender: LetterSender
  sent_at: number
  content: string
  content_en: string | null
}

interface LettersPageProps {
  onClose: () => void
}

// ---- Helpers ----

function formatDate(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

function initials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()
}

// ---- Component ----

export default function LettersPage({ onClose }: LettersPageProps) {
  const [letters, setLetters] = useState<LetterRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<LetterRow | null>(null)
  const [detail, setDetail] = useState<LetterDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [showEnglish, setShowEnglish] = useState(false)
  const [enLoading, setEnLoading] = useState(false)
  const [reply, setReply] = useState('')
  const [sendingReply, setSendingReply] = useState(false)
  const [replySent, setReplySent] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    fetch('/api/letters')
      .then((r) => r.json())
      .then((d: unknown) => {
        const data = d as { letters: LetterRow[] }
        setLetters(data.letters ?? [])
        setLoading(false)
      })
      .catch(() => { setError('Could not load letters.'); setLoading(false) })
  }, [])

  function openLetter(row: LetterRow) {
    setSelected(row)
    setShowEnglish(false)
    setReply('')
    setReplySent(false)
    setDetail(null)
    setDetailLoading(true)
    fetch(`/api/letters/${row.id}`)
      .then((r) => r.json())
      .then((d: unknown) => {
        setDetail(d as LetterDetail)
        setDetailLoading(false)
        // mark as read locally
        setLetters((prev) =>
          prev.map((l) => (l.id === row.id ? { ...l, unread: false } : l)),
        )
      })
      .catch(() => setDetailLoading(false))
  }

  async function fetchEnglish() {
    if (!detail) return
    if (detail.content_en) { setShowEnglish(true); return }
    setEnLoading(true)
    try {
      const r = await fetch(`/api/letters/${detail.id}/english`)
      const d = await r.json() as { content_en: string }
      setDetail((prev) => prev ? { ...prev, content_en: d.content_en } : prev)
      setShowEnglish(true)
    } finally {
      setEnLoading(false)
    }
  }

  async function sendReply() {
    if (!detail || !reply.trim()) return
    setSendingReply(true)
    try {
      const r = await fetch(`/api/letters/${detail.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: reply.trim() }),
      })
      if (r.ok) {
        setReplySent(true)
        setReply('')
      }
    } finally {
      setSendingReply(false)
    }
  }

  // ---- Detail view ----
  if (selected) {
    return (
      <div className="letters-page">
        <header className="progress-header">
          <div className="progress-header-inner">
            <button
              className="progress-back"
              aria-label="Back to letters"
              onClick={() => { setSelected(null); setDetail(null) }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <span className="progress-title">Letters</span>
            <button className="letters-close-btn" aria-label="Close letters" onClick={onClose}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <main className="letters-detail-main">
          {detailLoading && <div className="progress-loading">Loading…</div>}
          {!detailLoading && detail && (
            <>
              <div className="letters-detail-sender">
                <span className="letters-avatar letters-avatar-lg">
                  {initials(detail.sender.name)}
                </span>
                <div className="letters-sender-info">
                  <span className="letters-sender-name">{detail.sender.name}</span>
                  <span className="letters-sender-place">{detail.sender.place}</span>
                  <span className="letters-sent-date">{formatDate(detail.sent_at)}</span>
                </div>
              </div>

              <article className="letters-content">
                {showEnglish && detail.content_en
                  ? detail.content_en
                  : detail.content}
              </article>

              <button
                className="letters-show-english-btn"
                onClick={showEnglish ? () => setShowEnglish(false) : fetchEnglish}
                disabled={enLoading}
              >
                {enLoading
                  ? 'Translating…'
                  : showEnglish
                  ? 'Show original'
                  : 'Show English'}
              </button>

              {!replySent ? (
                <div className="letters-reply-wrap">
                  <textarea
                    ref={textareaRef}
                    className="letters-reply-textarea"
                    lang="de"
                    autoCorrect="off"
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Write your reply…"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={4}
                  />
                  <button
                    className="btn btn-sm btn-primary letters-send-btn"
                    disabled={!reply.trim() || sendingReply}
                    onClick={sendReply}
                  >
                    {sendingReply ? 'Sending…' : 'Send reply'}
                  </button>
                </div>
              ) : (
                <p className="letters-reply-sent">Reply sent!</p>
              )}
            </>
          )}
        </main>
      </div>
    )
  }

  // ---- List view ----
  return (
    <div className="letters-page">
      <header className="progress-header">
        <div className="progress-header-inner">
          <button className="progress-back" aria-label="Back to chat" onClick={onClose}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <span className="progress-title">Letters</span>
        </div>
      </header>

      <main className="letters-main">
        {loading && <div className="progress-loading">Loading…</div>}
        {!loading && error && <div className="progress-empty">{error}</div>}
        {!loading && !error && letters.length === 0 && (
          <p className="progress-empty-hint">
            No letters yet — complete quests with Mila to start a pen pal exchange.
          </p>
        )}
        {!loading && !error && letters.map((l) => (
          <button
            key={l.id}
            className={`letters-row${l.unread ? ' letters-row-unread' : ''}`}
            onClick={() => openLetter(l)}
          >
            <span className="letters-avatar">{initials(l.sender.name)}</span>
            <div className="letters-row-info">
              <div className="letters-row-top">
                <span className="letters-row-sender">{l.sender.name}</span>
                <span className="letters-row-place">{l.sender.place}</span>
              </div>
              <span className="letters-row-preview">{l.preview}</span>
            </div>
            {l.unread && <span className="letters-unread-dot" aria-label="Unread" />}
          </button>
        ))}
      </main>
    </div>
  )
}
