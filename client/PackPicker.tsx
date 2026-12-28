/** The credit pack tiles and buy button, shared by card and Apple top-ups. */

export interface PackTile {
  id: string
  credits: string
  price: string
  /** What the credits buy, e.g. "~150 turns · ~20 min". */
  note: string
}

export function PackPicker({ packs, selected, onSelect }: {
  packs: readonly PackTile[]
  selected: string
  onSelect(id: string): void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Top-up pack"
      style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}
    >
      {packs.map((pack) => {
        const checked = selected === pack.id
        return (
          <button
            key={pack.id}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={(e) => {
              onSelect(pack.id)
              // Blur immediately to prevent iOS from scroll-to-focused-element
              // inside the .progress-main overflow container.
              ;(e.currentTarget as HTMLButtonElement).blur()
            }}
            style={{
              minHeight: 64, padding: '10px 4px', boxSizing: 'border-box',
              borderRadius: 10, cursor: 'pointer',
              border: checked ? '2px solid var(--accent)' : '1px solid #3a3631',
              background: checked ? 'rgba(199,93,58,.16)' : 'transparent',
              color: '#f0ebe1',
              fontFamily: 'var(--font-serif)',
              display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center', gap: 2,
            }}
          >
            <span style={{ fontSize: 18, fontWeight: 700 }}>{pack.credits}</span>
            <span style={{ fontSize: 12, color: '#a39b8e', textAlign: 'center' }}>
              {pack.price} · {pack.note}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function BuyButton({ label, busy, onClick, error }: {
  label: string
  busy: boolean
  onClick(): void
  error: string | null
}) {
  return (
    <>
      <button
        onClick={onClick}
        disabled={busy}
        style={{
          height: 56, border: 0, borderRadius: 999,
          background: busy ? '#7a4a30' : 'var(--accent)',
          color: '#fbf6ee',
          fontFamily: 'var(--font-serif)',
          fontSize: 20, fontStyle: 'italic', cursor: busy ? 'default' : 'pointer',
        }}
      >
        {label}
      </button>
      {error && (
        <p role="alert" style={{ fontSize: 13, color: '#c87070', margin: 0, textAlign: 'center' }}>{error}</p>
      )}
    </>
  )
}
