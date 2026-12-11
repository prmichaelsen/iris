/**
 * AdminShell — the outer wrapper for every admin page.
 *
 * Desktop (1024px+): sticky top bar + left nav sidebar + content area.
 * Phone: top bar with a hamburger button that opens the nav as a drawer.
 *
 * Access gate: hits /api/admin/components-access on mount.
 * Renders a 404-style message for non-admins.
 *
 * Pages:
 *   /admin/weblabs    — weblab dashboard
 *   /admin/components — component gallery (existing)
 *
 * Usage: lazy-loaded from main.tsx for all /admin/* routes.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import '../admin-styles.css'

// Lazy-load sub-pages so they add nothing to the main bundle.
const AdminWeblabs = lazy(() => import('./AdminWeblabs'))
const ComponentGallery = lazy(() => import('./ComponentGallery'))
const AdminValidator = lazy(() => import('./AdminValidator'))

type AccessState = 'loading' | 'allowed' | 'denied'

// SVG icons (Lucide-style)
function IconMenu() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  )
}
function IconWeblabs() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" />
      <path d="M6.453 15h11.094" />
      <path d="M8.5 2h7" />
    </svg>
  )
}
function IconComponents() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="7" height="7" x="3" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="3" rx="1" />
      <rect width="7" height="7" x="14" y="14" rx="1" />
      <rect width="7" height="7" x="3" y="14" rx="1" />
    </svg>
  )
}
function IconValidator() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 12l2 2 4-4" />
      <path d="M21 12V7a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 7v10a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l1.5-.86" />
      <circle cx="18.5" cy="18.5" r="4" />
      <path d="M20.27 16.73 18.5 18.5l-1.27-1.27" />
    </svg>
  )
}

interface NavItem {
  href: string
  label: string
  icon: React.ReactNode
}

const NAV_ITEMS: NavItem[] = [
  { href: '/admin/weblabs', label: 'Weblabs', icon: <IconWeblabs /> },
  { href: '/admin/validator', label: 'Validator', icon: <IconValidator /> },
  { href: '/admin/components', label: 'Components', icon: <IconComponents /> },
]

function currentPage(): string {
  return window.location.pathname
}

export default function AdminShell() {
  const [access, setAccess] = useState<AccessState>('loading')
  const [menuOpen, setMenuOpen] = useState(false)
  const [adminEmail, setAdminEmail] = useState('')
  const path = currentPage()

  useEffect(() => {
    // Use the existing components-access endpoint as the gate
    fetch('/api/admin/components-access', { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) { setAccess('denied'); return }
        setAccess('allowed')
        // Fetch admin's email for the You switch
        const me = await fetch('/api/auth/me', { credentials: 'include' })
          .then((r2) => r2.ok ? r2.json() as Promise<{ user?: { email?: string } }> : null)
          .catch(() => null)
        if (me?.user?.email) setAdminEmail(me.user.email)
      })
      .catch(() => setAccess('denied'))
  }, [])

  if (access === 'loading') {
    return (
      <div style={{ padding: '2rem', fontFamily: 'var(--font-sans)', color: 'var(--muted)' }}>
        Loading…
      </div>
    )
  }
  if (access === 'denied') {
    return (
      <div style={{ padding: '2rem', fontFamily: 'var(--font-sans)', color: 'var(--muted)' }}>
        Not found.
      </div>
    )
  }

  function closeMenu() {
    setMenuOpen(false)
  }

  function navigate(href: string) {
    window.location.href = href
  }

  return (
    <>
      {/* Top bar */}
      <header className="adm-top">
        <button
          className="adm-menu-btn"
          type="button"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <IconMenu />
        </button>
        <span className="adm-brand">Iris</span>
        <span className="adm-crumb">
          Admin / {NAV_ITEMS.find((n) => n.href === path)?.label ?? 'Admin'}
        </span>
      </header>

      {/* Shell: side nav | main content */}
      <div style={{ display: 'flex', height: 'calc(100vh - 56px)' }}>
        {/* Left nav */}
        <nav
          className={`adm-side${menuOpen ? ' adm-open' : ''}`}
          aria-label="Admin"
        >
          <div className="adm-nav">
            <div className="adm-nav-label">Admin</div>
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                aria-current={path === item.href ? 'page' : undefined}
                onClick={(e) => { e.preventDefault(); closeMenu(); navigate(item.href) }}
              >
                {item.icon}
                {item.label}
              </a>
            ))}
          </div>
        </nav>

        {/* Scrim (mobile drawer) */}
        <div
          className={`adm-scrim${menuOpen ? ' adm-open' : ''}`}
          onClick={closeMenu}
        />

        {/* Page content */}
        <div style={{ flex: 1, minWidth: 0, overflow: 'auto' }}>
          <Suspense fallback={null}>
            {path === '/admin/weblabs' && <AdminWeblabs me={adminEmail} />}
            {path === '/admin/validator' && <AdminValidator />}
            {path === '/admin/components' && <ComponentGallery />}
          </Suspense>
        </div>
      </div>
    </>
  )
}
