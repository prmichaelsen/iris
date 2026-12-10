/**
 * ComponentGallery — admin-only page at /admin/components.
 * Shows every T1 component and its variants side by side.
 * Access gate: calls /api/admin/components-access; renders 404 if denied.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import './gallery-styles.css'

const ButtonSection = lazy(() => import('./sections/ButtonSection'))
const GhostButtonSection = lazy(() => import('./sections/GhostButtonSection'))
const InputSection = lazy(() => import('./sections/InputSection'))
const PillSection = lazy(() => import('./sections/PillSection'))
const LoadingSection = lazy(() => import('./sections/LoadingSection'))
const TypographySection = lazy(() => import('./sections/TypographySection'))

type AccessState = 'loading' | 'allowed' | 'denied'

type Theme = 'system' | 'light' | 'dark'

const SECTIONS = [
  { id: 'gallery-buttons', label: 'Primary Buttons' },
  { id: 'gallery-ghost-buttons', label: 'Ghost Buttons' },
  { id: 'gallery-inputs', label: 'Inputs' },
  { id: 'gallery-pills', label: 'Pills & Chips' },
  { id: 'gallery-loading', label: 'Loading States' },
  { id: 'gallery-shared', label: 'Shared Components' },
  { id: 'gallery-section-labels', label: 'Section Labels' },
  { id: 'gallery-typography', label: 'Typography' },
]

export default function ComponentGallery() {
  const [access, setAccess] = useState<AccessState>('loading')
  const [theme, setTheme] = useState<Theme>('system')

  useEffect(() => {
    fetch('/api/admin/components-access', { credentials: 'include' })
      .then((r) => setAccess(r.ok ? 'allowed' : 'denied'))
      .catch(() => setAccess('denied'))
  }, [])

  // Apply theme override via data attribute
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'light') {
      root.style.colorScheme = 'light'
      root.setAttribute('data-theme', 'light')
    } else if (theme === 'dark') {
      root.style.colorScheme = 'dark'
      root.setAttribute('data-theme', 'dark')
    } else {
      root.style.colorScheme = ''
      root.removeAttribute('data-theme')
    }
    return () => {
      root.style.colorScheme = ''
      root.removeAttribute('data-theme')
    }
  }, [theme])

  if (access === 'loading') {
    return (
      <main className="auth-loading">
        <p>…</p>
      </main>
    )
  }

  if (access === 'denied') {
    return (
      <main style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100dvh' }}>
        <p style={{ color: 'var(--muted)' }}>404 Not Found</p>
      </main>
    )
  }

  return (
    <main className="gallery-root">
      <meta name="robots" content="noindex" />

      <div className="gallery-toolbar">
        <h1>Component Gallery</h1>

        {/* Theme toggle */}
        <div className="gallery-toggle-group" aria-label="Color scheme">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button
              key={t}
              type="button"
              className={`gallery-toggle${theme === t ? ' active' : ''}`}
              onClick={() => setTheme(t)}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {/* Jump links */}
        <nav style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {SECTIONS.map(({ id, label }) => (
            <a
              key={id}
              href={`#${id}`}
              style={{ fontSize: '0.75rem', color: 'var(--accent)', textDecoration: 'none' }}
            >
              {label}
            </a>
          ))}
        </nav>
      </div>

      <Suspense fallback={<div style={{ color: 'var(--muted)', fontSize: '0.875rem' }}>Loading section…</div>}>
        <ButtonSection />
        <GhostButtonSection />
        <InputSection />
        <PillSection />
        <LoadingSection />
        <TypographySection />
      </Suspense>
    </main>
  )
}
