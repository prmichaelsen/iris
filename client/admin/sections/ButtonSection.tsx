/** Gallery section: shared button system (btn-primary / btn-ghost, three sizes, three states). */

type Variant = 'primary' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const ROWS: { variant: Variant; size: Size; label: string }[] = [
  { variant: 'primary', size: 'sm', label: 'Enable' },
  { variant: 'primary', size: 'md', label: 'Enable' },
  { variant: 'primary', size: 'lg', label: 'Start talking' },
  { variant: 'ghost',   size: 'sm', label: 'Retake' },
  { variant: 'ghost',   size: 'md', label: 'Retake' },
  { variant: 'ghost',   size: 'lg', label: 'See how it works' },
]

export default function ButtonSection() {
  return (
    <section className="gallery-section" id="gallery-buttons">
      <h2 className="gallery-section-heading">
        Shared Button System
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        Three sizes (btn-sm, btn-md, btn-lg) × two variants (btn-primary, btn-ghost).
        All italic serif pills. Add .btn--full for full-width (BottomSheet, auth pages, homepage hero).
      </p>
      <div className="gallery-grid">
        {ROWS.map(({ variant, size, label }) => {
          const cls = `btn btn-${size} btn-${variant}`
          const hoverStyle: React.CSSProperties = variant === 'primary'
            ? { opacity: 0.9 }
            : { borderColor: 'var(--accent)', background: 'var(--user-bg)' }
          return (
            <div key={`${variant}-${size}`} className="gallery-item">
              <span className="gallery-item-label">.btn-{size} .btn-{variant}</span>
              <span className="gallery-item-source">shared</span>
              <div className="gallery-states">
                <div>
                  <div className="gallery-state-label">default</div>
                  <button className={cls} type="button">{label}</button>
                </div>
                <div>
                  <div className="gallery-state-label">hover</div>
                  <button className={cls} style={hoverStyle} type="button">{label}</button>
                </div>
                <div>
                  <div className="gallery-state-label">disabled</div>
                  <button className={cls} type="button" disabled>{label}</button>
                </div>
              </div>
            </div>
          )
        })}
        {/* Full-width modifier demo (md) */}
        <div className="gallery-item" style={{ gridColumn: '1 / -1' }}>
          <span className="gallery-item-label">.btn--full (md)</span>
          <span className="gallery-item-source">BottomSheet, SignInPage, SignUpPage</span>
          <div className="gallery-states"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxWidth: '340px' }}>
            <button className="btn btn-md btn-primary btn--full" type="button">Confirm</button>
            <button className="btn btn-md btn-ghost btn--full" type="button">Cancel</button>
          </div>
        </div>
        {/* Full-width large demo (homepage hero) */}
        <div className="gallery-item" style={{ gridColumn: '1 / -1' }}>
          <span className="gallery-item-label">.btn-lg .btn--full</span>
          <span className="gallery-item-source">HomePage hero, DemoPage CTA</span>
          <div className="gallery-states"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxWidth: '340px' }}>
            <a href="#" className="btn btn-primary btn-lg btn--full" onClick={e => e.preventDefault()}>Start talking</a>
            <a href="#" className="btn btn-ghost btn-lg btn--full" onClick={e => e.preventDefault()}>See how it works</a>
          </div>
        </div>
      </div>
    </section>
  )
}
