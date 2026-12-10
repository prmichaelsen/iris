/** Gallery section: text inputs (Pattern 3 from audit). */

export default function InputSection() {
  const variants = [
    { cls: 'def-input', label: 'def-input', source: 'Definition.tsx', placeholder: 'Type your answer…' },
    { cls: 'fb-input', label: 'fb-input', source: 'FillBlank.tsx', placeholder: 'Fill in the blank…' },
    { cls: 'fcf-input', label: 'fcf-input', source: 'FlashcardFreeform.tsx', placeholder: 'Your answer…' },
    { cls: 'quiz-input', label: 'quiz-input', source: 'GeneratedQuiz.tsx', placeholder: 'Type here…' },
    { cls: 'authpage-input', label: 'authpage-input', source: 'SignInPage.tsx', placeholder: 'Email address' },
  ]

  const textareaVariants = [
    { cls: 'tr-area', label: 'tr-area (textarea)', source: 'GeneratedQuiz.tsx', placeholder: 'Translate this…' },
    { cls: 'letters-reply-textarea', label: 'letters-reply-textarea', source: 'LettersPage.tsx', placeholder: 'Write your reply…' },
  ]

  return (
    <section className="gallery-section" id="gallery-inputs">
      <h2 className="gallery-section-heading">
        Text Inputs — 5 implementations + 2 textareas
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        Pattern 3 from audit. def-input and fb-input are identical. 4 different
        border-radii; quiz-input uses assistant-bg (intentional, inside exercise bubble).
      </p>
      <div className="gallery-grid">
        {variants.map(({ cls, label, source, placeholder }) => (
          <div key={cls} className="gallery-item">
            <span className="gallery-item-label">.{label}</span>
            <span className="gallery-item-source">{source}</span>
            <input
              className={cls}
              type="text"
              placeholder={placeholder}
              defaultValue=""
              lang="de"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              style={{ minWidth: 200 }}
            />
          </div>
        ))}
        {textareaVariants.map(({ cls, label, source, placeholder }) => (
          <div key={cls} className="gallery-item">
            <span className="gallery-item-label">.{label}</span>
            <span className="gallery-item-source">{source}</span>
            <textarea
              className={cls}
              placeholder={placeholder}
              defaultValue=""
              style={{ minWidth: 200 }}
            />
          </div>
        ))}
      </div>
    </section>
  )
}
