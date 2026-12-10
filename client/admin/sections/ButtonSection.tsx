/** Gallery section: primary buttons (Pattern 1 from audit). */

interface ButtonVariant {
  cls: string
  label: string
  source: string
  italic?: boolean
  shape?: 'rect' | 'pill'
  disabled?: boolean
}

const PRIMARY_VARIANTS: ButtonVariant[] = [
  { cls: 'lang-sheet-confirm', label: 'lang-sheet-confirm', source: 'IrisAppShell.tsx', shape: 'rect' },
  { cls: 'auth-submit', label: 'auth-submit', source: 'AuthGate.tsx', shape: 'rect', italic: true },
  { cls: 'def-submit', label: 'def-submit', source: 'Definition.tsx', shape: 'rect' },
  { cls: 'fb-submit', label: 'fb-submit', source: 'FillBlank.tsx', shape: 'rect' },
  { cls: 'fcf-go', label: 'fcf-go', source: 'FlashcardFreeform.tsx', shape: 'rect' },
  { cls: 'letters-send-btn', label: 'letters-send-btn', source: 'LettersPage.tsx', shape: 'rect' },
  { cls: 'quiz-submit', label: 'quiz-submit', source: 'GeneratedQuiz.tsx', shape: 'rect' },
  { cls: 'quiz-weiter', label: 'quiz-weiter', source: 'GeneratedQuiz.tsx', shape: 'rect' },
  { cls: 'quiz-action-primary', label: 'quiz-action-primary', source: 'GeneratedQuiz.tsx', shape: 'pill', italic: true },
  { cls: 'authpage-submit', label: 'authpage-submit', source: 'SignInPage.tsx', shape: 'pill', italic: true },
  { cls: 'bs-btn-primary', label: 'bs-btn-primary', source: 'BottomSheet.tsx', shape: 'pill' },
  { cls: 'mic-gate-btn mic', label: 'mic-gate-btn (.mic)', source: 'IrisAppV2.tsx', shape: 'rect' },
]

type State = 'default' | 'disabled' | 'hover'

export default function ButtonSection() {
  return (
    <section className="gallery-section" id="gallery-buttons">
      <h2 className="gallery-section-heading">
        Primary Buttons — 12 implementations
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        Pattern 1 from audit. 5 different border-radii; italic/upright split intentional
        per styling audit.
      </p>
      <div className="gallery-grid">
        {PRIMARY_VARIANTS.map(({ cls, label, source }) => (
          <div key={cls} className="gallery-item">
            <span className="gallery-item-label">.{label}</span>
            <span className="gallery-item-source">{source}</span>
            <div className="gallery-states">
              <div>
                <div className="gallery-state-label">default</div>
                <button className={cls} type="button">Enable</button>
              </div>
              <div>
                <div className="gallery-state-label">disabled</div>
                <button className={cls} type="button" disabled>Enable</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
