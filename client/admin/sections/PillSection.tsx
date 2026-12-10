/** Gallery section: pills and chips (Pattern 4 from audit). */
import { useState } from 'react'

export default function PillSection() {
  const [authChip, setAuthChip] = useState<string | null>('DE')
  const [billingChip, setBillingChip] = useState('all')

  const displayPills = [
    { cls: 'lang-pill', label: 'lang-pill', source: 'IrisAppShell.tsx', text: 'Deutsch' },
    { cls: 'progress-lang-pill', label: 'progress-lang-pill', source: 'ProgressPage.tsx', text: 'Deutsch' },
    { cls: 'quiz-xp-badge', label: 'quiz-xp-badge', source: 'XpBlock.tsx', text: '+3 XP' },
    { cls: 'homepage-feature-badge', label: 'homepage-feature-badge', source: 'HomePage.tsx', text: 'German only' },
    { cls: 'more-menu-badge', label: 'more-menu-badge', source: 'IrisAppShell.tsx', text: '3' },
    { cls: 'word-study-tag', label: 'word-study-tag', source: 'WordStudyView.tsx', text: 'Adjective' },
    { cls: 'billing-topup-tag', label: 'billing-topup-tag', source: 'BillingPage.tsx', text: 'Top-up' },
  ]

  const decorativePills = [
    { text: 'Bavaria', cls: 'homepage-quest-chip' },
    { text: 'Berlin', cls: 'homepage-quest-chip' },
    { text: 'Austria', cls: 'homepage-quest-chip' },
  ]

  const authLangOptions = ['DE', 'FR', 'ES', 'IT']
  const billingFilterOptions = [
    { key: 'all', label: 'All' },
    { key: 'conversation', label: 'Conversation' },
    { key: 'quiz', label: 'Quiz' },
  ]

  return (
    <section className="gallery-section" id="gallery-pills">
      <h2 className="gallery-section-heading">
        Pills and Chips — 11 systems
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        Pattern 4 from audit. Display pills (non-interactive), interactive chips
        (radio/toggle), decorative chips (aria-hidden). lang-pill and
        progress-lang-pill are duplicates (decision D1).
      </p>

      <h3 style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--muted)' }}>
        Display pills
      </h3>
      <div className="gallery-grid" style={{ marginBottom: '1.5rem' }}>
        {displayPills.map(({ cls, label, source, text }) => (
          <div key={cls} className="gallery-item">
            <span className="gallery-item-label">.{label}</span>
            <span className="gallery-item-source">{source}</span>
            <span className={cls}>{text}</span>
          </div>
        ))}
        <div className="gallery-item">
          <span className="gallery-item-label">.progress-badge</span>
          <span className="gallery-item-source">ProgressPage.tsx</span>
          <span className="progress-badge">Adjectives</span>
        </div>
      </div>

      <h3 style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--muted)' }}>
        Interactive chips
      </h3>
      <div className="gallery-grid" style={{ marginBottom: '1.5rem' }}>
        <div className="gallery-item">
          <span className="gallery-item-label">.authpage-lang-chip</span>
          <span className="gallery-item-source">SignUpPage.tsx</span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {authLangOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                className={`authpage-lang-chip${authChip === opt ? ' active' : ''}`}
                onClick={() => setAuthChip(opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
        <div className="gallery-item">
          <span className="gallery-item-label">.billing-filter-chip</span>
          <span className="gallery-item-source">BillingPage.tsx</span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {billingFilterOptions.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                className={`billing-filter-chip${billingChip === key ? ' active' : ''}`}
                onClick={() => setBillingChip(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <h3 style={{ fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--muted)' }}>
        Decorative (aria-hidden)
      </h3>
      <div className="gallery-grid">
        <div className="gallery-item">
          <span className="gallery-item-label">.homepage-quest-chip</span>
          <span className="gallery-item-source">HomePage.tsx</span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }} aria-hidden="true">
            {decorativePills.map(({ text, cls }) => (
              <span key={text} className={cls}>{text}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
