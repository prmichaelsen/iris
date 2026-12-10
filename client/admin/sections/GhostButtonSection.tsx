/** Ghost buttons are part of the shared button system — see ButtonSection. */

export default function GhostButtonSection() {
  return (
    <section className="gallery-section" id="gallery-ghost-buttons">
      <h2 className="gallery-section-heading">
        Ghost Buttons
      </h2>
      <p style={{ fontSize: '0.8125rem', color: 'var(--muted)' }}>
        Merged into the Shared Button System above (.btn-ghost).
        See that section for all sizes and states.
      </p>
    </section>
  )
}
