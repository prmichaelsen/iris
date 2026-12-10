/** Gallery section: loading states and shared components (Patterns 5-6 + existing shared). */
import { InlineSpinner } from '../../InlineSpinner'
import { PlayButton } from '../../PlayButton'

export default function LoadingSection() {
  return (
    <>
      <section className="gallery-section" id="gallery-loading">
        <h2 className="gallery-section-heading">
          Loading States — Pattern 6
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
          InlineSpinner is shared and correct. Text-loading rows are
          copy-pasted across ProgressPage and LettersPage.
        </p>
        <div className="gallery-grid">
          <div className="gallery-item">
            <span className="gallery-item-label">InlineSpinner size=16</span>
            <span className="gallery-item-source">InlineSpinner.tsx (shared)</span>
            <InlineSpinner size={16} />
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">InlineSpinner size=24</span>
            <span className="gallery-item-source">InlineSpinner.tsx (shared)</span>
            <InlineSpinner size={24} />
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">InlineSpinner size=32</span>
            <span className="gallery-item-source">InlineSpinner.tsx (shared)</span>
            <InlineSpinner size={32} />
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">.progress-loading</span>
            <span className="gallery-item-source">ProgressPage.tsx / LettersPage.tsx</span>
            <div className="progress-loading">Loading…</div>
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">.word-study-forms-loading</span>
            <span className="gallery-item-source">WordStudyView.tsx</span>
            <div className="word-study-forms-loading">Loading forms…</div>
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">.auth-loading</span>
            <span className="gallery-item-source">AuthGate.tsx</span>
            <div
              className="auth-loading"
              style={{ position: 'relative', minHeight: 'unset', height: 80, width: 200, border: '1px solid var(--border)', borderRadius: 8 }}
            >
              <InlineSpinner size={32} />
            </div>
          </div>
        </div>
      </section>

      <section className="gallery-section" id="gallery-shared">
        <h2 className="gallery-section-heading">
          Shared Components (already extracted)
        </h2>
        <div className="gallery-grid">
          <div className="gallery-item">
            <span className="gallery-item-label">PlayButton</span>
            <span className="gallery-item-source">PlayButton.tsx</span>
            <div className="gallery-states">
              <div>
                <div className="gallery-state-label">idle</div>
                <PlayButton playing={false} onClick={() => {}} label="Play audio" />
              </div>
              <div>
                <div className="gallery-state-label">playing</div>
                <PlayButton playing={true} onClick={() => {}} label="Pause audio" />
              </div>
              <div>
                <div className="gallery-state-label">loading</div>
                <PlayButton playing={false} loading={true} onClick={() => {}} label="Loading audio" />
              </div>
            </div>
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">InlineSpinner</span>
            <span className="gallery-item-source">InlineSpinner.tsx</span>
            <InlineSpinner size={20} />
          </div>
        </div>
      </section>

      <section className="gallery-section" id="gallery-section-labels">
        <h2 className="gallery-section-heading">
          Section Headers / Count Labels — Pattern 5
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
          progress-section-label reused 6x in ProgressPage but as a local class.
          billing-day-title is a parallel pattern in BillingPage.
        </p>
        <div className="gallery-grid">
          <div className="gallery-item">
            <span className="gallery-item-label">.progress-section-label</span>
            <span className="gallery-item-source">ProgressPage.tsx</span>
            <span className="progress-section-label">BADGES</span>
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">.progress-stat-label</span>
            <span className="gallery-item-source">ProgressPage.tsx</span>
            <span className="progress-stat-label">WORDS DUE</span>
          </div>
          <div className="gallery-item">
            <span className="gallery-item-label">.billing-day-title</span>
            <span className="gallery-item-source">BillingPage.tsx</span>
            <span className="billing-day-title">December 10</span>
          </div>
        </div>
      </section>
    </>
  )
}
