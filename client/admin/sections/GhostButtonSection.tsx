/** Gallery section: secondary / ghost buttons (Pattern 2 from audit). */

export default function GhostButtonSection() {
  const variants = [
    { cls: 'fc-btn-retake', label: 'fc-btn-retake', source: 'FlashcardWidget.tsx' },
    { cls: 'gp-btn-retake', label: 'gp-btn-retake', source: 'GenderPick.tsx' },
    { cls: 'fb-btn-retake', label: 'fb-btn-retake', source: 'FillBlank.tsx' },
    { cls: 'fcf-btn-retake', label: 'fcf-btn-retake', source: 'FlashcardFreeform.tsx' },
    { cls: 'def-retake', label: 'def-retake', source: 'Definition.tsx' },
    { cls: 'quiz-action-ghost', label: 'quiz-action-ghost', source: 'GeneratedQuiz.tsx' },
    { cls: 'lang-sheet-cancel', label: 'lang-sheet-cancel', source: 'IrisAppShell.tsx' },
    { cls: 'bs-btn-secondary', label: 'bs-btn-secondary', source: 'BottomSheet.tsx' },
  ]

  return (
    <section className="gallery-section" id="gallery-ghost-buttons">
      <h2 className="gallery-section-heading">
        Secondary / Ghost Buttons — 8 implementations
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        Pattern 2 from audit. fc-btn-retake, gp-btn-retake, fb-btn-retake,
        fcf-btn-retake are byte-identical. Proposal: merge into IrisButton
        variant="ghost".
      </p>
      <div className="gallery-grid">
        {variants.map(({ cls, label, source }) => (
          <div key={cls} className="gallery-item">
            <span className="gallery-item-label">.{label}</span>
            <span className="gallery-item-source">{source}</span>
            <div className="gallery-states">
              <div>
                <div className="gallery-state-label">default</div>
                <button className={cls} type="button">Retake</button>
              </div>
              <div>
                <div className="gallery-state-label">disabled</div>
                <button className={cls} type="button" disabled>Retake</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
